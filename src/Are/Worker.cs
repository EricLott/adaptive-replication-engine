using System.Diagnostics;
using System.Text;
using System.Text.Json;
using Are.Sandbox;

namespace Are;

internal sealed record Work(string Folder, string Script, int Seconds);
internal sealed class Worker : IDisposable
{
    Process? child;
    internal static string Runtime => Environment.GetEnvironmentVariable("ARE_RUNTIME")
        ?? Path.Combine(AppContext.BaseDirectory, "python");

    // Only the Wasm interpreter survives across requests. Each workload starts a new
    // store with disjoint capabilities. The worker never receives the provider key.
    public static void Listen()
    {
        for (string? line; (line = Console.ReadLine()) != null;)
        {
            Work work = Data.Decode<Work>(line);
            var response = PythonWasi.Run(Runtime, work.Folder, work.Script, [], work.Seconds);
            Console.WriteLine(JsonSerializer.Serialize(response, Data.Json));
        }
    }
    static Process Start()
    {
        string exe = Path.Combine(AppContext.BaseDirectory, OperatingSystem.IsWindows() ? "are.exe" : "are");
        var info = new ProcessStartInfo(exe)
        {
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardOutput = true,
            RedirectStandardInput = true,
            RedirectStandardError = true,
            StandardOutputEncoding = Encoding.UTF8,
            StandardInputEncoding = new UTF8Encoding(false),
            WorkingDirectory = AppContext.BaseDirectory
        };
        info.ArgumentList.Add("__worker");
        string[] keep = ["SystemRoot", "WINDIR", "DOTNET_ROOT", "TEMP", "TMP", "TMPDIR", "PATH"];
        info.Environment.Clear();
        foreach (var k in keep)
            if (Environment.GetEnvironmentVariable(k) is string v)
                info.Environment[k] = v;
        info.Environment["ARE_RUNTIME"] = Path.GetFullPath(Runtime);
        var p = Process.Start(info) ?? throw new UserError("Could not start the Python worker. Reinstall the engine.");
        p.BeginErrorReadLine();
        return p;
    }
    public async Task<Execution> Execute(Work work, CancellationToken ct)
    {
        if (!File.Exists(Path.Combine(Runtime, "python.wasm")))
            throw new UserError("The Python runtime is missing. Reinstall the application or configure ARE_RUNTIME.", "missing_runtime");
        var sw = Stopwatch.StartNew();
        using var limit = CancellationTokenSource.CreateLinkedTokenSource(ct);
        limit.CancelAfter(TimeSpan.FromSeconds(work.Seconds + 20));
        try
        {
            if (child == null || child.HasExited)
            {
                Dispose();
                child = Start();
            }
            await child.StandardInput.WriteLineAsync(JsonSerializer.Serialize(work, Data.Json));
            var line = await child.StandardOutput.ReadLineAsync(limit.Token);
            if (line == null || line.Length > 7 * 1024 * 1024)
                throw new IOException();
            var result = Data.Decode<SandboxResult>(line);
            return new(result.ExitCode, result.Stdout, result.Stderr, result.Error, result.Limited, sw.ElapsedMilliseconds);
        }
        catch (OperationCanceledException)
        {
            Dispose();
            return new(124, "", "", ct.IsCancellationRequested ? "Stopped by the reviewer." : "The worker exceeded its wall-clock limit.", true, sw.ElapsedMilliseconds);
        }
        catch (Exception ex) when (ex is IOException or InvalidOperationException or JsonException)
        {
            Dispose();
            return new(1, "", "", "The isolated worker stopped unexpectedly. Check the installed runtime.", false, sw.ElapsedMilliseconds);
        }
    }
    public void Dispose()
    {
        if (child == null)
            return;
        try
        {
            if (!child.HasExited)
            {
                child.Kill(true);
                child.WaitForExit(2000);
            }
        }
        catch (InvalidOperationException) { }
        finally { child.Dispose(); child = null; }
    }
}
