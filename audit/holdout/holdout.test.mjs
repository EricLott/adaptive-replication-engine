import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { summarize } from './score.mjs';

test('frozen 10-case live holdout scores 9/10 strict with 9/9 R reruns matched', () => {
  const rows = JSON.parse(readFileSync(new URL('./results.json', import.meta.url), 'utf8'));
  const summary = summarize(rows);
  assert.equal(summary.attempts, 10);
  assert.equal(summary.exact, 5);
  assert.equal(summary.clean, 4);
  assert.equal(summary.strict, 9);
  assert.equal(summary.misses, 0);
  assert.equal(summary.falseAlarms, 1);
  assert.equal(summary.errors, 0);
  assert.equal(summary.executionErrors, 0);
  assert.equal(summary.baseline, 9);
  assert.equal(summary.matched, 5);
  assert.equal(summary.material, 5);
  assert.equal(summary.rechecked, 9);
});
