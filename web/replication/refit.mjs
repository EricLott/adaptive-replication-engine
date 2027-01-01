// Independent reconstruction of the unpenalized logistic model in Table 1.
// Use only the pinned numeric S2 file. No author code is imported or run.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

const source = "https://pmc-oa-opendata.s3.amazonaws.com/PMC4911116.1/pone.0157215.s002.csv";
const sourceHash = "2a8b77b34e042de02f31245d5b7432eb018df9c90982ecdea657c5fb0d5a2fe2";
const summary = new URL("./summary.json", import.meta.url);
const [, , file, mode] = process.argv;
if (!file || (mode && mode !== "--write"))
  throw new Error("Provide the path to the original S2 CSV or --fetch. Use --write to regenerate the aggregate file.");

async function download() {
  const response = await fetch(source, { signal: AbortSignal.timeout(30_000), redirect: "error" });
  if (!response.ok) throw new Error("S2 download failed. HTTP " + response.status);
  return Buffer.from(await response.arrayBuffer());
}

const bytes = file === "--fetch" ? await download() : await readFile(file);
assert.equal(createHash("sha256").update(bytes).digest("hex"), sourceHash, "S2 checksum differs");
const [header, ...lines] = bytes.toString("utf8").trim().split(/\r?\n/);
assert.equal(header, "idx,subject,order,day,block,trial,Cortisol,STAI,scores,Sum_X,Sum_Y,PSHand,PSSacrum,JerkPHand,JerkPSacrum,timingHand_Forearm,timingForearm_Arm,timingArm_C7");
const y = [], player = [], X = [];
for (const line of lines) {
  const fields = line.split(",");
  assert.equal(fields.length, 18);
  if (fields.some((s) => ["NA", "NaN", ""].includes(s))) continue;
  const x = fields.map(Number);
  assert(x.every(Number.isFinite) && [0, 1].includes(x[8]));
  player.push(x[1]);
  y.push(x[8]);
  // The two treatment sequences assign stress when order and day coincide.
  X.push(Float64Array.from([1, +(x[2] === x[3]), x[4] - 1, x[6], x[7], ...x.slice(9)]));
}
const n = y.length, d = X[0].length;
assert.equal(d, 14);
const prevalence = y.reduce((a, b) => a + b, 0) / n;

// Change coordinates for numerical stability. This invertible transformation
// leaves unpenalized logistic fits with an intercept invariant in every fold.
for (let j = 1; j < d; j++) {
  const mean = X.reduce((a, x) => a + x[j], 0) / n;
  const scale = Math.sqrt(X.reduce((a, x) => a + (x[j] - mean) ** 2, 0) / n);
  for (const x of X) x[j] = (x[j] - mean) / scale;
}

function predict(x, b) {
  let s = 0;
  for (let j = 0; j < d; j++) s += x[j] * b[j];
  return 1 / (1 + Math.exp(-s));
}

function solve(H, g) {
  // Cholesky factorization, followed by forward and backward substitution.
  for (let j = 0; j < d; j++) {
    for (let k = 0; k <= j; k++) {
      let s = H[j * d + k];
      for (let z = 0; z < k; z++) s -= H[j * d + z] * H[k * d + z];
      H[j * d + k] = j === k ? Math.sqrt(s) : s / H[k * d + k];
    }
    for (let k = 0; k < j; k++) g[j] -= H[j * d + k] * g[k];
    g[j] /= H[j * d + j];
  }
  for (let j = d - 1; j >= 0; j--) {
    for (let k = j + 1; k < d; k++) g[j] -= H[k * d + j] * g[k];
    g[j] /= H[j * d + j];
  }
}

function fit(skip = -1, heldPlayer = -1) {
  const b = new Float64Array(d), H = new Float64Array(d * d), g = new Float64Array(d);
  for (let it = 0; it < 25; it++) {
    H.fill(0);
    g.fill(0);
    for (let i = 0; i < n; i++) {
      if (i === skip || player[i] === heldPlayer) continue;
      const x = X[i], p = predict(x, b), err = y[i] - p, v = p * (1 - p);
      for (let j = 0; j < d; j++) {
        g[j] += err * x[j];
        const t = x[j] * v;
        for (let k = 0; k <= j; k++) H[j * d + k] += t * x[k];
      }
    }
    solve(H, g);
    let change = 0;
    for (let j = 0; j < d; j++) {
      b[j] += g[j];
      change = Math.max(change, Math.abs(g[j]));
    }
    if (change < 1e-10) return b;
  }
  throw new Error("A model did not converge.");
}

// Publish sufficient statistics only. No row IDs, player IDs or features leave
// this program. Rounding the sums at nine decimal places makes the file portable.
function aggregate(predictions) {
  const bins = [0.3, 0.4, 0.5, 1].map((upper) =>
    ({ upper, count: 0, makes: 0, sumP2: 0, sumPOnMakes: 0 }));
  predictions.forEach((p, i) => {
    const bin = bins.find((b) => p <= b.upper);
    bin.count++;
    bin.makes += y[i];
    bin.sumP2 += p ** 2;
    bin.sumPOnMakes += y[i] * p;
  });
  for (const bin of bins) {
    bin.sumP2 = Number(bin.sumP2.toFixed(9));
    bin.sumPOnMakes = Number(bin.sumPOnMakes.toFixed(9));
  }
  return bins;
}

const full = fit();
let lr = 0;
for (let i = 0; i < n; i++) {
  const p = predict(X[i], full);
  lr += 2 * Math.log(y[i] ? p / prevalence : (1 - p) / (1 - prevalence));
}
assert.equal(lr.toFixed(3), "32.636", "The fitted model fails the paper's likelihood-ratio check.");
const grouped = new Map(Array.from(new Set(player), (who) => [who, fit(-1, who)]));
const result = {
  doi: "10.1371/journal.pone.0157215",
  source,
  sourceHash,
  observations: lines.length,
  complete: n,
  participants: grouped.size,
  likelihoodRatio: Number(lr.toFixed(9)),
  shot: aggregate(X.map((x, i) => predict(x, fit(i)))),
  player: aggregate(X.map((x, i) => predict(x, grouped.get(player[i])))),
};
if (mode === "--write") {
  await writeFile(summary, JSON.stringify(result, null, 2) + "\n");
} else {
  assert.deepEqual(result, JSON.parse(await readFile(summary, "utf8")), "Public aggregate disagrees with the refit.");
  console.log("Verified both prediction summaries using the public S2 input.");
}
