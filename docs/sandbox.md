# Python sandbox

The engine runs a staged Python script inside [Wasmtime](https://docs.wasmtime.dev/security.html). The installation includes CPython 3.15.3 compiled for the WebAssembly System Interface (WASI). No system Python, model account, container service or network connection is needed to run the examples.

## What a study can do

1. Read files that the engine staged for this run. The guest starts at `/`. Both `scores.csv` and `/scores.csv` refer to the staged file. A nested script can use `Path(__file__).resolve().parent` to locate a sibling module.
2. Import included modules such as `csv`, `statistics`, `math`, `json` and `pathlib`. The guest sees the bundled standard library under `/py/lib`. It can also import staged Python source.
3. Print results to standard output and diagnostics to standard error. The host collects them separately. Treat both as untrusted text.

The guest cannot write files. It inherits no host environment variables, input stream, network descriptors or system directories. The only environment settings are the guest Python home, UTF-8 mode and a fixed Python hash seed. The application supplies the entry script and arguments explicitly. A study can read **every** file in the staged directory. Keep credentials, comparison policy, logs and unrelated files outside it. Use a private staging directory without links or reparse points.

This release supports scripts and notebooks that can run as sequential Python code. It does not run a Jupyter kernel. Native extensions, package installation, notebook magics, subprocesses, GPUs and several standard modules such as `zlib` are unavailable. A study that needs an unsupported package requires review. The engine must never retry it with unrestricted host Python.

## Limits and evidence

| Control | Per execution |
| --- | --- |
| Guest linear memory | 256 MiB |
| Wasm instruction budget | 20 billion Wasmtime fuel units |
| Guest time | The supplied timeout starts after interpreter compilation. A separate process deadline covers blocked host calls. |
| Standard output and standard error | 512 KiB each. A write past either limit fails the run. |

The runner starts each execution with a fresh Wasmtime store, interpreter instance and output buffers. Within one worker only the compiled interpreter is reused. Runs in the same worker execute serially so one timeout cannot interrupt another study. No compiled module is read from or saved to a disk cache. The first invocation pays the compilation cost.

Guest memory excludes the host runtime and compiler. Fuel measures WebAssembly instructions, not elapsed seconds. An instruction or time limit reports exit code 124 and sets `Limited`. A nonzero Python exit also fails the run. Never grade partial output. A successful run alone cannot show that a script computed the right quantity or used the correct data. Review the source and compare the emitted value independently.

## Prepare an offline installer

Use PowerShell 7.4 or newer at the project root during the build.

```powershell
./scripts/Get-Python.ps1
```

The script fetches the [pinned 3.15.3 release](https://github.com/brettcannon/cpython-wasi-build/releases/tag/v3.15.3) from Brett Cannon's CPython WASI build project. It verifies the archive SHA-256 before extraction and checks the full file tree before publishing it under `.runtime/python`. It checks the same tree on reuse. A mismatch stops the build and preserves the existing files. Use a clean build directory to recover. The worker verifies the interpreter bytes before compiling them.

| Artifact | SHA-256 |
| --- | --- |
| `python-3.15.3-wasi_sdk-33.zip` | `5c16423350e8ea3fc91d197ba17a3bff79e3ff17e4378c8e47f8f69be277ae09` |
| `python.wasm` | `2b7e7e868a882c0ab926ff1c08ac0928c1185764267a56076588e6bdbac7c091` |

Ship the full Python directory with its [license and copyright notice](https://docs.python.org/3/license.html). Include the [Wasmtime license](https://github.com/bytecodealliance/wasmtime/blob/v51.0.2/LICENSE) with the [51.0.2 .NET package](https://github.com/bytecodealliance/wasmtime-dotnet/releases/tag/v51.0.2). Build and test each target platform with the matching native Wasmtime library.

For a runtime update, review the upstream releases, license notices and checksums before changing the pins. Repeat the isolation tests on the target platform. Check nested imports, blocked paths, blocked writes, host environment isolation, an unsuccessful exit, excessive output, memory exhaustion and both timeout mechanisms. Recheck a small successful study after a failure to detect state carried across runs.
