using System.Net.WebSockets;
using System.Text.Json;

namespace Are.Models;

// One CLI session owns one socket. User input never becomes an arbitrary Gemini event.
// Only the desktop captures and plays audio. This layer relays PCM and keeps the key out of the UI.
internal static class LiveSession
{
    private const int FrameLimit = 1_048_576;
    private static readonly string Silence = Convert.ToBase64String(new byte[3200]); // 100 ms at 16 kHz

    internal static async Task RunAsync(Func<string, CancellationToken, Task<WebSocket>> connect,
        string key, string model, string instructions, TextReader stdin, TextWriter stdout, CancellationToken ct)
    {
        using var handshake = CancellationTokenSource.CreateLinkedTokenSource(ct);
        handshake.CancelAfter(TimeSpan.FromSeconds(20));
        using var socket = await connect(key, handshake.Token);
        await SendAsync(socket, new
        {
            event_type = "interaction.create",
            model,
            store = false,
            system_instruction = instructions,
            generation_config = new
            {
                speech_config = new[] { new { voice = "Fola", language = "en-US" } },
                audio_config = new
                {
                    input_stream = "audio/pcm;rate=16000"
                }
            }
        }, handshake.Token);

        var buffer = new byte[16 * 1024];
        using (var created = await ReceiveAsync(socket, buffer, handshake.Token))
        {
            if (created.RootElement.GetProperty("event_type").GetString() != "interaction.created")
                throw new ModelException("voice_setup", "Gemini did not start a voice session. Check the selected model and key.");
        }
        await WriteAsync(stdout, new
        {
            type = "ready",
            model,
            sampleRate = 24000
        }, ct);

        using var session = CancellationTokenSource.CreateLinkedTokenSource(ct);
        var send = SendInputAsync(socket, stdin, model == "gemini-live-duplex-1", session.Token);
        var receive = ReceiveOutputAsync(socket, buffer, key, stdout, session.Token);
        try
        {
            if (await Task.WhenAny(send, receive).WaitAsync(ct) == send)
            {
                await send;
                // Complete/cancel is a request. Wait for the server to acknowledge termination.
                await receive.WaitAsync(TimeSpan.FromSeconds(5), ct);
            }
            else
                await receive;
        }
        catch (TimeoutException)
        {
            throw new ModelException("voice_close", "The voice service did not confirm the end of the session.");
        }
        finally
        {
            session.Cancel();
            socket.Abort();
            try
            {
                await Task.WhenAll(send, receive).WaitAsync(TimeSpan.FromSeconds(1));
            }
            catch (Exception) { /* The originating error is handled above. */ }
        }
        await WriteAsync(stdout, new
        {
            type = "ended"
        }, ct);
    }

    private static async Task SendInputAsync(WebSocket socket, TextReader input, bool duplex, CancellationToken ct)
    {
        while (true)
        {
            ct.ThrowIfCancellationRequested();
            // Console.In may block synchronously. Keep receiving audio while waiting for the next local event.
            var next = Task.Run(async () => await input.ReadLineAsync(ct), ct);
            while (duplex && await Task.WhenAny(next, Task.Delay(100, ct)) != next)
            {
                ct.ThrowIfCancellationRequested();
                // Duplex sessions need continuous 16 kHz PCM. This also covers startup and explicit mute.
                await SendAsync(socket, new
                {
                    event_type = "input.audio.append",
                    data = Silence
                }, ct);
            }
            var line = await next.WaitAsync(ct);
            if (line is null)
            {
                await SendAsync(socket, new
                {
                    event_type = "interaction.complete"
                }, ct);
                return;
            }
            if (line.Length > 48_000)
                throw InputError();
            using var frame = ParseInput(line);
            var item = frame.RootElement;
            if (item.ValueKind != JsonValueKind.Object || !item.TryGetProperty("type", out var kind) ||
                kind.ValueKind != JsonValueKind.String)
                throw InputError();
            switch (kind.GetString())
            {
                case "audio":
                    if (!item.TryGetProperty("data", out var data) || data.ValueKind != JsonValueKind.String ||
                        !IsPcm(data.GetString(), 32_000))
                        throw InputError();
                    await SendAsync(socket, new
                    {
                        event_type = "input.audio.append",
                        data = data.GetString()
                    }, ct);
                    break;
                case "mute":
                    if (!duplex)
                        await SendAsync(socket, new
                        {
                            event_type = "input.audio.stop"
                        }, ct);
                    break;
                case "stop":
                case "cancel":
                    var end = kind.GetString() == "stop" ? "interaction.complete" : "interaction.cancel";
                    await SendAsync(socket, new
                    {
                        event_type = end
                    }, ct);
                    return;
                default:
                    throw InputError();
            }
        }
    }

    private static JsonDocument ParseInput(string line)
    {
        try
        {
            return JsonDocument.Parse(line, new JsonDocumentOptions { MaxDepth = 8 });
        }
        catch (JsonException) { throw InputError(); }
    }

    private static ModelException InputError() =>
        new("voice_input", "Provide 16 kHz mono PCM audio in base64, or send mute, stop or cancel.");

    private static bool IsPcm(string? data, int maxBytes)
    {
        if (string.IsNullOrEmpty(data) || data.Length > (maxBytes + 2) / 3 * 4)
            return false;
        return Convert.TryFromBase64String(data, new byte[data.Length / 4 * 3], out var length) &&
               length > 0 && length <= maxBytes && length % 2 == 0;
    }

    private sealed class Caption(string id, string source)
    {
        public string Id { get; } = id;
        public string Source { get; } = source;
        public string Text { get; set; } = "";
    }

    private static async Task ReceiveOutputAsync(
        WebSocket socket, byte[] buffer, string key, TextWriter output, CancellationToken ct)
    {
        var captions = new Dictionary<string, Caption>(StringComparer.Ordinal);
        var serial = 0;
        while (true)
        {
            using var message = await ReceiveAsync(socket, buffer, ct);
            var frame = message.RootElement;
            var kind = frame.GetProperty("event_type").GetString();
            switch (kind)
            {
                case "output.audio.append":
                    var data = frame.GetProperty("data").GetString();
                    if (!IsPcm(data, FrameLimit) || data!.Contains(key, StringComparison.Ordinal))
                        throw ModelException.InvalidReply();
                    await WriteAsync(output, new
                    {
                        type = "audio",
                        data
                    }, ct);
                    break;
                case "output.transcript.start":
                case "output.transcript.delta":
                case "output.transcript.stop":
                    var id = frame.GetProperty("transcript_id").GetString();
                    if (id is not { Length: > 0 and <= 256 })
                        throw ModelException.InvalidReply();
                    if (!captions.TryGetValue(id, out var caption))
                    {
                        if (captions.Count >= 16)
                            throw ModelException.InvalidReply();
                        var source = frame.TryGetProperty("source", out var who) && who.GetString() == "user" ? "user" : "model";
                        captions[id] = caption = new Caption("speech-" + ++serial, source);
                    }
                    if (kind == "output.transcript.start")
                        break;
                    var final = kind == "output.transcript.stop";
                    var text = caption.Text;
                    if (!final)
                    {
                        text += frame.GetProperty("text").GetString();
                        if (text.Length > 32768 || text.Contains(key, StringComparison.Ordinal))
                            throw ModelException.InvalidReply();
                        if (!frame.TryGetProperty("transcription_type", out var type) || type.GetString() != "interim")
                            caption.Text = text;
                    }
                    else
                        captions.Remove(id);
                    await WriteAsync(output, new
                    {
                        type = "transcript",
                        id = caption.Id,
                        source = caption.Source,
                        text,
                        final
                    }, ct);
                    break;
                case "output.interrupted":
                    await WriteAsync(output, new
                    {
                        type = "interrupted"
                    }, ct);
                    break;
                case "interaction.status_update":
                    var status = frame.GetProperty("status").GetString();
                    if (status == "idle")
                        await WriteAsync(output, new
                        {
                            type = "idle"
                        }, ct);
                    if (status is "failed" or "requires_action")
                        throw VoiceError();
                    break;
                case "interaction.completed":
                case "interaction.cancelled":
                    return;
                case "interaction.requires_reconnection":
                    throw new ModelException("voice_reconnect", "The voice connection expired. Start a new session.");
                case "error":
                    throw VoiceError();
            }
        }
    }

    private static ModelException VoiceError() =>
        new("voice_service", "The voice service stopped responding. Check access and start a new session.");

    private static async Task<JsonDocument> ReceiveAsync(WebSocket socket, byte[] buffer, CancellationToken ct)
    {
        using var data = new MemoryStream();
        WebSocketReceiveResult part;
        do
        {
            part = await socket.ReceiveAsync(new ArraySegment<byte>(buffer), ct);
            if (part.MessageType == WebSocketMessageType.Close)
                throw VoiceError();
            if (data.Length + part.Count > FrameLimit)
                throw ModelException.InvalidReply();
            data.Write(buffer, 0, part.Count);
        } while (!part.EndOfMessage);
        return JsonDocument.Parse(data.GetBuffer().AsMemory(0, (int)data.Length));
    }

    private static Task SendAsync(WebSocket socket, object frame, CancellationToken ct) =>
        socket.SendAsync(new ArraySegment<byte>(JsonSerializer.SerializeToUtf8Bytes(frame)), WebSocketMessageType.Text, true, ct);

    private static async Task WriteAsync(TextWriter output, object message, CancellationToken ct)
    {
        await output.WriteLineAsync(JsonSerializer.Serialize(message).AsMemory(), ct);
        await output.FlushAsync(ct);
    }
}
