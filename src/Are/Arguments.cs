using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Are;

internal static class Arguments
{
    internal const string Usage = """
    Adaptive Replication Engine   0.1.1
    Check one reported result with a fresh run of its Python code.

    Quick start
      are demo scores                       Run the offline tutorial end to end
      are demo debt                         Check the five missing spreadsheet rows
      are demo django                       Check the authors' Table 2 calculation
      are doctor                            Check local components and provider

    Studies
      are examples                          List installed examples
      are sample <scores|debt|django>        Create a study without running it
      are import --folder DIR --paper FILE [--title NAME] [--entry FILE]
                 Replace --folder with --zip FILE or --github OWNER/REPO --commit SHA
      are list                              List local studies
      are inspect STUDY [--run ID]          See claims, source and evidence
      are source STUDY [--file NAME]        Read the paper or a package file
      are findings STUDY [--query TEXT]     Search the extracted paper for candidate numbers
      are plan STUDY --metric KEY --expected NUMBER --locator TEXT
               [--entry FILE] [--digits N | --tolerance N] [--label TEXT] [--unit TEXT]
               Use --claims FILE with a JSON array to check multiple values

    Evidence
      are run STUDY [--reuse]               Start from the original files
      are repair STUDY --run ID             Try the one proposed fix on a copy
      are sensitivity STUDY --run ID [--file CSV --mode drop-max --column NAME]
               Other modes: drop-min, drop-row --row N, replace --row N --column NAME --value TEXT
      are replay STUDY --run ID             Repeat a saved calculation
      are history [STUDY]                   List attempts, newest first
      are report STUDY [--run ID] [--out FILE.html|FILE.json|FILE.md]
      are rules                             Inspect learned path repairs
      are learn STUDY --run ID --approve    Record a reviewed repair
      are activate RULE | are disable RULE  Control reuse of a reviewed rule

    Optional models
      are configure offline | antigravity | gemini [--prompt-key | --key-stdin]
               Optional --chat-model, --decision-model, --voice-model
      are forget --approve                  Clear this profile's model settings
      are ask STUDY --question TEXT [--online] [--conversation JSON_FILE]
      are decide STUDY [--online]           Suggest the next step
      are voice STUDY --online              Exchange PCM audio as NDJSON
      are context STUDY                     Preview the summary shared with models

    Add --json for automation, --home PATH for a separate library, or use ARE_HOME.
    Use --timeout 1..120 for Python (default 15 seconds). The offline runner uses
    read-only files and Python's standard library. Output a line like gap = 0.42.
    A result describes one calculation. It cannot certify a paper.
    """;
    internal static Request Parse(string[] argv)
    {
        var args = argv.Where(x => x != "--json").ToArray();
        if (args.Length == 0)
            throw new UserError("Choose a command. Try are help.");
        var command = args[0].ToLowerInvariant();
        var data = new JsonObject { ["command"] = command };
        bool ask = false, stdin = false;
        var props = typeof(Request).GetProperties().Where(p => p.Name != nameof(Request.ApiKey))
            .ToDictionary(p => JsonNamingPolicy.KebabCaseLower.ConvertName(p.Name), p => p);
        for (int i = 1; i < args.Length; i++)
        {
            string token = args[i];
            if (token == "--prompt-key")
            {
                ask = true;
                continue;
            }
            if (token == "--key-stdin")
            {
                stdin = true;
                continue;
            }
            bool flag = token.StartsWith("--", StringComparison.Ordinal);
            string name = flag ? token[2..] : command switch
            {
                "demo" or "sample" => "example",
                "configure" => "provider",
                "activate" or "disable" => "rule",
                _ => "study"
            };
            if (!props.TryGetValue(name, out var prop) || name == "command")
                throw new UserError("Unknown option. Run are help for command syntax. Never pass an API key as an argument.");
            var key = JsonNamingPolicy.CamelCase.ConvertName(prop.Name);
            if (data.ContainsKey(key))
                throw new UserError($"Duplicate option {key}. Paths with spaces need quotes.");
            var type = Nullable.GetUnderlyingType(prop.PropertyType) ?? prop.PropertyType;
            if (type == typeof(bool))
            {
                data[key] = true;
                continue;
            }
            if (flag && (++i == args.Length || args[i].StartsWith("--")))
                throw new UserError($"Supply a value for {token}.");
            var value = args[i];
            if (type == typeof(int))
                data[key] = int.TryParse(value, out var n) ? n : throw new UserError($"Expected an integer for {token}.");
            else if (type == typeof(decimal))
                data[key] = Data.TryNumber(value, out var amount) ? amount : throw new UserError($"Expected a finite number for {token}.");
            else if (name is "claims" or "test" or "conversation")
                data[key] = JsonNode.Parse(Repository.ReadFile(value));
            else
                data[key] = value;
        }
        var request = data.Deserialize<Request>(Data.Json)!;
        if (ask || stdin)
        {
            if (ask == stdin || command != "configure" || request.Provider != "gemini")
                throw new UserError("Use configure gemini with either --prompt-key or --key-stdin.");
            if (stdin)
                request.ApiKey = Console.ReadLine()?.Trim();
            else
            {
                if (Console.IsInputRedirected)
                    throw new UserError("Use --key-stdin for redirected input.");
                Console.Error.Write("Gemini API key (hidden): ");
                var key = new StringBuilder();
                while (true)
                {
                    var k = Console.ReadKey(true);
                    if (k.Key == ConsoleKey.Enter)
                        break;
                    if (k.Key == ConsoleKey.Escape)
                        throw new UserError("Cancelled.");
                    if (k.Key == ConsoleKey.Backspace && key.Length > 0)
                        key.Length--;
                    else if (!char.IsControl(k.KeyChar))
                        key.Append(k.KeyChar);
                }
                Console.Error.WriteLine();
                request.ApiKey = key.ToString().Trim();
            }
            if (string.IsNullOrEmpty(request.ApiKey))
                throw new UserError("No key supplied.");
        }
        return request;
    }
}
