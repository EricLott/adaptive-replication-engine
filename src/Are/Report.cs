using System.Text.Json;
using System.Net;
using System.Text;
using System.Globalization;

namespace Are;

internal static class Report
{
    const string Caveat = "A match describes this calculation only. It does not establish the validity of the study.";
    public static object Export(Study s, Attempt[] trace, string? dest)
    {
        if (dest == null)
            return Render(s, trace, false);
        var path = Path.GetFullPath(dest);
        if (path.StartsWith(@"\\") || path.Contains(':', StringComparison.Ordinal) && !OperatingSystem.IsWindows())
            throw new UserError("Choose a local report destination.");
        var content = Path.GetExtension(path).ToLowerInvariant() switch
        {
            ".md" => Render(s, trace, false),
            ".html" => Render(s, trace, true),
            ".json" => JsonSerializer.Serialize(new { version = Data.Version, study = s, attempts = trace, note = Caveat }, Data.Pretty),
            _ => throw new UserError("Choose .html, .json or .md for the report.")
        };
        if (File.Exists(path))
            throw new UserError("That file exists. Choose another report name.");
        using var stream = new FileStream(path, FileMode.CreateNew);
        var bytes = Encoding.UTF8.GetBytes(content);
        stream.Write(bytes);
        return new
        {
            file = path,
            bytes = bytes.Length,
            sha256 = Data.Sha(bytes)
        };
    }
    static string Render(Study s, Attempt[] trace, bool html)
    {
        var doc = new StringBuilder();
        string Escape(string? t) => html ? WebUtility.HtmlEncode(t ?? "") : (t ?? "").Replace("&", "&amp;").Replace("<", "&lt;").Replace(">", "&gt;").Replace("]", "&#93;").Replace("|", "&#124;").Replace("\n", " ").Replace("\r", " ");
        void Line(string tag, string t, string prefix = "") => doc.AppendLine(html ? "<" + tag + ">" + Escape(t) + "</" + tag + ">" : prefix + Escape(t) + "\n");
        if (html)
        {
            doc.AppendLine("<!doctype html><html lang=en><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none';style-src 'unsafe-inline'\"><title>" + Escape(s.Title) + "</title>");
            doc.AppendLine(ReportLayout.Header);
        }
        Line("strong", "Adaptive Replication Engine   /   Evidence report");
        Line("h1", s.Title, "# ");
        var selected = trace[^1];
        var baseline = selected.Variation != null && trace.Length > 1 ? trace[^2] : selected;
        string headline = baseline.Status switch
        {
            "matched" when baseline.Applied != null => "Match after repair",
            "matched" => "Reported values match",
            "different" => "One or more values differ",
            "blocked" => "The program stopped before comparison",
            "review" => "The output needs review",
            _ => "No comparison yet"
        };
        if (selected.Variation != null && selected.Status != "sensitivity")
            headline = "Sensitivity test incomplete";
        Line("h2", headline, "## ");
        Line("p", s.Citation == null ? s.Kind : s.Kind + " · " + s.Citation);
        if (baseline.PlanRevision > 0)
            Line("p", $"This run uses comparison revision {baseline.PlanRevision}. Check the values and rules against the source.");
        if (baseline.Readings.Length > 0 && html)
        {
            doc.AppendLine("<table aria-label='Baseline comparison'><thead><tr><th scope=col>Measure</th><th scope=col>Reported</th><th scope=col>Rerun</th><th scope=col>Check</th></tr></thead><tbody>");
            foreach (var (c, x) in baseline.Claims.Zip(baseline.Readings))
            {
                string unit = c.Unit == "%" ? "%" : "";
                string name = (c.Label ?? c.Key) + (c.Unit is not (null or "%") ? " (" + c.Unit + ")" : "");
                string observed = x.Observed == null ? "Missing" : (x.Matched == true && c.Digits != null ? c.ExpectedText : x.Raw) + unit;
                string result = x.Matched switch
                {
                    true => "Match",
                    false => "Different",
                    _ => "Review"
                };
                doc.Append("<tr><td>").Append(Escape(name)).Append("<br><small>").Append(Escape(c.Locator))
                    .Append("</small></td><td>").Append(Escape(c.ExpectedText + unit)).Append("</td><td>")
                    .Append(Escape(observed)).Append("</td><td>").Append(result).AppendLine("</td></tr>");
            }
            doc.AppendLine("</tbody></table>");
            if (baseline.Claims.Any(c => c.Digits != null))
                Line("p", "Matching values use the selected decimal places. See the run history for raw output and comparison rules.");
        }
        else if (baseline.Readings.Length > 0)
        {
            foreach (var (c, x) in baseline.Claims.Zip(baseline.Readings))
            {
                string suffix = string.IsNullOrWhiteSpace(c.Unit) ? "" : c.Unit == "%" ? "%" : " " + c.Unit;
                string seen = x.Observed is decimal actual ? Data.Format(actual) + suffix : "missing";
                Line("p", $"{c.Label ?? c.Key} · {c.Locator} reports {Data.Format(c.Expected)}{suffix}. The rerun returned {seen}.");
            }
        }
        if (baseline.Applied is Fix fix)
            Line("p", $"The original run stopped. A copy used {fix.After} in place of {fix.Before}.");
        if (selected.Variation != null)
        {
            Line("h3", "Sensitivity test", "### ");
            Line("p", selected.Change ?? "Tested a change on a copy.");
            if (selected.Status == "sensitivity")
            {
                if (html && selected.Claims.Length > 0)
                    ReportLayout.Chart(doc, selected.Claims[0], baseline.Readings[0], selected.Readings[0]);
                foreach (var (c, x) in selected.Claims.Zip(selected.Readings))
                {
                    var first = baseline.Readings.First(b => b.Key == x.Key);
                    string unit = c.Unit == null ? "" : c.Unit == "%" ? "%" : " " + c.Unit;
                    string direction = x.Difference switch
                    {
                        > 0 => "increase",
                        < 0 => "decrease",
                        _ => "no change"
                    };
                    Line("p", $"{c.Label ?? c.Key} · {first.Raw}{unit} to {x.Raw}{unit} ({direction}).");
                }
            }
            else
                Line("p", selected.Summary);
        }
        if (html)
            doc.AppendLine("<div class=notice>");
        Line("p", Caveat);
        if (s.Example == "debt")
        {
            Line("p", "The 2010 paper reported −0.1%. This check starts with the authors’ 2013 correction workbook after a separate cell cleanup. The example uses a reviewed extract and a Python calculation.");
            Line("p", "In the source workbook, L51 averages L30:L44 on Summary_with_coding_error and L30:L49 on Summary_Corrected. Only Belgium (L47) adds a numeric mean. Both ranges use equal country weights.");
            Line("p", "This comparison cannot establish what caused economic growth or how the study affected policy.");
        }
        if (s.Example == "django")
            Line("p", "This example uses the authors’ existing review labels. It does not verify how they assigned those labels or rerun their detection study.");
        if (s.Example == "scores")
            Line("p", "This tutorial uses synthetic scores and a fictional table.");
        if (html)
            doc.AppendLine("</div><section class=record>");
        Line("h2", "Evidence and run history", "## ");
        if (s.SourceUrl != null)
            Line("p", s.SourceUrl);
        if (s.Repository != null)
            Line("p", s.Repository);
        Line("code", "Study " + s.Id + "   /   SHA-256 " + s.Snapshot);
        string paperLabel = s.Example switch
        {
            "django" => "Bundled paper summary",
            "debt" => "Bundled workbook notes",
            "scores" => "Fictional table",
            _ => "Imported paper"
        };
        Line("code", paperLabel + " SHA-256 " + s.PaperHash);
        foreach (var a in trace)
        {
            var stage = a.Kind switch
            {
                "original" => "Original run",
                "repair" => "Repaired copy",
                "sensitivity" => "Sensitivity test",
                "replay" => "Replay",
                _ => a.Kind
            };
            Line("h3", $"{stage} · {a.Status}", "### ");
            Line("p", a.Summary);
            if (a.PlanRevision > 0)
                Line("p", $"Reviewer comparison, revision {a.PlanRevision}. Check the stated rules against the original publication.");
            Line("code", $"{a.Id}   {a.Created:yyyy-MM-dd HH:mm:ss 'UTC'}   {a.Entry}   {a.Runtime}   engine {a.EngineVersion}");
            Line("code", $"{a.Execution.Milliseconds} ms   exit {a.Execution.ExitCode}   limit {a.Timeout}s   input SHA-256 {a.InputHash}");
            if (a.ReplayOf != null)
                Line("p", "Replay of " + a.ReplayOf);
            if (a.Suggestion != null)
                Line("p", $"Suggested {a.Suggestion.Kind} change from {a.Suggestion.Before} to {a.Suggestion.After}.");
            if (a.Applied != null)
                Line("p", $"Applied {a.Applied.Kind} change from {a.Applied.Before} to {a.Applied.After}." + (a.RuleId != null ? " Rule " + a.RuleId : ""));
            if (a.Change != null)
                Line("p", $"{a.Variation!.File}. {a.Change} Change compares with the preceding baseline. It does not change the original check.");
            if (a.ChangedFileSha256 != null)
                Line("code", $"Changed copy of {a.Variation!.File}   SHA-256 {a.ChangedFileSha256}");
            if (a.BaselineSha256 != null)
                Line("code", $"Baseline record {a.Parent}   SHA-256 {a.BaselineSha256}");
            if (a.Readings.Length > 0)
            {
                var fields = new[] { "Metric", "Source", "Reported", "Observed", a.Variation != null ? "Change" : "Difference", a.Variation != null ? "Test" : "Check" };
                void Cells(string[] row, string tag)
                {
                    doc.AppendLine(html ? "<tr>" + string.Concat(row.Select(t => "<" + tag + ">" + Escape(t) + "</" + tag + ">")) + "</tr>" : "| " + string.Join(" | ", row.Select(Escape)) + " |");
                }
                if (html)
                    doc.AppendLine("<div class=scroll><table>");
                Cells(fields, "th");
                if (!html)
                    doc.AppendLine("|---|---|---|---|---|---|");
                foreach (var (c, r) in a.Claims.Zip(a.Readings))
                {
                    string unit = c.Unit == null ? "" : c.Unit == "%" ? "%" : " " + c.Unit;
                    Cells([c.Label??c.Key,c.Locator,Data.Format(c.Expected)+unit,r.Raw==null?"Missing":r.Raw+unit,
                        r.Difference?.ToString("G29")??"n/a",r.Note??(a.Variation!=null?"Changed input":r.Matched==true?"Match":"Different")], "td");
                }
                doc.AppendLine(html ? "</table></div>" : "");
                foreach (var c in a.Claims)
                    Line("code", c.Key + "   " + c.Rule);
            }
            if (a.Execution.Error != null)
                Line("p", a.Execution.Error);
            if (a.Execution.Stderr.Length > 0)
                Line("pre", Data.Limit(a.Execution.Stderr, 5000));
            if (a.Execution.Stdout.Length > 0)
                Line("pre", Data.Limit(a.Execution.Stdout, 5000));
        }
        Line("h2", "Source files", "## ");
        foreach (var f in s.Files)
            Line("code", $"{f.Sha256}  {f.Path}  ({f.Bytes} bytes)");
        Line("p", $"{s.Excluded} items excluded on import. Text logs in the reading copy are limited to 5,000 characters per stream.");
        Line("p", "Replay this run in the original library.");
        Line("code", $"are replay {s.Id} --run {trace.Last().Id}");
        if (html)
            doc.AppendLine("</section></body></html>");
        return doc.ToString();
    }
}
