using System.Security.Cryptography;
using System.Text;
using Wasmtime;

namespace Are.Sandbox;

internal sealed record SandboxResult(int ExitCode, string Stdout, string Stderr, string? Error, bool Limited);

/// <summary>One disposable guest per execution. Only the pinned interpreter gets compiled.</summary>
internal static class PythonWasi
{
    private const string InterpreterSha256 = "2B7E7E868A882C0AB926FF1C08AC0928C1185764267A56076588E6BDBAC7C091";
    private const long MemoryBytes = 256L * 1024 * 1024;
    private const ulong Fuel = 20_000_000_000;
    private const int OutputBytes = 512 * 1024;

    // The epoch clock is per engine. Serializing runs within one worker prevents
    // another study's deadline from interrupting this one. Only native code is shared.
    private static readonly Lock RunLock = new();
    private static Engine? engine;
    private static Module? interpreter;
    private static string? runtimePath;

    internal static SandboxResult Run(string runtimeDir, string inputDir, string entry, string[] args, int timeoutSeconds)
    {
        if (timeoutSeconds < 1 || timeoutSeconds > 86400)
            return new(1, "", "", "Expected a timeout between 1 and 86400 seconds.", false);

        string script = entry.Replace('\\', '/');
        if (script.Split('/').Any(segment => segment is "" or "." or "..") || script.Contains(':') ||
            !script.EndsWith(".py", StringComparison.OrdinalIgnoreCase) ||
            script.Contains('\0') || args.Any(a => a.Contains('\0')))
            return new(1, "", "", "Expected a relative Python script and valid arguments.", false);

        lock (RunLock)
        {
            var stdout = new LimitedOutput();
            var stderr = new LimitedOutput();
            try
            {
                string root = Path.GetFullPath(runtimeDir);
                var (runtime, python) = Load(root);
                using var store = new Store(runtime);
                store.SetLimits(memorySize: MemoryBytes, instances: 1, memories: 1);
                store.Fuel = Fuel;
                store.SetEpochDeadline(1);
                store.SetWasiConfiguration(new WasiConfiguration()
                    .WithArgs("/py/bin/python3", "-B", "-S", "-u", "/" + script)
                    .WithArgs(args)
                    .WithEnvironmentVariable("PYTHONHOME", "/py")
                    .WithEnvironmentVariable("PYTHONUTF8", "1")
                    .WithEnvironmentVariable("PYTHONHASHSEED", "0")
                    .WithPreopenedDirectory(Path.Combine(root, "lib"), "/py/lib", mutable: false)
                    .WithPreopenedDirectory(Path.GetFullPath(inputDir), ".", mutable: false)
                    .WithStandardOutputCallback(stdout.Append)
                    .WithStandardErrorCallback(stderr.Append));

                using var linker = new Linker(runtime);
                linker.DefineWasi();
                using var deadline = new CancellationTokenSource();
                using var interrupt = deadline.Token.Register(runtime.IncrementEpoch);
                deadline.CancelAfter(TimeSpan.FromSeconds(timeoutSeconds));
                int exit = 0;
                try
                {
                    var instance = linker.Instantiate(store, python);
                    var start = instance.GetAction("_start") ?? throw new InvalidOperationException("Missing Python entry point.");
                    start();
                }
                catch (WasmtimeException ex) when (ex.ExitCode.HasValue)
                {
                    exit = ex.ExitCode.Value;
                }
                if (deadline.IsCancellationRequested)
                    return Finish(124, "Python exceeded its time limit.", true);
                if (exit != 0 && stderr.ToString().Contains("MemoryError", StringComparison.Ordinal))
                    return Finish(exit, "Python reported a memory error.", true);
                return Finish(exit, exit == 0 ? null : $"Python exited with code {exit}.");
            }
            catch (TrapException trap) when (trap.Type == TrapCode.Interrupt)
            {
                return Finish(124, "Python exceeded its time limit.", true);
            }
            catch (TrapException trap) when (trap.Type is TrapCode.OutOfFuel or TrapCode.HostcallFuelExhausted)
            {
                return Finish(124, "Python exceeded its instruction limit.", true);
            }
            catch (TrapException trap)
            {
                return Finish(1, $"The Python sandbox stopped ({trap.Type}).",
                    trap.Type is TrapCode.StackOverflow or TrapCode.AllocationTooLarge or TrapCode.MemoryOutOfBounds);
            }
            catch (Exception ex) when (ex is WasmtimeException or IOException or UnauthorizedAccessException or
                                           InvalidOperationException or ArgumentException or DllNotFoundException)
            {
                return Finish(1, $"The Python sandbox could not run. {ex.Message}");
            }

            SandboxResult Finish(int code, string? error, bool limited = false)
            {
                if (stdout.Overflow || stderr.Overflow)
                    return new(1, stdout.ToString(), stderr.ToString(), "Python exceeded the output limit.", true);
                return new(code, stdout.ToString(), stderr.ToString(), error, limited);
            }
        }
    }

    private static (Engine, Module) Load(string root)
    {
        if (root == runtimePath && engine != null && interpreter != null)
            return (engine, interpreter);

        byte[] bytes = File.ReadAllBytes(Path.Combine(root, "python.wasm"));
        if (Convert.ToHexString(SHA256.HashData(bytes)) != InterpreterSha256)
            throw new InvalidOperationException("CPython module verification failed. Reinstall the runtime.");

        using var config = new Config()
            .WithEpochInterruption(true)
            .WithFuelConsumption(true)
            .WithOptimizationLevel(OptimizationLevel.None);

        var newEngine = new Engine(config);
        Module module;
        try
        {
            module = Module.FromBytes(newEngine, "python", bytes);
        }
        catch
        {
            newEngine.Dispose();
            throw;
        }

        interpreter?.Dispose();
        engine?.Dispose();
        runtimePath = root;
        interpreter = module;
        engine = newEngine;
        return (engine, interpreter);
    }

    private sealed class LimitedOutput
    {
        private readonly MemoryStream stream = new();
        public bool Overflow
        {
            get; private set;
        }

        // Wasmtime closes the stream when the callback throws. Fail the run even
        // if the program catches that guest-side I/O error and continues.
        public void Append(ReadOnlySpan<byte> bytes)
        {
            int capacity = OutputBytes - (int)stream.Length;
            stream.Write(bytes[..Math.Min(capacity, bytes.Length)]);
            if (bytes.Length <= capacity)
                return;
            Overflow = true;
            throw new IOException("Output limit exceeded.");
        }

        public override string ToString() => Encoding.UTF8.GetString(stream.GetBuffer(), 0, (int)stream.Length);
    }
}
