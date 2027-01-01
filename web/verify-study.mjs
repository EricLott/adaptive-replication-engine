import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { startEngine } from "./engine.mjs";
import { summary, summaryHash, verifySummary, checkScores, requireCheck } from "./replication/common.mjs";

const digest = (s) => createHash("sha256").update(s).digest("hex");
const isHash = (s) => typeof s === "string" && /^[a-f0-9]{64}$/.test(s);
const validId = (s) => typeof s === "string" && /^[a-f0-9]{16}$/.test(s);
const source = "Mascret et al., PLOS ONE (2016), doi:10.1371/journal.pone.0157215. Results around Table 1. " +
  "The article reports .22 classification error and 78% accuracy. The check uses the S3 decision rule p > .5. " +
  "Independent model fitting was completed offline on S2. This run scores aggregated held-out predictions.";
const claims = [
  { key: "accuracy", expected: 0.78, label: "Reported fraction correct", locator: "Results beside Table 1" },
  { key: "classification_error", expected: 0.22, label: "Reported fraction incorrect", locator: "Results beside Table 1" },
  { key: "brier", expected: 0.22, label: "Diagnostic only. Does squared error reproduce the reported number?", locator: "Default cost of cv.glm in S3" },
].map((c) => ({ ...c, digits: 2 }));

function validateAttempt(a, study, reference) {
  requireCheck(validId(a?.id) && a.studyId === study.id && a.entry === "score.py" &&
    a.execution?.exitCode === 0 && a.execution.limited === false && !a.execution.error &&
    isHash(a.inputHash) && a.snapshot === study.snapshot && Array.isArray(a.readings) &&
    a.readings.length === claims.length);
  checkScores(a.values, reference);
  requireCheck(claims.every(({ key, expected }, i) => {
    const r = a.readings[i];
    return r?.key === key && r.observed === a.values[key] &&
      r.matched === (Number(reference[key].toFixed(2)) === expected);
  }));
  requireCheck(a.status === (a.readings.every((r) => r.matched) ? "matched" : "different"));
}

// No supplied script, file, model response, or threshold can change this recipe.
export async function runStudy({ cli, signal }) {
  if (typeof cli !== "string" || !isAbsolute(cli)) throw new Error("Configure the absolute path to the Adaptive CLI.");
  const deadline = AbortSignal.timeout(80_000);
  const active = signal ? AbortSignal.any([signal, deadline]) : deadline;
  active.throwIfAborted();
  const reference = await verifySummary();
  const script = (await readFile(new URL("./replication/score.py", import.meta.url), "utf8")).replaceAll("\r\n", "\n");
  const home = await mkdtemp(join(resolve(tmpdir()), "are-validation-"));
  let engine;
  try {
    active.throwIfAborted();
    const folder = join(home, "inputs"), paper = join(home, "article.txt");
    await mkdir(folder);
    await writeFile(paper, source);
    await writeFile(join(folder, "score.py"), script);
    await writeFile(join(folder, "summary.json"), summary);
    active.throwIfAborted();
    engine = startEngine(cli, home, active);
    const { request } = engine;
    const study = await request("import", {
      paper, folder, entry: "score.py", title: "Published validation claims · Aggregate score check", claims,
    });
    requireCheck(validId(study.id) && isHash(study.snapshot));
    const first = await request("run", { study: study.id });
    validateAttempt(first, study, reference);
    const again = await request("replay", { study: study.id, run: first.id });
    validateAttempt(again, study, reference);
    requireCheck(first.id !== again.id && first.inputHash === again.inputHash &&
      first.execution.stdout === again.execution.stdout);
    const out = join(home, "evidence.html");
    const info = await request("report", { study: study.id, run: again.id, out });
    const bytes = await readFile(out, { signal: active });
    requireCheck(bytes.length === info.bytes && digest(bytes) === info.sha256);
    const report = bytes.toString("utf8");
    requireCheck(report.includes(again.id) && !report.includes(home));
    return {
      ...again.values, run: first.id, replay: again.id, hash: first.inputHash,
      snapshot: study.snapshot, summaryHash, scriptHash: digest(script), sourceHash: JSON.parse(summary).sourceHash,
      reportHash: info.sha256, report, method: "Adaptive CLI · aggregate replay",
    };
  } finally {
    try {
      await engine?.close();
    } finally {
      await rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  }
}
