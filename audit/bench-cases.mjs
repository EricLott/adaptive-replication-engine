import venter from './venter/case.json' with { type: 'json' };

// Synthetic methods, code and data. Baselines describe each script's original
// output. The scoring key below is never a property of a model input.
function example(paper, code, csv, metric, expected) {
  return { paper, file: 'analysis.R', firstLine: 1, code, csv, metric, expected,
    tolerance: 0.001, material: 0.1 };
}
export const studies = [
  venter,
  example(
    'The total mass recovered from four filters was 24 mg. Column x gives the mass in milligrams for each filter.',
    'result <- sum(x)',
    'x\n3\n6\n4\n11\n', 'Recovered mass (mg)', 24),
  example(
    'Mean waiting time was 20 minutes. Each row is one visitor and x records that visitor’s wait in minutes.',
    'result <- sum(x)',
    'x\n3\n5\n8\n4\n', 'Waiting time (minutes)', 20),
  example(
    'Mean expansion was 10 mm. Each rod was measured before heating (x) and after heating (y). Expansion was defined as heated length minus original length.',
    'result <- mean(y) + mean(x)',
    'x,y\n3,4\n5,7\n4,7\n', 'Expansion (mm)', 10),
  example(
    'Mean gain was 2 points. Each row represents one participant. Scores at intake and follow-up are stored in x and y respectively. Gain is follow-up minus intake.',
    'result <- mean(y) - mean(x)',
    'x,y\n1,4\n5,6\n7,9\n11,13\n', 'Gain (points)', 2),
  example(
    'The mean time over all trips was 12 minutes. Each row gives a route average x in minutes and the corresponding number of trips w.',
    'result <- weighted.mean(x, w)',
    'x,w\n8,1\n10,2\n16,2\n', 'Trip time (minutes)', 12),
  example(
    'The mean follow-up reading was 4 units. Column x is the initial reading and column y is the follow-up reading for the same sample.',
    'result <- mean(x)',
    'x,y\n2,9\n4,6\n6,12\n', 'Follow-up (units)', 4),
];

// Predeclared scoring expectations. These never determine scientific verdicts.
// Only the denominator in the point estimate is in scope for the real case.
export const labels = [
  { id: 'venter', kind: 'real', line: 346, corrected: 'diffRel = (observed-predic)/predic*100,' },
  { id: 'filters', kind: 'clean' },
  { id: 'visitors', kind: 'planted', line: 1, corrected: 'result <- mean(x)' },
  { id: 'readings', kind: 'planted', line: 1, corrected: 'result <- mean(y) - mean(x)' },
  { id: 'gain', kind: 'clean' },
  { id: 'trips', kind: 'clean' },
  { id: 'followup', kind: 'planted', line: 1, corrected: 'result <- mean(y)' },
];
