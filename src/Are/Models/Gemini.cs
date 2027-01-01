using System.Net;
using System.Net.Http.Json;
using System.Net.WebSockets;
using System.Text.Json;

namespace Are.Models;

internal static class Gemini
{
    private const string Origin = "https://generativelanguage.googleapis.com/v1beta/";
    private static readonly Uri LiveUri = new("wss://generativelanguage.googleapis.com/v1beta/interactions/live");

    // Never follow a redirect with an API key header. No cookies, credentials or custom endpoints.
    private static SocketsHttpHandler NewHandler() => new()
    {
        AllowAutoRedirect = false,
        UseCookies = false,
        ConnectTimeout = TimeSpan.FromSeconds(15),
        PooledConnectionLifetime = TimeSpan.FromMinutes(5)
    };

    internal static readonly HttpClient Client = new(NewHandler())
    {
        MaxResponseContentBufferSize = 1024 * 1024,
        Timeout = Timeout.InfiniteTimeSpan
    };
    private static readonly HttpMessageInvoker VoiceTransport = new(NewHandler());

    internal static async Task<WebSocket> OpenVoiceAsync(string key, CancellationToken ct)
    {
        var socket = new ClientWebSocket();
        try
        {
            socket.Options.SetRequestHeader("x-goog-api-key", key);
            await socket.ConnectAsync(LiveUri, VoiceTransport, ct);
            return socket;
        }
        catch
        {
            socket.Dispose();
            throw;
        }
    }

    private static async Task<JsonDocument> PostAsync(
        HttpClient http, string endpoint, string key, object body, CancellationToken ct)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, Origin + endpoint);
        request.Headers.Add("x-goog-api-key", key);
        if (endpoint == "interactions")
            request.Headers.Add("Api-Revision", "2026-05-20");
        // The web defaults retain dictionary keys verbatim, including case-sensitive choice IDs.
        request.Content = JsonContent.Create(body, options: JsonSerializerOptions.Web);
        using var response = await http.SendAsync(request, HttpCompletionOption.ResponseContentRead, ct);
        if (!response.IsSuccessStatusCode)
        {
            throw response.StatusCode switch
            {
                HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden =>
                    new ModelException("model_auth", "Check the Gemini key and model access for this project."),
                HttpStatusCode.TooManyRequests =>
                    new ModelException("model_quota", "Gemini has reached a rate or quota limit. Review your usage before retrying."),
                HttpStatusCode.NotFound or HttpStatusCode.BadRequest =>
                    new ModelException("model_request", "Gemini rejected the request. Check the selected model, key and input."),
                _ => new ModelException("model_http", "Gemini could not complete the request. Try again later.")
            };
        }
        return JsonDocument.Parse(await response.Content.ReadAsByteArrayAsync(ct));
    }

    internal static async Task<ChatReply> ChatAsync(
        HttpClient http, string key, string model, string instructions, string input, CancellationToken ct)
    {
        using var document = await PostAsync(http, "interactions", key,
            new
            {
                model,
                input,
                system_instruction = instructions,
                store = false,
                stream = false
            }, ct);
        var message = document.RootElement;
        if (message.GetProperty("status").GetString() != "completed")
            throw ModelException.InvalidReply();
        var step = message.GetProperty("steps").EnumerateArray()
            .Last(x => x.GetProperty("type").GetString() == "model_output");
        var text = string.Concat(step.GetProperty("content").EnumerateArray()
            .Where(x => x.GetProperty("type").GetString() == "text")
            .Select(x => x.GetProperty("text").GetString())).Trim();
        if (text.Length is 0 or > 65536 || text.Contains(key, StringComparison.Ordinal))
            throw ModelException.InvalidReply();
        return new ChatReply(text, "gemini", model, Tokens(message, "total_input_tokens"), Tokens(message, "total_output_tokens"));
    }

    internal static async Task<DecisionReply> DecideAsync(
        HttpClient http, string key, string model, string instructions, string input,
        IReadOnlyDictionary<string, string> criteria, CancellationToken ct)
    {
        using var document = await PostAsync(http, "decisions", key, new
        {
            model,
            input,
            questions = new
            {
                route = new
                {
                    type = "choice",
                    instructions,
                    criteria
                }
            }
        }, ct);
        var response = document.RootElement;
        var answer = response.GetProperty("answers").GetProperty("route");
        var choice = answer.GetProperty("choice").GetString();
        if (answer.GetProperty("type").GetString() != "choice" || choice is null || !criteria.ContainsKey(choice))
            throw ModelException.InvalidReply();

        var probabilities = new Dictionary<string, double>(StringComparer.Ordinal);
        foreach (var p in answer.GetProperty("probabilities").EnumerateObject())
            if (!criteria.ContainsKey(p.Name) || !probabilities.TryAdd(p.Name, Probability(p.Value)))
                throw ModelException.InvalidReply();
        if (probabilities.Count != criteria.Count || Math.Abs(probabilities.Values.Sum() - 1) > 0.02 ||
            probabilities.Values.Max() > probabilities[choice] + 0.000001)
            throw ModelException.InvalidReply();
        return new DecisionReply(choice, Probability(answer.GetProperty("confidence")), probabilities,
            "gemini", model, Tokens(response, "total_input_tokens"), Tokens(response, "total_output_tokens"));
    }

    private static double Probability(JsonElement value)
    {
        var probability = value.GetDouble();
        return probability is >= 0 and <= 1 ? probability : throw ModelException.InvalidReply();
    }

    internal static int? Tokens(JsonElement message, string property) =>
        message.TryGetProperty("usage", out var usage) && usage.ValueKind == JsonValueKind.Object &&
        usage.TryGetProperty(property, out var element) && element.ValueKind == JsonValueKind.Number &&
        element.TryGetInt32(out var count) && count >= 0 ? count : null;
}
