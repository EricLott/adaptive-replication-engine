import archived from "./receipt.json" with { type: "json" };
import { summary, summaryHash, verifySummary, hashText, requireCheck, checkScores } from "./common.mjs";

const pin = "6219702d1b96d1ab3b5d146036e54222db1355e2fd928feb45bac259e65c15d3";
const percent = (v) => (100 * v).toFixed(4) + "%";

function report(v) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline'">
<title>Adaptive · Verification of published accuracy</title>
<style>body{max-width:740px;margin:5vw auto;padding:0 4vw;color:#123148;font:17px/1.55 system-ui}
h1{font:2.35rem/1.12 Georgia}strong, a{color:#075c54}td,th{padding:.6em .35em;border-bottom:1px solid #ccd9d6;text-align:left}
table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}code{overflow-wrap:anywhere;font-size:.87em}</style></head>
<body><strong>Adaptive Replication Engine · Browser verification</strong>
<h1>What did the validation measure?</h1>
<p>Mascret and colleagues report 78% accuracy and .22 classification error in the
<a href="https://doi.org/10.1371/journal.pone.0157215">results beside Table 1</a>.
This browser recalculated the scores from aggregate counts and probability sums. Model fitting and
the recorded Adaptive CLI replay occurred offline.</p>
<table><tr><th>Check</th><th>Recalculated</th></tr>
<tr><td>Correct classifications</td><td>${v.correct} of ${v.attempts} · ${percent(v.accuracy)}</td></tr>
<tr><td>Always predict a miss</td><td>${v.attempts - v.makes} of ${v.attempts} · ${percent(v.baseline)}</td></tr>
<tr><td>Makes identified</td><td>${v.detected} of ${v.makes}</td></tr>
<tr><td>Classification error</td><td>${v.classification_error.toFixed(6)}</td></tr>
<tr><td>Mean squared probability error</td><td>${v.brier.toFixed(6)}</td></tr>
<tr><td>One minus squared error</td><td>${percent(1 - v.brier)}</td></tr>
<tr><td>Accuracy with one person withheld</td><td>${percent(v.playerAccuracy)}</td></tr>
</table>
<p>The decision rule predicts success above 0.5. The
<a href="https://stat.ethz.ch/R-manual/R-devel/library/boot/html/cv.glm.html">default validation loss</a>
in the published script reproduces the reported number after rounding. It measures the squared distance
between a probability and the outcome. The specific historical execution is unknown. This check concerns
the predictive claim only. It cannot settle separate treatment effects.</p>
<h2>Archived CLI evidence</h2>
<p>Original <code>${archived.run}</code> · Replay <code>${archived.replay}</code></p>
<p>Recipe SHA-256<br><code>${archived.hash}</code></p>
<p>Summary SHA-256<br><code>${summaryHash}</code></p>
<p>Receipt SHA-256<br><code>${pin}</code></p>
<p>Data adapted from <a href="https://doi.org/10.1371/journal.pone.0157215.s002">Mascret et al., 2016, S2</a>
under <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>.
<a href="https://github.com/EricLott/adaptive-replication-engine/tree/main/web/replication">Recompute from source</a>.</p>
</body></html>`;
}

// This path performs local arithmetic and checks a prior receipt. It does not
// start a server, call an AI or pretend to create two new CLI attempts.
export async function runStaticStudy() {
  requireCheck((await hashText(JSON.stringify(archived))) === pin);
  requireCheck(archived.summaryHash === summaryHash && archived.sourceHash === JSON.parse(summary).sourceHash);
  const values = await verifySummary();
  checkScores(archived, values);
  return {
    ...values, run: "", replay: "", hash: summaryHash, summaryHash,
    archivedRun: archived.run, archivedReplay: archived.replay, receiptHash: pin,
    report: report(values), method: "Browser · aggregate recheck",
  };
}
