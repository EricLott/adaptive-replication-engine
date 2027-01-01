# Testing Adaptive Replication Engine 0.1.1

Run the following from the source root. Use PowerShell 7.4 or newer on Windows x64. See the [build guide](../docs/installation.md) for dependencies. The release tests use local example data, a temporary library and simulated provider responses. They need no account or microphone.

## Test the packaged engine

Build the release in a clean checkout with `./scripts/Package.ps1`. The default staged application is in `.build/publish`. Adjust the path if you selected a different folder.

```powershell
dotnet restore tests/Are.Tests.csproj -r win-x64 --locked-mode
dotnet build tests/Are.Tests.csproj -c Release --no-restore
& ./tests/bin/Release/net10.0/win-x64/Are.Tests.exe
$cli = (Resolve-Path .build/publish/are.exe).Path
./tests/Acceptance.ps1 -Cli $cli
./tests/Inputs.ps1 -Cli $cli
./tests/Install.ps1 -VerifyPreservation
```

1. The .NET executable checks 46 numerical, paper and input cases. It then tests model selection, key protection, HTTP requests, chat history, structured choices, mocked Antigravity responses, WebSocket events, audio, mute and cancellation.
2. The acceptance tests cover study setup, CLI and JSON commands, repairs, numerical outcomes, exports, replay, learned rules, row boundaries and changed inputs. They check the edited CSV digest, altered baseline readings and logs, duplicate reviews, stale targets and transfer across filenames. The blocked original tutorial run is intentional.
3. The 27 input checks cover local modules, ZIPs, pure Python wheels, isolation, limits, timeouts and recovery. The CLI must remain available after a guest failure.
4. The installer test uses a new folder beneath `.build` and disables registration, shortcuts and automatic launch. It compares each file with the staged release, runs all three examples, verifies three export formats and removes that test installation. The preservation option adds a file and modifies an installed document in the disposable copy. Both must survive. Run the test without the switch to check an untouched installation.

If you use a nondefault package location, pass `-Setup` and `-Payload` to the installer test. Keep the release staging folder private. Test evidence remains under `.build`. Keep it out of the source archive.

## Reproduce the desktop checks

1. Start the staged `Adaptive.exe --setup` with a new `ARE_HOME` and a separate WebView2 user data folder. The application should let you continue offline. No API request is required.
2. Start the tutorial. Check the original missing path, approve the change to a copy, then omit the highest score. Verify 0.42 and 0.031 against the fictional table. Check that the gap falls to 0.30. Finish and inspect the separate runs.
3. Test the light and dark themes. Open **Workspace guide**. Tab and Shift+Tab should keep focus inside the dialog. Escape should return focus to the opening button. Try the same in **Edit comparison**.
4. In a disposable study, save a reported number such as `88.000000000000000123`. Check that it survives reopening the editor. Its exact comparison with 88 must differ.
5. Try **Django code review** with an unchanged plan. Verify 44 of 50 cases and 88%. Reverse the first review label on a copy. Check that the changed result becomes 43 of 50 and 86%. Inspect the scope note in the report.
6. Test **Ask** offline. The explanation should reference the selected run. After a suggested question, keep focus in the composer. After **Suggest next step**, keep focus in the dialog. Escape must return focus to **Ask**. No proposed action should execute without selection. Check the evidence preview before any online use.
7. Open **Debt and growth**. Confirm the baseline shows −0.0222%. Select **Include all 20 rows** and check for +0.3014%. Verify that the number of numeric observations changes from seven to eight and that only the range changes. See the [independent workbook check](../examples/debt/README.md).

For simulated desktop audio, the Debug host supports an `ARE_CLI` override pointing to `Are.Tests.exe`. The test adapter runs only under a path ending in `.build/voice-lab`. Use a clean folder, `ARE_RUNTIME` set to the local `.runtime/python` directory and a fake WebView2 microphone. The fixture itself supplies a synthetic key. Choose Gemini without entering a key. The fixture records counters in `voice-events.json`. Do not put credentials there. Release builds ignore the override. The simulations cannot establish live provider availability, microphone quality or speech latency.

## Check a Linux build

Use `./scripts/Package-Linux.ps1` for a self-contained archive. Extract it on glibc Linux x64 as an ordinary user. Use a new `ARE_HOME`. Run the commands in the [quick start](../README.md). All three examples must agree with the Windows results above. The archive has no HTTP service. A job runner can use `are serve` as a private child process.

## Scope of the checks

Keep provider account tests separate because they send selected evidence and may cost money. Test signing, registration, upgrade, shortcut behavior and accessibility with representative users on clean supported PCs before distributing an institutional build. Verify scientific methods and input quality independently of this software.
