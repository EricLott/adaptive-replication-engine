using System.Text.Json;
using System.Text.RegularExpressions;

namespace Are;

internal static partial class Verification
{
    // Only an unambiguous, named scalar printed by the completed run is comparable.
    // Do not search the Python source or use a notebook's pre-rendered outputs.
    [GeneratedRegex(@"^\s*(?:([a-zA-Z_][\w.-]{0,79})\s*[:=]\s*)?([-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)\s*%?\s*$",
        RegexOptions.CultureInvariant | RegexOptions.NonBacktracking)]
    private static partial Regex Scalar();
    public static (Dictionary<string, decimal> Values, HashSet<string> Ambiguous) Parse(string text)
    {
        Dictionary<string, decimal> values = new(StringComparer.Ordinal);
        HashSet<string> ambiguous = new(StringComparer.Ordinal);
        void Add(string key, string value)
        {
            if (key.Length > 80)
                return;
            if (values.Count >= 1000 && !values.ContainsKey(key))
                return;
            if (!Data.TryNumber(value, out var number) || !values.TryAdd(key, number))
                ambiguous.Add(key);
        }
        foreach (var raw in text.Split('\n', StringSplitOptions.RemoveEmptyEntries))
        {
            string line = raw.Trim();
            if (line.StartsWith('{') && line.EndsWith('}'))
            {
                try
                {
                    using var json = JsonDocument.Parse(line);
                    foreach (var prop in json.RootElement.EnumerateObject())
                        if (prop.Value.ValueKind == JsonValueKind.Number)
                            Add(prop.Name, prop.Value.GetRawText());
                        else
                            ambiguous.Add(prop.Name);
                }
                catch (JsonException) { /* A non-JSON log entry is not evidence. */ }
                continue;
            }
            var m = Scalar().Match(line);
            if (m.Success)
                Add(m.Groups[1].Success ? m.Groups[1].Value : "result", m.Groups[2].Value);
            else if (Regex.Match(line, @"^([A-Za-z_][\w.-]{0,79})\s*[:=]") is { Success: true } invalid)
                ambiguous.Add(invalid.Groups[1].Value);
        }
        foreach (var key in ambiguous)
            values.Remove(key);
        return (values, ambiguous);
    }
    public static Reading[] Check(Claim[] claims, Dictionary<string, decimal> values, HashSet<string> ambiguous)
    {
        return claims.Select(c =>
        {
            if (!values.TryGetValue(c.Key, out decimal observed))
                return new Reading(c.Key, null, null, null, ambiguous.Contains(c.Key) ? "Ambiguous or invalid output" : "No output for this key");
            try
            {
                decimal difference = Data.Difference(observed, c.Expected);
                bool match = c.Digits is int digits
                    ? decimal.Round(observed, digits, MidpointRounding.ToEven) == c.Expected
                    : Math.Abs(difference) <= (c.Tolerance ?? 0m);
                return new Reading(c.Key, observed, difference, match, null);
            }
            catch (OverflowException) { return new Reading(c.Key, observed, null, null, "Difference exceeds the exact decimal range"); }
        }).ToArray();
    }
    public static (Dictionary<string, decimal> Values, Reading[] Readings) Measure(Execution execution, Claim[] claims, Attempt? baseline)
    {
        if (execution.ExitCode != 0 || execution.Limited || execution.Error != null)
            return ([], []);
        var parsed = Parse(execution.Stdout);
        var readings = Check(claims, parsed.Values, parsed.Ambiguous);
        if (baseline == null)
            return (parsed.Values, readings);

        if (baseline.Variation != null || baseline.Status is not ("matched" or "different") ||
            !baseline.Claims.SequenceEqual(claims) || baseline.Readings.Length != readings.Length)
            throw new UserError("The baseline no longer matches the comparison plan.", "integrity");
        for (int i = 0; i < readings.Length; i++)
        {
            var current = readings[i] with { Matched = null, Difference = null };
            if (current.Observed is decimal now && baseline.Readings[i].Observed is decimal before)
            {
                try
                {
                    current = current with { Difference = Data.Difference(now, before), Note = null };
                }
                catch (OverflowException)
                {
                    current = current with { Note = "Difference exceeds the decimal range" };
                }
            }
            readings[i] = current;
        }
        return (parsed.Values, readings);
    }

    // Rebuild the comparison from saved output before using it as evidence.
    public static void CheckSaved(Attempt run, Attempt? baseline)
    {
        bool legacyTest = run.Variation != null && run.EngineVersion == "0.1.0";
        if (run.Variation != null && (baseline == null || baseline.Id != run.Parent ||
            baseline.Entry != run.Entry || baseline.Applied != run.Applied ||
            (!legacyTest && (run.ChangedFileSha256 == null || run.BaselineSha256 != baseline.BaselineFingerprint()))))
            throw new UserError("The baseline or changed file record is inconsistent. Run the comparison again.", "integrity");
        if (!legacyTest && run.InputHash != Attempt.Fingerprint(run.Snapshot, run.Entry, run.Claims, run.Applied, run.Variation, run.ChangedFileSha256))
            throw new UserError("The saved input recipe changed. Run the study again.", "integrity");

        var (values, readings) = Measure(run.Execution, run.Claims, baseline);
        var (status, _) = Describe(run.Execution, readings, run.Applied, run.Suggestion, run.Variation != null);
        if (status != run.Status || !readings.SequenceEqual(run.Readings) || values.Count != run.Values.Count ||
            values.Any(p => !run.Values.TryGetValue(p.Key, out var saved) || p.Value != saved))
            throw new UserError("The saved measurements disagree with the recorded output. Run the study again.", "integrity");
    }

    public static (string status, string summary) Describe(Execution exec, Reading[] results, Fix? applied, Fix? offer, bool test)
    {
        if (exec.ExitCode != 0 || exec.Limited || exec.Error != null)
            return ("blocked", offer?.Reason ?? (exec.Limited ? exec.Error : null) ??
                Data.Limit(exec.Stderr.Trim().Split('\n').LastOrDefault(l => l.Trim().Length > 0)?.Trim() ?? exec.Error ?? "Execution stopped.", 340));
        if (results.Length == 0)
            return ("unverified", "The run finished. Select a named output and enter the reported value to check it.");
        if (results.Any(r => r.Observed != null && r.Difference == null))
            return ("review", "An exact difference could not be calculated. Check the units and scale before comparing.");
        if (results.Any(r => r.Observed == null || (!test && r.Matched == null)))
            return ("review", "One or more metrics have missing, repeated or invalid values. Inspect the output.");
        if (test)
            return ("sensitivity", "This run changed one input. Compare its values with the original data.");
        var diffs = results.Count(r => r.Matched == false);
        return diffs > 0 ? ("different", $"{diffs} of {results.Length} values fall outside the agreed rule.") :
            ("matched", applied == null ? "The reported values match the rerun." : "The reported values match after a setup repair.");
    }
}
