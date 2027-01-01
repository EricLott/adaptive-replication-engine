using System.Text.Json;

namespace Are;

internal static class Presentation
{
    public static string Human(object? result) => result switch
    {
        string str => str,
        Study s => $"{s.Title}  {s.Id}\n{s.Files.Length} files. Entry: {s.Entry}\nNext: are run {s.Id}",
        StudySummary[] rows => rows.Length == 0 ? "No studies yet. Run are demo scores." : string.Join('\n', rows.Select(s => $"{s.Id}  {s.Status ?? "ready",-12}  {s.Title}")),
        AttemptRow[] rows => rows.Length == 0 ? "No attempts yet." : string.Join('\n', rows.Select(a => $"{a.Id}  {a.Status,-12}  {a.Kind,-12} {a.Title}  ({a.StudyId})")),
        Attempt run => Describe(run),
        Models.ChatReply chat => chat.Text,
        _ => JsonSerializer.Serialize(result, Data.Pretty)
    };
    static string Describe(Attempt a)
    {
        string stage = a.Status == a.Kind ? "" : "   " + a.Kind;
        var lines = new List<string>{$"{a.Status.ToUpperInvariant()}{stage}   {a.Execution.Milliseconds} ms",a.Summary,
            $"Study  {a.StudyId}    Run  {a.Id}"};
        if (a.Applied != null)
            lines.Add($"Repair: {a.Applied.Before} -> {a.Applied.After}");
        if (a.Change != null)
            lines.Add(a.Change);
        if (a.Readings.Length > 0)
        {
            lines.Add($"{"Output",-22} {"Reported",14} {"Observed",14}  {(a.Variation == null ? "Check" : "Baseline delta")}");
            foreach (var (c, x) in a.Claims.Zip(a.Readings))
            {
                string unit = c.Unit == "%" ? "%" : "";
                string expected = c.ExpectedText + unit;
                string value = x.Raw == null ? "missing" : x.Raw + unit;
                string? delta = x.RawDelta == null ? null : x.RawDelta + (unit == "%" ? " percentage points" : "");
                string decision = x.Note ?? (a.Variation != null ? delta : x.Matched == true ? "match" : "different") ?? "n/a";
                lines.Add($"{c.Key,-22} {expected,14} {value,14}  {decision}");
            }
        }
        if (a.Suggestion is Fix edit)
            lines.Add($"Proposed {edit.Kind}: {edit.Before} -> {edit.After}\nTry: are repair {a.StudyId} --run {a.Id}");
        else
            lines.Add($"Report: are report {a.StudyId} --run {a.Id}");
        return string.Join('\n', lines);
    }
}
