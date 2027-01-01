using System.Text.Json;
using Are.Models;

namespace Are;

internal sealed class Assistant(ModelProvider provider)
{
    // Do not send raw scripts, paper excerpts, paths, investigator names, tracebacks or file contents.
    public static string Context(Study study, Attempt? a)
    {
        var claims = a?.Claims ?? study.Claims;
        return JsonSerializer.Serialize(new
        {
            example = study.Example ?? "user-supplied study",
            status = a?.Status ?? "ready",
            setupFix = a?.Applied?.Kind,
            proposedFix = a?.Suggestion?.Kind,
            runtime = a?.Runtime,
            exitCode = a?.Execution.ExitCode,
            limited = a?.Execution.Limited,
            intervention = a?.Variation?.Mode,
            measurements = claims.Select((c, i) => new
            {
                metric = c.Key,
                units = c.Unit,
                expected = c.ExpectedText,
                rule = c.Rule,
                observed = a?.Readings.ElementAtOrDefault(i)?.Raw,
                difference = a?.Readings.ElementAtOrDefault(i)?.RawDelta,
                matches = a?.Readings.ElementAtOrDefault(i)?.Matched
            }),
            differenceRelativeTo = a?.Variation == null ? "reported value" : "baseline"
        }, Data.Json);
    }
    static string ExplainTest(Attempt a)
    {
        var lines = a.Claims.Zip(a.Readings, (c, x) =>
        {
            if (x.Observed is not decimal after || x.Difference is not decimal delta)
                return (c.Label ?? c.Key) + " needs review.";
            var before = after - delta;
            string Display(decimal number)
            {
                var unit = c.Unit == "%" ? "%" : "";
                var places = c.Digits;
                if (places.HasValue && decimal.Round(number, places.Value) == number)
                    return number.ToString("F" + places.Value, System.Globalization.CultureInfo.InvariantCulture) + unit;
                return Data.Format(number) + unit;
            }
            var name = c.Label ?? c.Key.Replace('_', ' ');
            if (after == before)
                return $"{name} stayed at {Display(after)}.";
            string direction = delta < 0 ? "fell" : "rose";
            return $"{name} {direction} from {Display(before)} to {Display(after)}.";
        });
        return a.Change + " " + string.Join(" ", lines) + " The original data and its result are unchanged.";
    }
    static Dictionary<string, string> Options(Study s, Attempt? a)
    {
        var options = new Dictionary<string, string> { { "review", "Review the source and the selected output." } };
        if (a == null)
            options["run"] = "Run the unmodified code.";
        else
        {
            if (a.Suggestion != null)
                options["repair"] = "Review the proposed setup fix on a copy.";
            if (a.Status is "different" or "matched")
                options["sensitivity"] = "Test how much one input changes the result.";
            options["report"] = "Save evidence for a reviewer.";
        }
        return options;
    }
    public async Task<DecisionReply> Decide(Study s, Attempt? a, bool online, CancellationToken token)
    {
        if (online)
            return await provider.DecideAsync(Context(s, a), Options(s, a), token);
        string action = a == null ? (s.Claims.Length > 0 ? "run" : "review") :
            a.Suggestion != null ? "repair" : a.Status switch
            {
                "matched" => "sensitivity",
                "sensitivity" => "report",
                _ => "review"
            };
        return new(action, null, null, "offline", "local rules", 0, 0);
    }
    public async Task<ChatReply> Ask(Study s, Attempt? a, Request r, CancellationToken token)
    {
        if (string.IsNullOrWhiteSpace(r.Question))
            throw new UserError("Enter a question.");
        if (r.Online)
            return await provider.ChatAsync(r.Question, Context(s, a), token, r.Conversation);
        var q = r.Question.ToLowerInvariant();
        string answer;
        if (q.Contains("share") || q.Contains("upload") || q.Contains("privacy"))
            answer = "Local checks stay on this device. Online chat sends your question, the numerical summary and up to three prior exchanges. Online decisions use the summary and action choices. Voice sends the summary and microphone audio.";
        else if (a == null)
            answer = s.Claims.Length > 0 ? "Check the reported values in Source. Run the unchanged code first." : "Open Source. Pick a printed value, enter the output key and set the comparison rule.";
        else if (q.Contains("repair") || q.Contains("fix") || q.Contains("path"))
            answer = (a.Suggestion ?? a.Applied) is Fix edit ? $"{edit.Reason} The proposed change uses {edit.After} instead of {edit.Before}. The original files stay unchanged." :
                "There is no unique setup repair for this run. Check the source files and the first error in Run log.";
        else if (q.Contains("next") || q.Contains("should i"))
            answer = Options(s, a)[(await Decide(s, a, false, token)).Choice];
        else if (a.Status == "sensitivity")
            answer = ExplainTest(a);
        else if (a.Status is "matched" or "different")
            answer = a.Summary + " " + string.Join(" ", a.Readings.Zip(a.Claims, (x, c) => $"{c.Label ?? c.Key} was {Data.Format(x.Observed!.Value)}. The reported value was {Data.Format(c.Expected)}. {c.Rule}.")) + " This check covers the calculation only.";
        else
            answer = a.Summary + (a.Suggestion == null ? " Check Run log for details." : " Review the proposed repair before trying it on a copy.");
        return new(answer, "offline", "local evidence", 0, 0);
    }
}
