# Public Gemini API checks, January 1, 2027

[Live app](https://35.206.109.101/) · [Saved replay](https://ericlott.github.io/adaptive-replication-engine/audit/) · [Browser download](browser.json) · [Source and scope](../venter/README.md)

## What a visitor experienced

One fresh Chrome session with the current medium reasoning setting completed in 4.641 seconds from review request through local verification. The test clicked approval immediately. This excludes reading time and initial page load. The Gemini 3.1 Flash-Lite request took 2.811 seconds and reported 781 input and 1,263 output tokens, including reasoning. At [$0.25 and $1.50 per million tokens](https://ai.google.dev/gemini-api/docs/pricing), that is about $0.0021 for this request. The provider invoice and the cost of failed requests are unknown.

Two earlier Chrome checks at high reasoning with 8,192 tokens both stopped at HTTP 502 before execution. A separate replay completed in 1.036 seconds. The current configuration has **one** successful live browser check. It still needs repeated tests on new inputs.

The paper reports a 60% decrease. On 33 prepared country means, the original returned −59.7760% (tolerance ±0.5 percentage points). Replacing the observed denominator with the predicted denominator returned −36.0749%. The difference is +23.7011 percentage points. The figure labels the original definition. This is a sensitivity test of that choice. Only two R expressions run. The weather models and confidence intervals are outside the test.

## Development trials over HTTPS

Each row used the same selected Venter excerpt five times. Each request was fresh. The input contained the text, file, numbered code and column names. The prompt included a generic one-token constraint. It excluded the target, line hint and previous reviews. We changed settings after seeing results. These are development checks on a known example. They do not estimate accuracy on unseen papers.

| Setting and raw attempts | Exact edits verified | Wrong edit | Review errors | Clean script | Planted script |
|---|---:|---:|---:|---|---|
| [Default, 3,072 tokens](default.json) | 0/5 | 5 | 0 | False alarm | Hit |
| [High, 3,072 tokens](high-3072.json) | 0/5 | 0 | 5 | Clear | Hit |
| [High, 8,192 tokens](high-8192.json) | 3/5 | 0 | 2 | HTTP 429 | Skipped |

- All five default responses located line 346, changed the denominator and also reversed the sign. The runner rejected them. The false alarm added zero to a correct sum.
- HTTP 502 means the service received no valid review. A separate diagnostic at 3,072 tokens returned MAX_TOKENS. We do not know the reason for every failure. The three high-setting successes took 14.052, 16.682 and 8.416 seconds including both executions. Each also suggested two interval edits that remain unassessed.
- The rate limit blocked a control after the fifth trial. The original checker waited only before trial five. The checker now spaces requests across the rolling minute. A [separate control check](controls.json) at the same high setting got a clear result and a hit. Across the three completed checks per script there was one false alarm and three planted hits. These are repeated readings of two simple scripts. Only the selected paper ran both calculations here.
- The [local 21-trial benchmark](../benchmark.json) used a different model through Antigravity. Keep its scores separate. The hosted trial files omit session IDs. For the first two configurations the protocol hash omitted the token ceiling. The current protocol includes it.

## Unseen 10-case holdout & synthetic yield checks (January 1–2, 2027)

After deploying commit `4a4c949` (`context.json` full relevant context, bounded multi-line R programs, and `/api/rerun` verification), we ran the frozen 10-case unseen synthetic holdout suite ([../holdout/README.md](../holdout/README.md)) once per case against `https://35.206.109.101/`:
- **9/10 strict first-attempt score:** `5/5` exact planted hits (`M24`, `D88`, `B57`, `H69`, `F52`), `4/5` clean abstentions (`T16`, `W31`, `R42`, `N86`), `1/5` false alarm (`K73`, safely blocked by `policy.mjs` before execution), `9/9` `/api/rerun` fresh R verifications matched, `1,319 ms` median Gemini latency, `~$0.0091` total token cost, `0` HTTP errors.
- Separate live custom-upload checks on two synthetic yield scripts returned `20 -> 25` (`2,181 ms`) on the denominator-mismatch case and `0` flags / `Needs human review` (`1,857 ms`) on the clean control.

## Check the evidence

From the repository root with Node 22.15 or later in the 22 series, run these offline checks.

```sh
node audit/hosted/verify.mjs
node audit/cli.mjs verify --review audit/hosted/browser.json
node audit/score-run.mjs --check
```

The first command scores saved responses and checks the original, diff, outputs and hashes for each completed comparison. It cannot authenticate the provider or establish scientific validity.

For a fresh test on a server you operate, set `ADAPTIVE_URL` to its HTTPS origin and run `node audit/hosted-check.mjs --live`. This uses up to seven shared API slots. Append `--controls-only` for the two synthetic checks. The checker approves only the pre-reviewed first edit after scoring locally. Failures stay in the output under `.build/hosted-*/trials.json`. There are no automatic retries. The public server has a small shared quota.
