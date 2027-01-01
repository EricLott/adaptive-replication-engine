import data from "./summary.json" with { type: "json" };

export const summary = JSON.stringify(data);
export const summaryHash = "690224006d9be1ab2265571b7f2e678f1f2e4644da0a5fe87191a3b618bae14b";

export function requireCheck(ok) {
  if (!ok) throw new Error("The study evidence did not pass verification.");
}

export async function hashText(text) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}

// A separate calculation from the CLI guest. The aggregate file stores counts
// and probability sums from two sets of refits, not the reported accuracy.
export async function verifySummary() {
  requireCheck((await hashText(summary)) === summaryHash);
  const { shot, player, complete } = JSON.parse(summary);
  const sum = (bins, fn) => bins.reduce((n, bin) => n + fn(bin), 0);
  const makes = sum(shot, (b) => b.makes);
  const detected = sum(shot.filter((b) => b.upper > 0.5), (b) => b.makes);
  const correct = (bins) => sum(bins, (b) => b.upper > 0.5 ? b.makes : b.count - b.makes);
  const brier = (bins) => (makes + sum(bins, (b) => b.sumP2 - 2 * b.sumPOnMakes)) / complete;
  for (const bins of [shot, player]) {
    requireCheck(sum(bins, (b) => b.count) === complete && sum(bins, (b) => b.makes) === makes);
  }
  return {
    attempts: complete, makes, detected, missed: makes - detected, correct: correct(shot),
    accuracy: correct(shot) / complete, baseline: (complete - makes) / complete,
    classification_error: (complete - correct(shot)) / complete,
    brier: brier(shot), playerAccuracy: correct(player) / complete, playerBrier: brier(player),
  };
}

export function checkScores(values, computed) {
  for (const [key, expected] of Object.entries(computed)) {
    requireCheck(Number.isFinite(values?.[key]) && Math.abs(values[key] - expected) < 1e-12);
  }
}
