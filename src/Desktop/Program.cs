using System.Diagnostics;
using System.Text;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace Adaptive.Desktop;

internal static class Program
{
    [STAThread]
    static void Main()
    {
        ApplicationConfiguration.Initialize();
        Application.Run(new Workbench());
    }
}

internal sealed class Workbench : Form
{
    const string Host = "studio.adaptive.example";
    const string StartPage = "https://studio.adaptive.example/index.html";
    readonly WebView2 browser = new() { Dock = DockStyle.Fill, DefaultBackgroundColor = Color.White };
    readonly CliConnection cli = new();
    bool closing, voiceConsent;
    bool initialSetup = Environment.GetCommandLineArgs().Skip(1).Any(arg => arg == "--setup");
    public Workbench()
    {
        Text = "Adaptive Replication Engine";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        BackColor = Color.White;
        StartPosition = FormStartPosition.CenterScreen;
        var work = Screen.PrimaryScreen?.WorkingArea ?? new Rectangle(0, 0, 1300, 860);
        MinimumSize = new Size(600, 500);
        ClientSize = new Size(Math.Min(work.Width - 55, 1340), Math.Min(work.Height - 96, 880));
        Controls.Add(browser);
        Shown += async (_, _) => await Open();
        FormClosing += (_, _) => { closing = true; cli.Dispose(); };
    }
    async Task Open()
    {
        try
        {
            string path = Path.Combine(AppContext.BaseDirectory, "ui");
            if (!File.Exists(Path.Combine(path, "index.html")) || !File.Exists(CliConnection.CliPath))
                throw new FileNotFoundException();
            var profile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "AdaptiveReplication", "WebView");
#if DEBUG
            profile = Path.Combine(Environment.GetEnvironmentVariable("ARE_HOME") ?? Path.GetTempPath(), "webview-debug");
#endif
            var env = await CoreWebView2Environment.CreateAsync(null, profile);
            await browser.EnsureCoreWebView2Async(env);
            var core = browser.CoreWebView2;
            core.Settings.AreHostObjectsAllowed = false;
            core.Settings.AreDevToolsEnabled = false;
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.Settings.IsPasswordAutosaveEnabled = false;
            core.Settings.IsGeneralAutofillEnabled = false;
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.IsZoomControlEnabled = true;
            core.Settings.IsWebMessageEnabled = true;
            core.Settings.IsBuiltInErrorPageEnabled = false;
            core.SetVirtualHostNameToFolderMapping(Host, path, CoreWebView2HostResourceAccessKind.Deny);
            core.NavigationStarting += (_, e) => { e.Cancel = e.Uri != StartPage; };
            core.NewWindowRequested += (_, e) => { e.Handled = true; };
            core.DownloadStarting += (_, e) => e.Cancel = true;
            core.PermissionRequested += (_, e) =>
            {
                e.SavesInProfile = false;
                e.State = voiceConsent && e.PermissionKind == CoreWebView2PermissionKind.Microphone &&
                    e.Uri.StartsWith("https://" + Host + "/", StringComparison.Ordinal) ?
                    CoreWebView2PermissionState.Allow : CoreWebView2PermissionState.Deny;
            };
            core.WebMessageReceived += HandleMessage;
            browser.AllowExternalDrop = false;
            core.Navigate(StartPage);
        }
        catch (WebView2RuntimeNotFoundException)
        {
            MessageBox.Show("Install the Microsoft Edge WebView2 Evergreen Runtime, then open Adaptive again. The are.exe command line works without WebView2.", Text);
            Close();
        }
        catch (Exception e)
        {
            MessageBox.Show("Adaptive could not open the local interface. Reinstall Adaptive if the problem continues.\n\n" + e.Message, Text);
            Close();
        }
    }
    void Send(object message)
    {
        if (!closing && browser.CoreWebView2?.Source == StartPage)
            browser.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(message));
    }
    string? SelectFile(string type)
    {
        if (type == "folder")
        {
            using var folder = new FolderBrowserDialog { Description = "Select the study’s code and data folder", UseDescriptionForTitle = true, ShowNewFolderButton = false };
            return folder.ShowDialog(this) == DialogResult.OK ? folder.SelectedPath : null;
        }
        if (type == "report")
        {
            using var save = new SaveFileDialog
            {
                Title = "Save an evidence report",
                Filter = "Web page (*.html)|*.html|JSON evidence (*.json)|*.json|Markdown (*.md)|*.md",
                FileName = "Evidence-" + DateTime.Now.ToString("yyyy-MM-dd-HHmmss"),
                OverwritePrompt = false,
                AddExtension = true
            };
            return save.ShowDialog(this) == DialogResult.OK ? save.FileName : null;
        }
        using var file = new OpenFileDialog
        {
            CheckFileExists = true,
            Multiselect = false,
            Filter = type == "paper" ?
            "Papers (*.pdf, *.md, *.txt)|*.pdf;*.md;*.txt" : "Study archive (*.zip)|*.zip",
            Title = type == "paper" ? "Select a paper" : "Select a code archive"
        };
        return file.ShowDialog(this) == DialogResult.OK ? file.FileName : null;
    }
    async void HandleMessage(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (closing || e.Source != StartPage)
            return;
        long id = 0;
        try
        {
            if (e.WebMessageAsJson.Length > 2_000_000)
                return;
            using var envelope = JsonDocument.Parse(e.WebMessageAsJson);
            id = envelope.RootElement.GetProperty("id").GetInt64();
            JsonElement req = envelope.RootElement.GetProperty("request");
            string? command = req.GetProperty("command").GetString();
            switch (command)
            {
                case "startup":
                    Send(new
                    {
                        id,
                        response = new
                        {
                            ok = true,
                            data = new
                            {
                                setup = initialSetup
                            }
                        }
                    });
                    initialSetup = false;
                    break;
                case "choose":
                    var file = SelectFile(req.GetProperty("kind").GetString()!);
                    Send(new
                    {
                        id,
                        response = new
                        {
                            ok = true,
                            data = file
                        }
                    });
                    break;
                case "openPaper":
                    // Only open known publications. A study cannot supply an arbitrary shell target.
                    string url = req.TryGetProperty("example", out var example) && example.GetString() == "debt"
                        ? "https://carmenreinhart.com/wp-content/uploads/2020/02/36_data.pdf#page=8"
                        : "https://leopoldomt.github.io/assets/pdf/2026-vem.pdf#page=4";
                    Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
                    Send(new
                    {
                        id,
                        response = new
                        {
                            ok = true,
                            data = true
                        }
                    });
                    break;
                case "voiceStart":
                    if (!req.TryGetProperty("online", out var online) || !online.GetBoolean())
                        throw new InvalidOperationException();
                    // Reset permission if a new CLI session cannot be opened.
                    voiceConsent = false;
                    cli.StartVoice(req, ev =>
                    {
                        if (ev.TryGetProperty("type", out var type))
                        {
                            if (type.GetString() == "ready")
                                voiceConsent = true;
                            if (type.GetString() is "ended" or "error")
                                voiceConsent = false;
                        }
                        Send(new
                        {
                            voice = ev
                        });
                    });
                    Send(new
                    {
                        id,
                        response = new
                        {
                            ok = true,
                            data = true
                        }
                    });
                    break;
                case "voiceInput":
                    var item = req.GetProperty("event");
                    var inputType = item.GetProperty("type").GetString();
                    if (inputType is "cancel" or "stop")
                        voiceConsent = false;
                    await cli.VoiceInput(item);
                    if (id != 0)
                        Send(new
                        {
                            id,
                            response = new
                            {
                                ok = true,
                                data = true
                            }
                        });
                    break;
                case "stop":
                    cli.Cancel();
                    Send(new
                    {
                        id,
                        response = new
                        {
                            ok = true,
                            data = true
                        }
                    });
                    break;
                default:
                    var result = await cli.Call(req.GetRawText());
                    Send(new
                    {
                        id,
                        response = result
                    });
                    break;
            }
        }
        catch (Exception)
        {
            if (id != 0)
                Send(new
                {
                    id,
                    response = new
                    {
                        ok = false,
                        error = new
                        {
                            message = "The local command stopped. Try again or reopen Adaptive."
                        }
                    }
                });
        }
    }
}
