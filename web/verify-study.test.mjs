import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, readdir, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { runStudy } from "./verify-study.mjs";
import { runStaticStudy } from "./replication/static.mjs";
import { checkScores, summaryHash } from "./replication/common.mjs";
import receipt from "./replication/receipt.json" with { type: "json" };

const digest = (text) => createHash("sha256").update(text).digest("hex");
const cli = process.env.ARE_CLI;

test("independent browser scoring matches held-out counts and the prior CLI receipt", async () => {
  const result = await runStaticStudy();
  assert.equal(result.attempts, 3013);
  assert.equal(result.makes, 986);
  assert.equal(result.correct, 2025);
  assert.equal(result.missed, 984);
  assert.equal(result.detected, 2);
  assert.equal(result.accuracy, 2025 / 3013);
  assert.equal(result.baseline, 2027 / 3013);
  assert.equal(result.playerAccuracy, 2024 / 3013);
  assert.ok(Math.abs(result.brier - 0.21982905600075517) < 1e-12);
  assert.equal(result.run, "");
  assert.equal(result.replay, "");
  assert.equal(result.hash, summaryHash);
  assert.equal(result.archivedRun, receipt.run);
  assert.equal(result.archivedReplay, receipt.replay);
  assert.ok(result.report.includes("Archived CLI evidence"));
  assert.ok(result.report.includes("67.2088%"));
  assert.ok(!result.report.includes("<script"));
  const script = await readFile(new URL("./replication/score.py", import.meta.url), "utf8");
  assert.equal(receipt.scriptHash, digest(script.replaceAll("\r\n", "\n")));
});

test("any mismatch, missing score, or invalid score stops verification", () => {
  for (const changed of [null, undefined, Infinity, NaN, "0.67", 0.78]) {
    assert.throws(() => checkScores({ accuracy: changed }, { accuracy: 0.67 }), /verification/);
  }
});

test("the evidence cannot be submitted as part of a run request", async () => {
  await assert.rejects(runStudy({ cli: "are" }), /absolute path/);
  await assert.rejects(runStudy({ cli: resolve("missing"), signal: AbortSignal.abort() }), { name: "AbortError" });
});

test("the CLI scores and replays a fresh isolated study", {
  skip: !cli && "Set ARE_CLI to an installed CLI to run physical verification.",
}, async (t) => {
  const root = await mkdtemp(join(tmpdir(), "are-score-test-"));
  const variable = process.platform === "win32" ? "TEMP" : "TMPDIR";
  const prior = process.env[variable];
  process.env[variable] = root;
  t.after(async () => {
    if (prior === undefined) delete process.env[variable];
    else process.env[variable] = prior;
    await rmdir(root);
  });
  const result = await runStudy({ cli, accuracy: 0.78, proposal: "do not execute" });
  assert.equal(result.accuracy, 2025 / 3013);
  assert.equal(result.baseline, 2027 / 3013);
  assert.equal(result.run.length, 16);
  assert.equal(result.replay.length, 16);
  assert.notEqual(result.run, result.replay);
  assert.notEqual(result.run, receipt.run);
  assert.equal(result.summaryHash, receipt.summaryHash);
  assert.equal(result.scriptHash, receipt.scriptHash);
  assert.equal(result.hash, receipt.hash);
  assert.equal(result.reportHash, digest(result.report));
  assert.ok(result.report.includes(result.replay));
  assert.ok(!result.report.includes(root));
  assert.deepEqual(await readdir(root), []);
});
