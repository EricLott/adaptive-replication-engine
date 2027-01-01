using System.Globalization;
using System.Text;
using System.Text.Json;
using Are.Models;

namespace Are;

internal static class Program
{
    public static async Task<int> Main(string[] argv)
    {
        Console.OutputEncoding = new UTF8Encoding(false);
        Console.InputEncoding = new UTF8Encoding(false);
        CultureInfo.DefaultThreadCurrentCulture = CultureInfo.InvariantCulture;
        if (argv.Length == 0 || argv[0] is "help" or "-h" or "--help")
        {
            Console.WriteLine(Arguments.Usage);
            return 0;
        }
        if (argv[0] == "--version")
        {
            Console.WriteLine(Data.Version);
            return 0;
        }
        if (argv[0] == "__worker")
        {
            Worker.Listen();
            return 0;
        }
        bool json = argv.Contains("--json") || argv[0] is "serve" or "voice";
        using var cancel = new CancellationTokenSource();
        Console.CancelKeyPress += (_, e) => { e.Cancel = true; cancel.Cancel(); };
        try
        {
            var args = argv.ToList();
            int i = args.IndexOf("--home");
            string? home = null;
            if (i >= 0)
            {
                if (i + 1 >= args.Count)
                    throw new UserError("Choose a directory for --home.");
                home = args[i + 1];
                args.RemoveRange(i, 2);
            }
            var library = new Library(home);
            using var engine = new CommandEngine(library);
            if (args.Count > 0 && args[0] == "serve")
            {
                while (await Console.In.ReadLineAsync(cancel.Token) is string line)
                {
                    try
                    {
                        if (line.Length > 2_000_000)
                            throw new UserError("This request is too large.");
                        var r = Data.Decode<Request>(line);
                        Write(await engine.Dispatch(r, cancel.Token), true);
                    }
                    catch (Exception ex) { Error(ex, true); }
                }
                return 0;
            }
            var request = Arguments.Parse(args.ToArray());
            if (request.Command == "voice")
            {
                await engine.Voice(request, cancel.Token);
                return 0;
            }
            var result = await engine.Dispatch(request, cancel.Token);
            if (!json && request.Command == "demo" && result is Attempt end)
            {
                var study = library.Study(end.StudyId);
                Console.WriteLine(Clean(study.Title + "   " + study.Kind));
                foreach (var step in library.Trace(study, end).SkipLast(1))
                {
                    Console.WriteLine(Clean($"{step.Kind}   {step.Status}   {step.Summary}"));
                    if (study.Example == "debt" && step.Status == "matched")
                        foreach (var text in step.Execution.Stdout.Split('\n').Take(2))
                            Console.WriteLine(Clean("   " + Data.Limit(text.TrimEnd(), 320)));
                    foreach (var (c, x) in step.Claims.Zip(step.Readings))
                    {
                        string unit = c.Unit == "%" ? "%" : "";
                        Console.WriteLine(Clean($"   {c.Label ?? c.Key}   reported {c.ExpectedText}{unit}   observed {(x.Raw == null ? "missing" : x.Raw + unit)}   {c.Rule}"));
                    }
                }
                if (study.Example == "debt" && end.Status == "sensitivity")
                    Console.WriteLine("   Compare L51 on the two sheets in the 2013 correction workbook. Only the last row changes.");
                Console.WriteLine();
            }
            Write(result, json);
            return result is Attempt a ? a.Status switch
            {
                "different" => 2,
                "blocked" => 3,
                "unverified" or "review" => 4,
                _ => 0
            } : 0;
        }
        catch (Exception ex) { Error(ex, json); return 1; }
    }
    static void Write(object value, bool json)
    {
        if (json)
            Console.WriteLine(JsonSerializer.Serialize(new
            {
                version = Data.Version,
                ok = true,
                data = value
            }, Data.Json));
        else
            Console.WriteLine(Clean(Presentation.Human(value)));
    }
    static string Clean(string text) => new(text.Where(c => !char.IsControl(c) || c is '\n' or '\r' or '\t').ToArray());
    static void Error(Exception ex, bool json)
    {
        var (code, message) = ex switch
        {
            UserError err => (err.Code, err.Message),
            ModelException model => (model.Code, model.Message),
            OperationCanceledException => ("cancelled", "The request stopped or timed out."),
            HttpRequestException => ("network", "Unable to retrieve the pinned package. Check network access and the commit ID."),
            UnauthorizedAccessException => ("denied", "The engine cannot access that path. Choose a local file or writable destination."),
            IOException io => ("io", io.Message),
            JsonException => ("json", "Invalid JSON or an incompatible field. Check the requested values."),
            InvalidDataException => ("archive", "The ZIP archive is invalid or unsupported."),
            DecoderFallbackException => ("encoding", "Use UTF-8 text for the source files."),
            _ => ("internal", "The request failed. Verify the study files and run are doctor.")
        };
        if (json)
            Console.WriteLine(JsonSerializer.Serialize(new
            {
                version = Data.Version,
                ok = false,
                type = "error",
                error = new
                {
                    code,
                    message
                }
            }, Data.Json));
        else
            Console.Error.WriteLine(Clean("Error: " + message));
    }
}
