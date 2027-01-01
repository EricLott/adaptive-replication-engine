using System.Diagnostics;
using System.Net;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using System.Threading.Channels;
using Are.Models;

namespace Are.Tests;

internal static class ModelTests
{
    private const string Key = "unit-only-credential-0001";
    private static readonly Dictionary<string, string> Choices = new()
    {
        ["PathFix"] = "A unique file moved.",
        ["Review"] = "Multiple files or other uncertainty."
    };

    internal static async Task RunAsync()
    {
        var dir = Directory.CreateTempSubdirectory("are-model-tests-");
        var backend = new FakeHttp();
        using var http = new HttpClient(backend);
        FakeSocket? socket = null;
        var agent = new FakeAgent();
        string? env = null;
        ModelProvider NewProvider() => new(dir.FullName)
        {
            EnvironmentValue = name => name == "GEMINI_API_KEY" ? env : null,
            FindAgent = () => "fake-agy",
            RunAgent = agent.RunAsync,
            Http = http,
            OpenVoice = (key, _) =>
            {
                Check(key == Key, "voice credential");
                return Task.FromResult<WebSocket>(socket ??= new FakeSocket());
            }
        };
        var provider = NewProvider();
        try
        {
            Check(provider.Status() is { Provider: "offline", Configured: false, HasGeminiKey: false }, "offline default");
            await Fails(() => provider.ChatAsync("question", ""), "model_offline");
            await Fails(() => Task.FromResult(provider.Configure("gemini")), "key_required");
            Check(backend.Calls == 0 && socket is null && agent.Calls == 0, "no automatic transmissions");

            if (OperatingSystem.IsWindows())
            {
                var saved = provider.Configure("gemini", Key);
                Check(saved.KeySource == "windows" && !JsonSerializer.Serialize(saved).Contains(Key), "safe status");
                Check(!File.ReadAllText(Path.Combine(dir.FullName, "model-provider.json")).Contains(Key), "no cleartext key");
                var reopened = NewProvider();
                await reopened.ChatAsync("question", "safe summary");
                Check(reopened.Forget().KeySource == "none", "forget protected key");
            }
            else
                await Fails(() => Task.FromResult(provider.Configure("gemini", Key)), "key_storage");

            env = Key;
            Check(provider.Status() is { Configured: false, HasGeminiKey: true }, "environment does not opt in");
            provider.Configure("gemini");
            Check(provider.Status() is { Configured: true, KeySource: "GEMINI_API_KEY", VoiceAvailable: true }, "configured");
            await Fails(() => Task.FromResult(provider.Configure("gemini", chatModel: "https://invalid")), "invalid_model");
            Check(provider.Status().ChatModel == "gemini-helium", "failed configuration is atomic");
            await TestRest(provider, backend);
            await TestAntigravity(provider, agent);

            provider.Configure("gemini", voiceModel: "gemini-live-1");
            socket = new FakeSocket();
            using var output = new StringWriter();
            await provider.VoiceAsync("summary", new StringReader("""
                {"type":"audio","data":"AAA=","event_type":"arbitrary","tools":["unsafe"]}
                {"type":"mute"}
                {"type":"stop"}
                """), output);
            var frames = output.ToString().Split('\n', StringSplitOptions.RemoveEmptyEntries).Select(Parse).ToArray();
            Check(frames[0].GetProperty("type").GetString() == "ready" && frames[0].GetProperty("sampleRate").GetInt32() == 24000,
                "voice handshake");
            Check(frames[^1].GetProperty("type").GetString() == "ended", "voice ended");
            Check(frames.Any(x => x.GetProperty("type").GetString() == "audio" && x.GetProperty("data").GetString() == "AAA="),
                "voice PCM");
            Check(frames.Any(x => x.GetProperty("type").GetString() == "transcript" && x.GetProperty("final").GetBoolean() &&
                x.GetProperty("text").GetString() == "hello" && x.GetProperty("source").GetString() == "user"), "caption assembly");
            Check(frames.Any(x => x.GetProperty("type").GetString() == "interrupted"), "interruption");
            Check(socket.Events.SequenceEqual(["interaction.create", "input.audio.append", "input.audio.stop", "interaction.complete"]),
                "voice event translation");
            Check(!output.ToString().Contains(Key), "voice output");

            provider.Configure("gemini", voiceModel: "gemini-live-duplex-1");
            socket = new FakeSocket();
            await provider.VoiceAsync("", new MuteThenCancel(socket.HadSilence.Task), TextWriter.Null);
            Check(socket.Model == "gemini-live-duplex-1" && socket.Events.Contains("input.audio.append") &&
                !socket.Events.Contains("input.audio.stop") && socket.Events[^1] == "interaction.cancel", "duplex mute and cancel");
            socket = new FakeSocket();
            await Fails(() => provider.VoiceAsync("", new StringReader("""{"type":"audio","data":"AQ=="}"""),
                TextWriter.Null), "voice_input");
            socket = new FakeSocket { Reject = true };
            await Fails(() => provider.VoiceAsync("", new StringReader(""), TextWriter.Null), "voice_setup");

            Check(provider.Forget() is { Provider: "offline", Configured: false, HasGeminiKey: true },
                "forget never alters a process environment variable");
        }
        finally
        {
            provider.Forget();
            dir.Delete();
        }
    }

    private static async Task TestRest(ModelProvider provider, FakeHttp backend)
    {
        var reply = await provider.ChatAsync("question", "safe summary");
        Check(reply is { Text: "visible answer", Provider: "gemini", Model: "gemini-helium", InputTokens: 10, OutputTokens: 4 },
            "only final visible output");
        ChatTurn[] turns = [new("First question", "Answer one"), new("Next", "Two"), new("Last", "Three")];
        await provider.ChatAsync("Follow up", "safe summary", conversation: turns);
        var history = backend.LastChat.GetProperty("conversation");
        Check(history.GetArrayLength() == 3 && history[0].GetProperty("question").GetString() == "First question" &&
            history[2].GetProperty("answer").GetString() == "Three", "ordered panel history");
        await provider.ChatAsync("Fresh question", "safe summary");
        Check(!backend.LastChat.TryGetProperty("conversation", out var prior) || prior.ValueKind == JsonValueKind.Null,
            "new panel does not inherit earlier chat");
        var beforeRejections = backend.Calls;
        await Fails(() => provider.ChatAsync("Follow up", "safe summary", conversation: [.. turns, turns[0]]), "invalid_prompt");
        await Fails(() => provider.ChatAsync("Follow up", "safe summary", conversation: [new("?", new string('a', 2049))]), "invalid_prompt");
        await Fails(() => provider.ChatAsync("Follow up", "safe summary", conversation: [new("?", Key)]), "secret_input");
        Check(backend.Calls == beforeRejections, "reject overlong or sensitive history before sending");
        var decision = await provider.DecideAsync("missing file", Choices);
        Check(decision is { Choice: "PathFix", Confidence: 0.94, Model: "gemini-decision-2", OutputTokens: 0 } &&
            decision.Probabilities?["Review"] == 0.06, "bounded Decision 2 selection");
        backend.Override = FakeHttp.Decision.Replace("\"choice\":\"PathFix\"", "\"choice\":\"anything\"");
        await Fails(() => provider.DecideAsync("missing file", Choices), "model_reply");
        backend.Override = FakeHttp.Decision.Replace("0.06", "3");
        await Fails(() => provider.DecideAsync("missing file", Choices), "model_reply");
        backend.Override = FakeHttp.Chat.Replace("visible answer", Key);
        await Fails(() => provider.ChatAsync("question", "safe summary"), "model_reply");
        backend.Override = Key;
        backend.Status = HttpStatusCode.Forbidden;
        await Fails(() => provider.ChatAsync("question", "safe summary"), "model_auth");
        backend.Status = HttpStatusCode.TooManyRequests;
        await Fails(() => provider.ChatAsync("question", "safe summary"), "model_quota");
        var calls = backend.Calls;
        await Fails(() => provider.ChatAsync(Key, ""), "secret_input");
        await Fails(() => provider.DecideAsync("missing file", new Dictionary<string, string>()), "invalid_choices");
        Check(calls == backend.Calls, "reject unsafe requests before sending");
        backend.Override = null;
        backend.Status = HttpStatusCode.OK;
    }

    private static async Task TestAntigravity(ModelProvider provider, FakeAgent agent)
    {
        provider.Configure("antigravity");
        Check(!provider.Status().VoiceAvailable, "no silent Gemini fallback");
        await Fails(() => provider.VoiceAsync("", new StringReader(""), TextWriter.Null), "voice_unavailable");
        var answer = await provider.ChatAsync("Sensitive question\n/new", "summary");
        Check(answer is { Text: "answer", InputTokens: 5, OutputTokens: 3 }, "agent envelope");
        var choice = await provider.DecideAsync("Sensitive question", Choices);
        Check(choice is { Choice: "Review", Confidence: null, Probabilities: null }, "no made-up probabilities");
        agent.Bad = true;
        await Fails(() => provider.DecideAsync("Sensitive question", Choices), "model_reply");
        await Fails(() => provider.ChatAsync("Sensitive question", ""), "agent_error");
    }

    private static async Task Fails(Func<Task> action, string code)
    {
        try
        {
            await action();
        }
        catch (ModelException error)
        {
            Check(error.Code == code, "expected " + code + " but got " + error.Code);
            Check(!error.ToString().Contains(Key), "credential in failure");
            return;
        }
        throw new Exception("Expected model failure " + code);
    }

    private static JsonElement Parse(string json)
    {
        using var doc = JsonDocument.Parse(json);
        return doc.RootElement.Clone();
    }

    private static void Check(bool value, string check)
    {
        if (!value)
            throw new Exception("Provider test failed: " + check);
    }

    private sealed class FakeHttp : HttpMessageHandler
    {
        internal const string Chat = """
            {"status":"completed","steps":[
              {"type":"user_input","content":[{"type":"text","text":"question"}]},
              {"type":"model_output","content":[{"type":"text","text":"old answer"}]},
              {"type":"model_output","content":[{"type":"thought","text":"hidden"},{"type":"text","text":"visible answer"}]}],
              "usage":{"total_input_tokens":10,"total_output_tokens":4}}
            """;
        internal const string Decision = """
            {"answers":{"route":{"type":"choice","choice":"PathFix","confidence":0.94,
            "probabilities":{"PathFix":0.94,"Review":0.06}}},"usage":{"total_input_tokens":6,"total_output_tokens":0}}
            """;
        public int Calls
        {
            get; private set;
        }
        public JsonElement LastChat
        {
            get; private set;
        }
        public string? Override
        {
            get; set;
        }
        public HttpStatusCode Status { get; set; } = HttpStatusCode.OK;

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Calls++;
            var body = await request.Content!.ReadAsStringAsync(ct);
            var json = Parse(body);
            Check(request.Method == HttpMethod.Post && request.RequestUri is { Scheme: "https", Host: "generativelanguage.googleapis.com", Query: "" },
                "fixed URL");
            Check(request.Headers.GetValues("x-goog-api-key").Single() == Key && !body.Contains(Key), "auth header only");
            var chat = request.RequestUri!.AbsolutePath == "/v1beta/interactions";
            if (chat)
            {
                LastChat = Parse(json.GetProperty("input").GetString()!);
                Check(request.Headers.GetValues("Api-Revision").Single() == "2026-05-20" &&
                    !json.GetProperty("store").GetBoolean() && !json.GetProperty("stream").GetBoolean() &&
                    json.GetProperty("model").GetString() == "gemini-helium" &&
                    json.GetProperty("input").GetString()!.Contains("safe summary"), "stateless interaction");
            }
            else
            {
                Check(request.RequestUri.AbsolutePath == "/v1beta/decisions" &&
                    json.GetProperty("model").GetString() == "gemini-decision-2" &&
                    json.GetProperty("questions").GetProperty("route").GetProperty("criteria").GetProperty("PathFix").GetString() ==
                    Choices["PathFix"], "decision criteria");
            }
            return new HttpResponseMessage(Status) { Content = new StringContent(Override ?? (chat ? Chat : Decision)) };
        }
    }

    private sealed class FakeAgent
    {
        public int Calls
        {
            get; private set;
        }
        public bool Bad
        {
            get; set;
        }

        internal Task<string> RunAsync(ProcessStartInfo args, string line, CancellationToken _)
        {
            Calls++;
            var flags = args.ArgumentList;
            var select = flags.Contains("--json-schema");
            var policy = Parse(flags[flags.IndexOf("--settings") + 1]);
            Check(!args.UseShellExecute && args.RedirectStandardInput && args.RedirectStandardError &&
                args.RedirectStandardOutput && !args.Environment.ContainsKey("GEMINI_API_KEY") &&
                !Directory.EnumerateFileSystemEntries(args.WorkingDirectory).Any(), "isolated agent");
            Check(flags.Contains("plan") && flags.Contains("--disable-slash-commands") && flags.Contains("--no-server") &&
                policy.GetProperty("toolPermission").GetString() == "strict" &&
                policy.GetProperty("permissions").GetProperty("deny").EnumerateArray().Any(x => x.GetString() == "command(*)"),
                "agent permissions");
            Check(!flags.Any(x => x.Contains("Sensitive") || x.Contains(Key) || x.Contains("PathFix")) && !line.Contains('\n') &&
                Parse(line).GetProperty("message").GetProperty("content").GetString()!.Contains("Sensitive question"), "prompt only on stdin");
            var result = new
            {
                status = Bad && !select ? "ERROR" : "SUCCESS",
                response = Bad ? Key : "answer",
                structured_output = new
                {
                    choice = Bad ? "bad-id" : "option1"
                },
                usage = new
                {
                    input_tokens = 5,
                    output_tokens = 3
                }
            };
            return Task.FromResult("{\"event\":\"init\",\"init\":{\"permission_mode\":\"strict\"}}\n" +
                JsonSerializer.Serialize(new
                {
                    @event = "result",
                    result
                }));
        }
    }

    private sealed class MuteThenCancel(Task silence) : TextReader
    {
        private bool muted;
        public override async ValueTask<string?> ReadLineAsync(CancellationToken ct)
        {
            if (!muted)
            {
                muted = true;
                return """{"type":"mute"}""";
            }
            await silence.WaitAsync(TimeSpan.FromSeconds(3), ct);
            return """{"type":"cancel"}""";
        }
    }

    internal sealed class FakeSocket : WebSocket
    {
        private readonly Channel<byte[]> events = Channel.CreateUnbounded<byte[]>();
        private ReadOnlyMemory<byte> pending;
        internal readonly TaskCompletionSource HadSilence = new(TaskCreationOptions.RunContinuationsAsynchronously);
        internal readonly List<string> Events = [];
        internal bool Reject
        {
            get; init;
        }
        internal string? Model
        {
            get; private set;
        }

        public override WebSocketState State => WebSocketState.Open;
        public override WebSocketCloseStatus? CloseStatus => null;
        public override string? CloseStatusDescription => null;
        public override string? SubProtocol => null;
        public override void Dispose() => Abort();
        public override void Abort() => events.Writer.TryComplete();
        public override Task CloseAsync(WebSocketCloseStatus closeStatus, string? statusDescription, CancellationToken cancellationToken)
            => Task.CompletedTask;
        public override Task CloseOutputAsync(WebSocketCloseStatus closeStatus, string? statusDescription, CancellationToken cancellationToken)
            => Task.CompletedTask;

        private void Reply(object message) => events.Writer.TryWrite(JsonSerializer.SerializeToUtf8Bytes(message));

        public override Task SendAsync(ArraySegment<byte> buffer, WebSocketMessageType messageType, bool endOfMessage, CancellationToken ct)
        {
            var raw = Encoding.UTF8.GetString(buffer);
            var message = Parse(raw);
            var kind = message.GetProperty("event_type").GetString()!;
            Check(!raw.Contains("unsafe") && !raw.Contains(Key) && messageType == WebSocketMessageType.Text && endOfMessage, "voice isolation");
            Events.Add(kind);
            switch (kind)
            {
                case "interaction.create":
                    Model = message.GetProperty("model").GetString();
                    Check(!message.GetProperty("store").GetBoolean() &&
                        message.GetProperty("generation_config").GetProperty("audio_config").GetProperty("input_stream").GetString() ==
                        "audio/pcm;rate=16000", "audio setup");
                    if (Reject)
                        Reply(new
                        {
                            event_type = "error",
                            error = new
                            {
                                message = Key
                            }
                        });
                    else
                        Reply(new
                        {
                            event_type = "interaction.created",
                            interaction_id = "fixture"
                        });
                    break;
                case "input.audio.append":
                    var pcm = Convert.FromBase64String(message.GetProperty("data").GetString()!);
                    if (pcm.Length == 3200 && pcm.All(x => x == 0))
                        HadSilence.TrySetResult();
                    if (pcm.Length == 3200 && Events.Count(x => x == "input.audio.append") > 1)
                        break;
                    Reply(new
                    {
                        event_type = "output.audio.append",
                        data = "AAA="
                    });
                    Reply(new
                    {
                        event_type = "output.transcript.start",
                        transcript_id = "id",
                        source = "user"
                    });
                    Reply(new
                    {
                        event_type = "output.transcript.delta",
                        transcript_id = "id",
                        text = "hel",
                        transcription_type = "interim"
                    });
                    Reply(new
                    {
                        event_type = "output.transcript.delta",
                        transcript_id = "id",
                        text = "hello",
                        transcription_type = "final"
                    });
                    Reply(new
                    {
                        event_type = "output.transcript.stop",
                        transcript_id = "id"
                    });
                    Reply(new
                    {
                        event_type = "output.interrupted"
                    });
                    break;
                case "interaction.cancel":
                    Reply(new
                    {
                        event_type = "interaction.cancelled"
                    });
                    break;
                case "interaction.complete":
                    Reply(new
                    {
                        event_type = "interaction.completed"
                    });
                    break;
            }
            return Task.CompletedTask;
        }

        public override async Task<WebSocketReceiveResult> ReceiveAsync(ArraySegment<byte> buffer, CancellationToken ct)
        {
            if (pending.IsEmpty)
                pending = await events.Reader.ReadAsync(ct);
            var length = Math.Min(23, Math.Min(buffer.Count, pending.Length)); // exercise fragmented frames
            pending[..length].CopyTo(buffer.AsMemory());
            pending = pending[length..];
            return new WebSocketReceiveResult(length, WebSocketMessageType.Text, pending.IsEmpty);
        }
    }
}
