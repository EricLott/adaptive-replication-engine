using System.Diagnostics;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Adaptive.Desktop;

internal sealed class CliConnection : IDisposable
{
    internal static string CliPath
    {
        get
        {
#if DEBUG
            if (Environment.GetEnvironmentVariable("ARE_CLI") is string file)
                return Path.GetFullPath(file);
#endif
            return Path.Combine(AppContext.BaseDirectory, "are.exe");
        }
    }
    readonly SemaphoreSlim serial = new(1, 1);
    Process? service;
    Process? voice;
    bool disposed;

    static Process Start(params string[] argv)
    {
        var info = new ProcessStartInfo(CliPath)
        {
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardInput = true,
            RedirectStandardOutput = true,
            StandardInputEncoding = new UTF8Encoding(false),
            StandardOutputEncoding = Encoding.UTF8,
            RedirectStandardError = true,
            WorkingDirectory = Path.GetDirectoryName(CliPath)!
        };
        foreach (var arg in argv)
            info.ArgumentList.Add(arg);
        var process = Process.Start(info) ?? throw new InvalidOperationException();
        process.BeginErrorReadLine();
        return process;
    }
    public async Task<JsonElement> Call(string request)
    {
        await serial.WaitAsync();
        try
        {
            if (disposed)
                throw new ObjectDisposedException(nameof(CliConnection));
            if (service == null || service.HasExited)
            {
                Cancel();
                service = Start("serve");
            }
            var active = service;
            using var limit = new CancellationTokenSource(TimeSpan.FromMinutes(4));
            await active.StandardInput.WriteLineAsync(request);
            string json = await active.StandardOutput.ReadLineAsync(limit.Token) ?? throw new IOException();
            return JsonSerializer.Deserialize<JsonElement>(json);
        }
        catch { Cancel(); throw; }
        finally { serial.Release(); }
    }
    public void StartVoice(JsonElement command, Action<JsonElement> send)
    {
        if (voice != null)
            throw new InvalidOperationException();
        static string Id(string? s) => s != null && Regex.IsMatch(s, @"\A[a-f0-9]{16}\z") ? s : throw new InvalidDataException();
        List<string> args = ["voice", Id(command.GetProperty("study").GetString()), "--online"];
        if (command.TryGetProperty("run", out var run) && run.ValueKind == JsonValueKind.String)
            args.AddRange(["--run", Id(run.GetString())]);
        voice = Start(args.ToArray());
        _ = Pump(voice, send);
    }
    async Task Pump(Process process, Action<JsonElement> send)
    {
        bool ended = false;
        try
        {
            while (await process.StandardOutput.ReadLineAsync() is string line && !disposed)
            {
                var ev = JsonSerializer.Deserialize<JsonElement>(line);
                if (ev.TryGetProperty("type", out var type) && type.GetString() is "ended" or "error")
                    ended = true;
                send(ev);
            }
        }
        catch (Exception) { /* A cancelled stream closes its read side. */ }
        finally
        {
            if (voice == process)
            {
                Close(ref voice);
            }
            if (!disposed && !ended)
                send(JsonSerializer.SerializeToElement(new
                {
                    type = "error",
                    error = new
                    {
                        message = "Voice disconnected."
                    }
                }));
        }
    }
    public async Task VoiceInput(JsonElement value)
    {
        if (voice == null || voice.HasExited)
            return;
        if (value.GetProperty("type").GetString() is not ("audio" or "stop" or "cancel" or "mute") || value.GetRawText().Length > 16384)
            return;
        await voice.StandardInput.WriteLineAsync(value.GetRawText());
    }
    static void Close(ref Process? field)
    {
        var p = field;
        field = null;
        if (p == null)
            return;
        try
        {
            if (!p.HasExited)
                p.Kill(true);
        }
        catch (InvalidOperationException) { }
        finally { p.Dispose(); }
    }
    public void Cancel() => Close(ref service);
    public void Dispose()
    {
        disposed = true;
        Cancel();
        Close(ref voice);
    }
}
