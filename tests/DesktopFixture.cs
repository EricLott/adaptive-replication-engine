using System.Net;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using Are.Models;

namespace Are.Tests;

// Optional test-process entry point for the Debug Windows host only. No test transport
// is compiled into are.exe or the installer. Use a separate .build/voice-lab library.
internal static class DesktopFixture
{
    public static async Task Run(string[] args)
    {
        Console.OutputEncoding = new UTF8Encoding(false);
        Console.InputEncoding = new UTF8Encoding(false);
        var path = Environment.GetEnvironmentVariable("ARE_HOME") ?? "";
        if (!Path.GetFullPath(path).Replace('\\', '/').EndsWith("/.build/voice-lab", StringComparison.Ordinal))
            throw new InvalidOperationException("This fixture only supports .build/voice-lab.");
        var library = new Library(path);
        using var http = new HttpClient(new LocalTransport());
        var fakeSocket = new ModelTests.FakeSocket();
        var provider = new ModelProvider(library.Root)
        {
            EnvironmentValue = name => name == "GEMINI_API_KEY" ? "local-test-placeholder" : null,
            FindAgent = () => null,
            RunAgent = (_, _, _) => throw new InvalidOperationException(),
            Http = http,
            OpenVoice = (_, _) => Task.FromResult<WebSocket>(fakeSocket)
        };
        using var engine = new CommandEngine(library, provider);
        using var timeout = new CancellationTokenSource(TimeSpan.FromMinutes(45));
        if (args[0] == "voice")
        {
            try
            {
                await engine.Voice(Arguments.Parse(args), timeout.Token);
            }
            finally
            {
                Data.Save(Path.Combine(path, "voice-events.json"), new
                {
                    fakeSocket.Model,
                    audioFrames = fakeSocket.Events.Count(x => x == "input.audio.append"),
                    muted = fakeSocket.Events.Contains("input.audio.stop"),
                    stopped = fakeSocket.Events.Contains("interaction.complete"),
                    cancelled = fakeSocket.Events.Contains("interaction.cancel")
                }, true);
            }
            return;
        }
        while (await Console.In.ReadLineAsync(timeout.Token) is string line)
        {
            try
            {
                var request = Data.Decode<Request>(line);
                if (request.ApiKey != null || request.Github != null)
                    throw new UserError("Use the built-in simulation only.");
                var result = await engine.Dispatch(request, timeout.Token);
                Console.WriteLine(JsonSerializer.Serialize(new
                {
                    version = Data.Version,
                    ok = true,
                    data = result
                }, Data.Json));
            }
            catch (Exception ex)
            {
                Console.WriteLine(JsonSerializer.Serialize(new
                {
                    ok = false,
                    error = new
                    {
                        message = ex.Message
                    }
                }, Data.Json));
            }
        }
    }
    private sealed class LocalTransport : HttpMessageHandler
    {
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage message, CancellationToken ct)
        {
            using var doc = JsonDocument.Parse(await message.Content!.ReadAsStringAsync(ct));
            var input = doc.RootElement;
            if (message.RequestUri!.AbsolutePath.EndsWith("/interactions"))
                return Reply(new
                {
                    status = "completed",
                    steps = new[]{new{type="model_output",content=new[]{
                    new{type="text",text="Simulated response. Check the values in the Results table."}}}},
                    usage = new
                    {
                        total_input_tokens = 9,
                        total_output_tokens = 11
                    }
                });
            var criteria = input.GetProperty("questions").GetProperty("route").GetProperty("criteria");
            var probs = criteria.EnumerateObject().ToDictionary(p => p.Name, p => p.Name == "review" ? 1.0 : 0.0);
            return Reply(new
            {
                answers = new
                {
                    route = new
                    {
                        type = "choice",
                        choice = "review",
                        confidence = 1.0,
                        probabilities = probs
                    }
                }
            });
        }
        static HttpResponseMessage Reply(object body) => new(HttpStatusCode.OK)
        {
            Content = new StringContent(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json")
        };
    }
}
