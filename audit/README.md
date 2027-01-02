# Run a paired audit

[Open the recorded review](https://ericlott.github.io/adaptive-replication-engine/audit/) or run `node audit/serve.mjs` from the repository root and open <http://127.0.0.1:4386/>. Node 22.15 or later in the 22 series runs the server and benchmark without npm packages. A replay reads [the saved review and executions](replay.json) and makes no model or sandbox call.

## What the example tests

1. Gemini reads the [corrected article excerpt](https://doi.org/10.1073/pnas.2320514120), Methods summary, Supplementary Figure S2 definition, Figure 3B `LabP2` axis formula (`[(obs. - benchmark)/obs.*100]`) in [context.json](venter/context.json), numbered source lines, and column names. It can abstain or propose up to three edits. The prompt does not identify a target line or supply the scoring key. The example is a selected excerpt, and the archived replay protocol is preserved separately. The model does not search the entire paper or repository.
2. Check the exact quote, source location, reasoning, expected metric, confidence and minimal one-expression diff. Reject the proposal or run the original. The runner selects the country percentage and population weighting expressions from a pinned revision. A wrapper supplies the data and prints one scalar. The proposed edit must affect the first expression only. See [prepared data and limitations](venter/README.md).
3. The engine checks the published −60% with a tolerance of ±0.5 percentage points. If that check passes, approve a second execution on a separate copy. Both runs use identical CSV bytes. The demo threshold for material change is one percentage point.
4. Inspect the diff, both scripts, standard output, errors and exit codes. Recheck the 12 SHA-256 fingerprints and the signed difference in the browser. Download a successful comparison and run `node audit/cli.mjs verify --review adaptive-evidence.json`, or pass `--rerun` (or use **Verify a download in R** in the UI) to re-execute the isolated R calculations from source. Passive hashes give integrity evidence only; `--rerun` checks that fresh R outputs match.

The recorded point estimate moves from −59.7760% to −36.0749% after one denominator substitution. The decrease remains. The authors label the original denominator on the plot. No confidence interval, weather model or other pollutant was rerun. This example does not establish a newly discovered error.

## New executions

1. Use Ubuntu 24.04 amd64 or that distribution under WSL. See [host dependencies and checks](deploy/README.md). From the repository root, run `bash audit/prepare.sh`, then `python3 -I audit/worker.py --self-test`. Installation needs network access. Execution is offline. Under WSL, use the default distribution. The installer and worker use `/mnt/d/Adaptive-R-20270101` when that drive exists. Linux defaults to `~/.local/share/adaptive-r`. For a custom Linux folder, set `ARE_R_ROOT` for both.
2. Run `node audit/cli.mjs original`. It should reproduce the published point estimate. The older desktop Wasmtime worker runs Python. Its [runtime probes](probes) rejected an R script and found no NumPy, SciPy, pandas or rpy2 in the tested bundle.
3. For a local public-example review, sign in to the installed Antigravity CLI and run `node audit/serve.mjs --antigravity --fast`. Omit `--fast` for the same high-effort model as the benchmark. Tools are disabled. Never expose this adapter publicly. For Gemini API reviews, configure the server key and budget as described in [deployment](deploy/README.md), then run `node audit/serve.mjs`. Live API calls use the [Gemini 3.1 Flash-Lite](https://ai.google.dev/gemini-api/docs/models/gemini-3.1-flash-lite) [generateContent API](https://ai.google.dev/api/generate-content) with a JSON schema and no tools. See [public API results and failures](hosted/README.md).
4. For CLI use, run `node audit/cli.mjs review --out reading.json` or add `--antigravity` for the local adapter. Inspect eligibility with `node audit/cli.mjs run --review reading.json`. If you approve the first edit, run `node audit/cli.mjs run --review reading.json --approve 0 --out evidence.json`. The index starts at zero. Existing output files are never replaced. Use the same `--study PATH` for custom input on both commands.

## Scope and safety

- Uploads require the direct API. Supply public UTF-8 text or Markdown up to 12 KiB, one R file up to 24 KiB and a numeric CSV up to 100 KiB. The total HTTP body limit is 200,000 bytes. The formatted model request must fit 60,000 bytes. Google receives the excerpt, filename, numbered code and column names. The server keeps the data and review in memory for up to about 16 minutes or until rejection. Use only public material. Free-tier inputs may be used to improve Google products.
- Use up to eight `<-` assignments ending in `result <- ...` (for example, `result <- weighted.mean(x, w)`), where every intermediate variable contributes to `result`. The parser allows numeric literals, named CSV columns, earlier assignments, parentheses, arithmetic, `mean`, `sum`, `weighted.mean` and `abs`. No Stata, package installation, file operations or arbitrary R. The pinned case has its own adapter. Only source-anchored, single-expression edits that pass parsing can run. When Gemini returns `flags = []`, the UI still allows running and verifying the original baseline (**Original reproduced**). Instructions in the paper have no execution privileges. A model can still misunderstand text or propose misleading edits.
- Each run starts native R 4.3.3 in new Bubblewrap namespaces. Inputs are read-only. A seccomp filter denies sockets and child processes. Limits include 3 CPU seconds, 7 wall seconds, 384 MiB of address space, 8 MiB of temporary storage and 64 KiB per output stream. R, BLAS, LAPACK and libgfortran packages have pinned versions and checksums. Host libraries are fingerprinted at runtime and can differ by host. Missing isolation stops execution.
- A failed run yields **Could not run**. An original outside tolerance yields **Could not reproduce original** and no patch. Unsupported edits and changed environments require **Needs human review**. For a valid comparison, the engine computes patched minus original. An absolute difference at least as large as the threshold yields **Confirmed change**. A smaller one yields **No material change**. These labels describe the experiment only.
- The web server limits new reviews to two in progress, four per minute and 30 per UTC day by default. Review limits are shared. Paid mode also reserves three cents per attempted direct request. This estimate uses a 60 KB request ceiling and 8,192 output tokens at the reviewed [text prices](https://ai.google.dev/gemini-api/docs/pricing). It is a local allowance. Check the provider ledger. Replay is a separate choice and never substitutes for a failed live request.

## Blind benchmark

Run `node audit/bench.mjs --antigravity` for a fresh 21-call benchmark with the tested local adapter. For the direct API, configure the key and budget, then run `node audit/bench.mjs`. Each run writes its trials and report to a new directory in `.build`. Use `node audit/score-run.mjs --check` to verify the [published observations](benchmark.json) offline. This command recomputes the scores, input digests and summary without spending quota.

The January 1, 2027 run used gemini-helium-high via Antigravity, two concurrent requests and three independent calls per case. The question and source excerpts were fixed. The [answer key](bench-cases.mjs) stays outside the prompt. A hit needs a verbatim claim, file, line and matching edit after whitespace normalization. A clean script fails if it receives any flag.

| Case type | Distinct cases | Reviews | Hits | Misses | Clean abstentions | False alarms |
|---|---:|---:|---:|---:|---:|---:|
| Published denominator comparison | 1 | 3 | 3 | 0 | — | — |
| Planted changes | 3 | 9 | 9 | 0 | — | — |
| Clean scripts | 3 | 9 | — | — | 9 | 0 |

All 21 calls completed. Binary score variance was zero on each case. The median call took 15.028 s and the 95th percentile took 34.218 s. Latency variance was 52.60 s². The real case median was 34.218 s. The CLI supplied neither token counts nor billing data, so actual cost is unknown. The benchmark scores proposals. Separate execution tests exercise all seven originals and the four reference changes.

The model also made six suggestions about interval bounds across the three real trials. Those suggestions remain unassessed and cannot run here. The clean trials are simple synthetic scripts. Repeating one published case does not measure accuracy across the research literature.

### Local browser timings

Separate from the benchmark, three clean Chrome sessions used the local `gemini-helium-low` option. All three proposed the denominator edit first. The measured times from review request to verified evidence were 14.186, 16.103 and 15.520 seconds. Each run included a new model request, both R executions and a browser integrity check. The browser test approved the edit immediately. These times exclude human reading time and do not predict performance on a hosted API. An earlier high-effort browser run took 41.8 seconds.

## Unseen Holdouts & Public-Paper Coverage

- **[Ten unseen holdout studies](holdout/README.md):** Frozen synthetic evaluation (`casesSHA256: 69e46366...`) run once per case on live `https://35.206.109.101/` (`gemini-3.1-flash-lite`, `MEDIUM` thinking): **9/10 strict first-attempt score** (`5/5` exact planted hits, `4/5` clean abstentions, `1` false alarm blocked by `policy.mjs`, `9/9` `/api/rerun` fresh R checks matched, `1,319 ms` median latency, `~$0.0091` total cost).
- **[Public-paper coverage funnel](coverage/summary.md):** Stratified random sample (`N = 100`, `seed = 20270101`) from Europe PMC Open Access: **34.0%** had runnable code and data, **0.0%** fit the current `policy.mjs` single-expression R+CSV grammar, and **0%** produced a reviewable proposal (`0` Gemini calls), with a concrete container extension roadmap.

## Checks

- `node audit/cli.mjs verify` checks the shipped comparison.
- `ADAPTIVE_TEST_R=1 node --test audit/audit.test.mjs` runs the full suite on Linux. The direct HTTP tests use an explicit offline stub. The R checks use the real worker.
- `python3 -I audit/venter/generate.py --check` rebuilds the case from five pinned public sources. In Windows PowerShell, run `wsl.exe -e python3 -I audit/venter/generate.py --check`.
- `node audit/export-replay.mjs` creates the static walkthrough in `.build/audit-site`. With the locked UI dependencies installed and Chrome available, run `node audit/browser-check.mjs` against a local server. Set `ADAPTIVE_URL` for a hosted check. Only `--live` makes a new review request.
