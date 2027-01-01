using System.Globalization;
using System.Net;
using System.Text;

namespace Are;

// The report opens offline and prints without scripts, remote assets or installed fonts.
internal static class ReportLayout
{
    public const string Header = """
    <style>
      *{box-sizing:border-box}
      body{margin:0 auto;max-width:1000px;padding:clamp(22px,5vw,55px);font:16px/1.55 "Segoe UI",Arial,sans-serif;color:#15213a;background:#fff;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
      body>strong:first-of-type{display:block;font-size:14px;color:#2447c3;letter-spacing:.02em;border-bottom:2px solid #2447c3;padding-bottom:12px;margin-bottom:28px}
      h1,h2,h3{font-weight:650;line-height:1.19;letter-spacing:-.02em;break-after:avoid}
      h1{font-size:clamp(29px,4.6vw,44px);margin:0 0 16px}
      h2{font-size:25px;margin:38px 0 10px}
      h3{font-size:20px;margin:26px 0 11px}
      h1+h2{margin:0 0 12px;color:#2447c3}
      h1+h2+p{color:#47546d;max-width:78ch}
      p{margin:10px 0}
      tr,figure,pre,code{break-inside:avoid}
      table{border-collapse:collapse;width:100%;font-size:15px;margin:20px 0}
      th,td{padding:11px 10px;text-align:left;border-bottom:1px solid #d5dcef;vertical-align:top}
      th{background:#eef3fe;color:#192e63;font-size:14px}
      th:first-child,td:first-child{padding-left:8px}
      .scroll{overflow-x:auto}
      .scroll table{min-width:620px}
      .notice{color:#43516a;border-left:3px solid #b7c8ed;padding-left:16px;font-size:15px;margin:25px 0 12px}
      .record{border-top:1px solid #b1c0df;padding-top:24px;margin-top:36px}
      pre,code{display:block;white-space:pre-wrap;font:13px/1.7 Consolas,monospace;overflow-wrap:anywhere;color:#40506e}
      pre{background:#f3f6fc;padding:14px}
      figure{margin:20px 0 27px;max-width:720px}
      figcaption{font-size:15px;font-weight:600;margin-bottom:9px}
      .line{display:grid;grid-template-columns:102px minmax(64px,1fr) minmax(80px,auto);gap:14px;align-items:center;margin:8px 0;font-size:15px}
      .track{position:relative;height:22px}
      .tick,.bar{position:absolute;top:0;bottom:0}
      .tick{border-left:1px solid #8695b3}
      .bar{background:#2447c3}
      .changed .bar{background:#b2c7ff}
      .line b{text-align:right;font-weight:600}
      .long .line{grid-template-columns:minmax(95px,auto) minmax(0,1fr);gap:2px}
      .long .track{grid-column:1/-1;grid-row:2}
      a{color:#2447c3}
      @media(max-width:560px){
        table{font-size:14px}th,td{padding:8px 5px}
        .line{grid-template-columns:100px minmax(0,1fr);gap:4px}
        .track{grid-column:1/-1;grid-row:2}
      }
      @media print{
        body{padding:0;font-size:10pt;color:#000;print-color-adjust:exact}
        h1{font-size:24pt}h2{font-size:16pt}h3{font-size:13pt}
        .scroll{overflow:visible}.scroll table,table{min-width:0;font-size:9pt}
        th,td{padding:5px;font-size:9pt}
        pre,code{font-size:8pt}pre{break-inside:auto}
        .record{break-before:page;margin-top:0}
      }
    </style>
    <body>
    """;

    // The numbers beneath the bars come directly from the decimal readings. Floating
    // point is used only for layout, with a common zero axis even for negative values.
    public static void Chart(StringBuilder html, Claim claim, Reading before, Reading after)
    {
        if (before.Observed is not decimal a || after.Observed is not decimal b)
            return;
        double min = Math.Min(0, Math.Min((double)a, (double)b));
        double max = Math.Max(0, Math.Max((double)a, (double)b));
        double Position(decimal value) => max == min ? 0 : 100 * ((double)value - min) / (max - min);
        double zero = Position(0);
        static string Pct(double v) => v.ToString("0.#####", CultureInfo.InvariantCulture) + "%";
        string Text(decimal n) => (claim.Digits is int places && decimal.Round(n, places) == n
            ? n.ToString("F" + places, CultureInfo.InvariantCulture) : Data.Format(n)) + (claim.Unit == "%" ? "%" : "");
        var title = (claim.Label ?? claim.Key) + (claim.Unit is not (null or "%") ? " (" + claim.Unit + ")" : "");
        html.Append(Text(a).Length > 12 || Text(b).Length > 12 ? "<figure class=long>" : "<figure>");
        html.Append("<figcaption>").Append(WebUtility.HtmlEncode(title)).AppendLine("</figcaption>");
        void Bar(string label, decimal n, bool changed)
        {
            double position = Position(n);
            html.Append(changed ? "<div class='line changed'>" : "<div class=line>")
                .Append("<span>").Append(label).Append("</span><div class=track aria-hidden=true>")
                .Append("<span class=tick style='left:").Append(Pct(zero)).Append("'></span>")
                .Append("<span class=bar style='left:").Append(Pct(Math.Min(zero, position)))
                .Append(";width:").Append(Pct(Math.Abs(zero - position))).Append("'></span></div><b>")
                .Append(Text(n)).AppendLine("</b></div>");
        }
        Bar("Baseline", a, false);
        Bar("Changed", b, true);
        html.AppendLine("</figure>");
    }
}
