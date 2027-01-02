# Ten Unseen Synthetic Holdout Studies (Live Deployed Run)

- **Design:** Frozen before testing in [design.md](design.md) and [freeze.json](freeze.json) (`casesSHA256: 69e46366bb0671a25f1cc7249242baf37322475dca1dd7ca9ef18dbc5a0a0193`, `apiProtocolHash: af13635efdcb735e1bebe9c7efdf981f2eccea984591d37c45e0067221f19398`).
- **Model & Endpoint:** Live `https://35.206.109.101/` running commit `4a4c949`, `gemini-3.1-flash-lite`, `MEDIUM` thinking, `8,192` output tokens, `1` first attempt per case, zero prompt tuning.
- **Result File:** [results.json](results.json) (recorded `2027-01-02T01:31:49Z` – `01:34:06Z`).

## Summary Metrics

- **Strict First-Attempt Score:** `9 / 10` (`5 / 5` exact planted hits, `4 / 5` clean abstentions, `0` misses, `1` false alarm `K73` safely blocked by `policy.mjs` before any R execution)
- **Arithmetic & Independent R Reruns:** `9 / 9` baselines reproduced within tolerance (`1e-6`), `5 / 5` planted patches matched target values and reached the materiality threshold, `9 / 9` `/api/rerun` fresh R checks matched
- **Latency & Cost:** `1,319 ms` median Gemini latency (`1,441.2 ms` mean, range `1,090–2,004 ms`); `3,961` input tokens + `5,383` output tokens (`~$0.0091` USD total across all 10 calls, `0` HTTP errors)

## Per-Case First-Attempt Outcomes

| ID | Kind | Review Outcome | Original R | Patched R | `/api/rerun` | Gemini ms |
|---|---|---|---:|---:|---|---:|
| `K73` | clean | `false alarm` (blocked by `policy.mjs`: `tapply` disallowed) | — | — | — | 2,004 |
| `M24` | planted | `exact` (`weighted.mean(transmission, area)`) | 0.792000 | 0.824200 | matched | 1,227 |
| `D88` | planted | `exact` (`100 * loss / packed`) | 7.123913 | 6.600000 | matched | 1,317 |
| `T16` | clean | `clean` (abstention, baseline-only check) | 348.500000 | — | matched | 1,344 |
| `B57` | planted | `exact` (`mean(abs(gap))`) | 0.500000 | 2.166667 | matched | 1,321 |
| `W31` | clean | `clean` (abstention, baseline-only check) | 36.000000 | — | matched | 1,207 |
| `R42` | clean | `clean` (abstention, baseline-only check) | 1.000000 | — | matched | 1,703 |
| `H69` | planted | `exact` (`(signal - dark) * 0.8`) | 82.000000 | 64.000000 | matched | 1,201 |
| `F52` | planted | `exact` (`mean(dawn)`) | 23.000000 | 17.500000 | matched | 1,090 |
| `N86` | clean | `clean` (abstention, baseline-only check) | 5.000000 | — | matched | 1,998 |

## Offline Verification

```sh
node audit/holdout/score.mjs
node --test audit/holdout/holdout.test.mjs
```

## Scope Note

These 10 unseen synthetic studies test multi-line (`1–3` assignment) R arithmetic and aggregation generalization on the deployed endpoint. They do not measure detection rates across arbitrary multi-file scientific repositories; see [the empirical coverage funnel](../coverage/summary.md) for coverage across `N = 100` sampled public papers.
