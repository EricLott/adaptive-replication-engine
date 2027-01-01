using Are.Models;

namespace Are;

internal sealed class CommandEngine(Library library, ModelProvider? testProvider = null) : IDisposable
{
    readonly Worker worker = new();
    readonly ModelProvider provider = testProvider ?? new(library.Root);
    public void Dispose() => worker.Dispose();

    internal async Task<object> Dispatch(Request r, CancellationToken token)
    {
        var execution = new RunEngine(library, worker);
        switch (r.Command)
        {
            case "version":
                return Data.Version;
            case "doctor":
                return new
                {
                    engine = Data.Version,
                    home = library.Root,
                    python = File.Exists(Path.Combine(Worker.Runtime, "python.wasm")),
                    runtime = "CPython 3.15.3 (WASI)",
                    networkInGuest = false,
                    readOnlyGuest = true,
                    limits = new
                    {
                        seconds = 15,
                        memoryMiB = 256,
                        outputKiB = 512,
                        importMiB = 48
                    },
                    models = provider.Status()
                };
            case "preferences":
                return r.Theme != null || r.Onboarded != null ? library.ChangePreferences(r) : library.Preferences();
            case "models":
                return provider.Status();
            case "configure":
                using (library.Lock())
                    return provider.Configure(Data.Require(r.Provider, "provider"), r.ApiKey, r.ChatModel, r.DecisionModel, r.VoiceModel);
            case "forget":
                if (!r.Approve)
                    throw new UserError("Use forget --approve to remove local connection settings.");
                using (library.Lock())
                    return provider.Forget();
            case "examples":
                return Repository.Examples.Select(k => new { key = k, example = Data.Read<Example>(Path.Combine(AppContext.BaseDirectory, "examples", k, "example.json")) }).ToArray();
            case "sample":
            case "demo":
                {
                    r.Example ??= "scores";
                    var sample = await Repository.Import(library.Root, r, token);
                    if (r.Command == "sample")
                        return sample;
                    var attempt = await execution.Run(sample, new()
                    {
                        Command = "run",
                        Reuse = r.Reuse,
                        Timeout = r.Timeout
                    }, token);
                    if (attempt.Suggestion != null && attempt.Applied == null)
                        attempt = await execution.Run(sample, new()
                        {
                            Command = "repair",
                            Run = attempt.Id
                        }, token);
                    if (attempt.Status == "matched")
                        attempt = await execution.Run(sample, new()
                        {
                            Command = "sensitivity",
                            Run = attempt.Id
                        }, token);
                    return attempt;
                }
            case "import":
                return await Repository.Import(library.Root, r, token);
            case "plan":
                return library.Plan(r);
            case "list":
                return library.List();
            case "history":
                return r.Study == null ? library.All().SelectMany(library.Rows).OrderByDescending(x => x.Created).ToArray() : library.Rows(library.Study(r.Study));
            case "rules":
                return library.Rules();
            case "activate":
            case "disable":
                return library.Toggle(r.Rule, r.Command == "activate");
        }
        var study = library.Study(r.Study);
        if (r.Command is "run" or "repair" or "sensitivity" or "replay")
            return await execution.Run(study, r, token);
        var rows = library.Rows(study);
        Attempt? chosen = rows.Length == 0 && r.Run == null ? null : library.Get(study, r.Run);
        switch (r.Command)
        {
            case "findings":
                return Repository.Discover(library.PaperText(study.Id), r.Query);
            case "inspect":
                var text = library.PaperText(study.Id);
                return new
                {
                    study,
                    history = rows,
                    run = chosen,
                    trace = chosen == null ? [] : library.Trace(study, chosen),
                    candidates = Repository.Discover(text, r.Query),
                    suggestedRule = library.Applicable(chosen?.Suggestion)?.Id
                };
            case "source":
                return r.File == null ? library.PaperText(study.Id) : library.ReadSource(study, r.File);
            case "learn":
                return library.Learn(study, chosen ?? throw new UserError("Select a repaired run."), r.Approve);
            case "report":
                if (chosen == null)
                    throw new UserError("Run a study before exporting a report.");
                return Report.Export(study, library.Trace(study, chosen), r.Out);
            case "ask":
                return await new Assistant(provider).Ask(study, chosen, r, token);
            case "decide":
                return await new Assistant(provider).Decide(study, chosen, r.Online, token);
            case "context":
                return Assistant.Context(study, chosen);
            default:
                throw new UserError("Unknown command. See are help.");
        }
    }

    public Task Voice(Request r, CancellationToken token)
    {
        if (!r.Online)
            throw new UserError("Voice sends live audio and the evidence summary to Gemini. Use --online to opt in.");
        var study = library.Study(r.Study);
        return provider.VoiceAsync(Assistant.Context(study, r.Run != null || library.Rows(study).Length != 0 ? library.Get(study, r.Run) : null),
            Console.In, Console.Out, token);
    }
}
