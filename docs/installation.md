# Windows installation

1. Close Adaptive Replication Engine and finish any running CLI checks. Open `Adaptive-Replication-Engine-Setup-0.1.1-x64.exe` on a Windows 10 or 11 x64 computer.
2. Select **Desktop shortcut** if you want one. Setup installs the app for your Windows account. It adds two Start menu entries and leaves your PATH unchanged.
3. Leave **Open Adaptive Replication Engine** selected and choose **Finish**. The app opens a one-time provider choice before the tutorial. Choose **Continue offline**, select an existing Antigravity CLI sign-in or save a Gemini key. The app uses the CLI to protect the key for your Windows account. The installer process never receives it.
4. If you skip launch at the end of setup, choose **Connect an AI provider** on the tutorial screen or open **Settings** at any time.

The app includes .NET and a local Python sandbox. The desktop window uses the [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/en-us/microsoft-edge/webview2/). On a PC without this runtime, install the x64 Evergreen Runtime before opening the desktop app. The CLI works independently of WebView2.

## Use the CLI

Open **Replication command prompt** in the Start menu. It shows the built-in help in the program folder. From any PowerShell window you can use the full path.

```powershell
$engine = Join-Path $env:LOCALAPPDATA 'Programs\Adaptive Replication Engine\are.exe'
& $engine --version
& $engine --help
```

Keep your work outside the application folder. The default library is `%LOCALAPPDATA%\AdaptiveReplication\Library`. The CLI also supports a separate library with `--home`.

## Update or uninstall

Run the next installer under the same Windows account. Setup checks the existing installation marker and prepares the new files in a separate folder before switching versions. It refuses to replace an unrelated directory or downgrade an installation. If it finds additional or edited files, check the sibling folder with `.previous-` in its name. It can also contain files that the newer release no longer ships.

To remove the app, open Windows **Settings**, choose **Apps**, select **Adaptive Replication Engine** and choose **Uninstall**. The uninstaller preserves your library and settings. Use **Forget** in the [provider settings](providers.md) before uninstalling if you want to remove the stored key. The uninstaller checks individual package files and leaves edited files in place. A leftover folder can prevent a fresh install. Review its contents and move any files you need before choosing a new installation.

## Build the installer

Use a Windows x64 machine with PowerShell 7.4 or newer, the .NET 10 SDK, Node.js with npm, and [NSIS 3](https://nsis.sourceforge.io/Download). Run this from the project root.

```powershell
./scripts/Package.ps1
```

The first build obtains pinned example and interpreter files and restores dependencies. The script builds the UI and publishes both self-contained executables to `.build\publish`. It includes the project documentation, notices and licenses. The compiled installer appears in `artifacts`. Check the SHA-256 printed by the script. The build does not sign or install the file.

- Use `-MakeNsis <full-path-to-makensis.exe>` to select a specific NSIS compiler.
- Use `-NoRestore` after staging the Python runtime, studies, UI dependencies and matching .NET runtime packs.
- For a new build, use an empty folder with `-PublishDir .build\publish-next`. For an unchanged staged payload use `-PayloadOnly -PublishDir .build\publish`. This skips all builds and downloads. Only use a directory prepared for distribution.

## Test without registering the app

Use a new directory for each test. The [NSIS destination argument](https://nsis.sourceforge.io/Docs/Chapter3.html) must be the last argument. Keep its value unquoted, even when it contains spaces. Test mode skips registration, shortcuts and app launch. Pass `/TESTMODE` again to remove that test copy.

```powershell
$setup = Resolve-Path '.\artifacts\Adaptive-Replication-Engine-Setup-0.1.1-x64.exe'
$test = Join-Path $env:TEMP ('Adaptive test ' + [guid]::NewGuid().ToString('N'))
$install = Start-Process -FilePath $setup.Path -ArgumentList "/S /TESTMODE /D=$test" -Wait -PassThru -WindowStyle Hidden
if ($install.ExitCode -ne 0) { throw 'Test installation failed.' }
& (Join-Path $test 'are.exe') --version
if ($LASTEXITCODE -ne 0) { throw 'The installed CLI could not run.' }
$remove = Start-Process -FilePath (Join-Path $test 'Uninstall.exe') -ArgumentList '/S /TESTMODE' -Wait -PassThru -WindowStyle Hidden
if ($remove.ExitCode -ne 0 -or (Test-Path -LiteralPath $test)) { throw 'Check the test folder for leftovers.' }
```

The file fingerprints use [Windows Installer file hashes](https://learn.microsoft.com/en-us/windows/win32/api/msi/nf-msi-msigetfilehashw) to detect local edits. Verify the provenance of the installer separately before distributing it.
