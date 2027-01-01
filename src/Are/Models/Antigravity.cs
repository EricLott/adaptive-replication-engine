using System.Diagnostics;
using System.Text;
using System.Text.Json;

namespace Are.Models;

internal static class Antigravity
{
    internal sealed record Answer(string Text, int? Input, int? Output);

    // Never resolve agy relative to an imported study or use a shell wrapper.
    public static string? Locate()
    {
        var windows = OperatingSystem.IsWindows();
        var name = windows ? "agy.exe" : "agy";
        var home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        var preferred = windows
            ? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "agy", "bin")
            : Path.Combine(home, ".local", "bin");
        var search = (Environment.GetEnvironmentVariable("PATH") ?? "").Split(Path.PathSeparator)
            .Prepend(Path.Combine(home, ".agy", "bin")).Prepend(preferred);
        foreach (var raw in search)
        {
            var directory = raw.Trim().Trim('"');
            if (!Path.IsPathFullyQualified(directory) || directory.StartsWith(@"\\", StringComparison.Ordinal) ||
                directory.StartsWith("//", StringComparison.Ordinal))
                continue;
            try
            {
                var full = Path.TrimEndingDirectorySeparator(Path.GetFullPath(directory));
                if (full.Equals(Environment.CurrentDirectory, StringComparison.OrdinalIgnoreCase))
                    continue;
                var candidate = Path.Combine(full, name);
                if (File.Exists(candidate))
                    return candidate;
            }
            catch (Exception e) when (e is ArgumentException or IOException or NotSupportedException) { }
        }
        return null;
    }

    public static async Task<Answer> AskAsync(string executable, string prompt, IReadOnlyDictionary<string, string>? choices,
        Func<ProcessStartInfo, string, CancellationToken, Task<string>> run, CancellationToken ct)
    {
        var scratch = Directory.CreateTempSubdirectory("are-agent-");
        try
        {
            var start = StartInfo(executable, scratch.FullName);
            Dictionary<string, string>? optionMap = null;
            if (choices is not null)
            {
                // Only generated IDs reach argv. Put actual option names, descriptions and evidence on stdin.
                optionMap = choices.Keys.Select((key, i) => (id: "option" + i, key))
                    .ToDictionary(pair => pair.id, pair => pair.key, StringComparer.Ordinal);
                var selection = new
                {
                    type = "string",
                    @enum = optionMap.Keys.ToArray()
                };
                var schema = new
                {
                    type = "object",
                    properties = new
                    {
                        choice = selection
                    },
                    required = new[] { "choice" }
                };
                start.ArgumentList.Add("--json-schema");
                start.ArgumentList.Add(JsonSerializer.Serialize(schema));
                prompt += "\nReturn only the option ID in the choice field. Map of option IDs to actions: " +
                          JsonSerializer.Serialize(optionMap);
            }
            var line = JsonSerializer.Serialize(new
            {
                @event = "user",
                message = new
                {
                    content = prompt.Replace("@", @"\u0040", StringComparison.Ordinal)
                }
            });
            var response = await run(start, line, ct);
            return ReadResult(response, optionMap);
        }
        finally
        {
            // Delete only the empty scratch directory. Never follow or recursively remove child-created content.
            try
            {
                scratch.Delete();
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        }
    }

    private static ProcessStartInfo StartInfo(string executable, string workingDirectory)
    {
        var info = new ProcessStartInfo
        {
            FileName = executable,
            WorkingDirectory = workingDirectory,
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardInput = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            StandardInputEncoding = new UTF8Encoding(false),
            StandardOutputEncoding = Encoding.UTF8
        };
        info.Environment.Clear();
        foreach (var name in new[]
        {
            "HOME", "USER", "USERPROFILE", "USERNAME", "APPDATA", "LOCALAPPDATA", "PATH", "PATHEXT", "SystemRoot",
            "SystemDrive", "ProgramData", "ProgramFiles", "ComSpec", "TEMP", "TMP", "TMPDIR", "LANG", "LC_ALL", "TZ",
            "XDG_CONFIG_HOME", "XDG_CACHE_HOME", "XDG_DATA_HOME", "XDG_RUNTIME_DIR", "DBUS_SESSION_BUS_ADDRESS"
        })
        {
            var value = Environment.GetEnvironmentVariable(name);
            if (value is not null)
                info.Environment[name] = value;
        }
        var settings = new
        {
            toolPermission = "strict",
            allowNonWorkspaceAccess = false,
            permissions = new
            {
                deny = new[] { "read_file(*)", "write_file(*)", "read_url(*)", "execute_url(*)", "command(*)", "mcp(*)" }
            }
        };
        foreach (var arg in new[]
        {
            "--mode", "plan", "--disable-slash-commands", "--sandbox", "--no-server", "--print-timeout", "75s",
            "--settings", JsonSerializer.Serialize(settings), "--input-format", "stream-json", "--output-format", "stream-json"
        })
            info.ArgumentList.Add(arg);
        return info;
    }

    internal static async Task<string> RunAsync(ProcessStartInfo info, string line, CancellationToken ct)
    {
        using var child = new Process { StartInfo = info };
        if (!child.Start())
            throw AgentError();
        try
        {
            var drain = child.StandardError.BaseStream.CopyToAsync(Stream.Null, ct);
            var read = ReadBoundedAsync(child.StandardOutput, ct);
            await child.StandardInput.WriteLineAsync(line.AsMemory(), ct);
            child.StandardInput.Close();
            var output = await read;
            await child.WaitForExitAsync(ct);
            await drain;
            if (child.ExitCode != 0)
                throw AgentError();
            return output;
        }
        finally
        {
            if (!child.HasExited)
            {
                try
                {
                    child.Kill(entireProcessTree: true);
                }
                catch (Exception e) when (e is InvalidOperationException or System.ComponentModel.Win32Exception) { }
            }
        }
    }

    private static async Task<string> ReadBoundedAsync(StreamReader reader, CancellationToken ct)
    {
        var buffer = new char[4096];
        var builder = new StringBuilder();
        int count;
        while ((count = await reader.ReadAsync(buffer.AsMemory(), ct)) != 0)
        {
            if (builder.Length + count > 2_097_152)
                throw ModelException.InvalidReply();
            builder.Append(buffer, 0, count);
        }
        return builder.ToString();
    }

    private static Answer ReadResult(string output, IReadOnlyDictionary<string, string>? optionMap)
    {
        Answer? answer = null;
        using var lines = new StringReader(output);
        while (lines.ReadLine() is { } line)
        {
            if (string.IsNullOrWhiteSpace(line))
                continue;
            using var parsed = JsonDocument.Parse(line);
            var envelope = parsed.RootElement;
            var kind = envelope.GetProperty("event").GetString();
            if (kind == "init" && envelope.GetProperty("init").TryGetProperty("permission_mode", out var mode)
                && mode.GetString() == "always-proceed")
                throw AgentError();
            if (kind != "result")
                continue;
            var result = envelope.GetProperty("result");
            if (answer is not null || result.GetProperty("status").GetString() != "SUCCESS")
                throw AgentError();
            string? text;
            if (optionMap is null)
                text = result.GetProperty("response").GetString()?.Trim();
            else
            {
                var id = result.GetProperty("structured_output").GetProperty("choice").GetString();
                if (id is null || !optionMap.TryGetValue(id, out text))
                    throw ModelException.InvalidReply();
            }
            if (text is not { Length: > 0 and <= 65536 })
                throw ModelException.InvalidReply();
            answer = new Answer(text, Gemini.Tokens(result, "input_tokens"), Gemini.Tokens(result, "output_tokens"));
        }
        return answer ?? throw ModelException.InvalidReply();
    }

    private static ModelException AgentError() =>
        new("agent_error", "Antigravity could not complete a restricted request. Check agy login and the installed CLI version.");
}
