# Adaptive Replication Engine

[Run a live review](https://35.206.109.101/) · [Open the recorded replay](https://ericlott.github.io/adaptive-replication-engine/audit/) · [Holdout evaluation (9/10)](audit/holdout/README.md) · [Coverage funnel (N=100)](audit/coverage/summary.md) · [Hosted trials](audit/hosted/README.md)

> **Hackathon Submission (`audit/`):** Built during the Dec 31, 2026 – Jan 10, 2027 event window, the [`audit/`](audit/README.md) system is the active submission: a Node 22 + Gemini API (`gemini-3.1-flash-lite`) web reviewer paired with an offline Bubblewrap + seccomp native R 4.3.3 sandbox, independent `--rerun` verification, a frozen 10-case unseen holdout evaluation, and an `N = 100` empirical coverage funnel. The `0.1.1` desktop/CLI architecture and pre-event research concepts are documented separately under [Pre-event work and attribution](#pre-event-work-and-attribution).

Adaptive compares a published claim with the code that produced it. Gemini proposes an edit. A reviewer can reject it. The engine first checks whether the original calculation reproduces the reported figure. Only then can the reviewer run the changed copy on the same inputs.

## The live audit and its limits

The [paired audit](audit/README.md) runs a narrow R calculation with an offline Linux worker. The [authors' code](https://github.com/NINAnor/covid19-air-pollution/blob/35f5069042e5bc4c93df9091b4828f556d8f48ab/SCR/Station_analysis.R#L346) uses the observed concentration as the denominator. The [corrected article](https://doi.org/10.1073/pnas.2320514120) reports a 60% decrease relative to expectations. The original computation returned −59.7760%. Changing the denominator to the prediction returned −36.0749%, a change of +23.7011 percentage points. This tests the definition of percent change. The authors show their definition on the plot. We rerun two expressions on prepared country means, with no weather refit or confidence interval calculation.

The public demo uses the Gemini API and a separate native R worker. Use public, non-sensitive inputs only. The server has a shared quota and is scheduled to retire on January 16, 2027 at 08:00 UTC. The Pages link is a saved replay. The older Python desktop CLI and browser lab below use a different workflow.

One fresh Chrome session completed both executions on the current medium reasoning setting, and a frozen 10-case unseen synthetic holdout suite scored **9/10** strict first-attempt accuracy (`5/5` planted hits, `4/5` clean abstentions, `9/9` R reruns matched, `~$0.0091` total; [holdout report](audit/holdout/README.md)). On a stratified `N = 100` sample of public papers, **34.0%** had runnable code and data and **0.0%** fit the current single-expression R+CSV grammar ([coverage funnel](audit/coverage/summary.md)). See the [hosted trials and limitations](audit/hosted/README.md) separately from the 21 local Antigravity trials.

**0.1.1 is a working prototype for small public studies.** A numerical match establishes a result for one calculation and one set of inputs. Judging the study and the data remains a human task.

## Screen published studies

The optional discovery tools find public papers, check supported statistics with the Adaptive CLI, and create a report for human review. They do not run authors’ code or decide whether a paper is valid. See the [discovery guide](discovery/GUIDE.md) for a fresh run.

## Run the browser lab

The [public lab](https://ericlott.github.io/adaptive-replication-engine/) presents a blind Gemini review of a published paper and its analysis program. Inspect the original reading, reject it or approve a numerical check. The page recalculates the result from public-data aggregates and compares it with a saved CLI receipt. This static edition makes no live model request.

The [server edition](web/README.md) accepts a fresh Gemini API reading and runs the approved calculation twice in an isolated CLI study. Its second example checks the range of a spreadsheet used in *Growth in a Time of Debt*. See [hosting instructions](web/hosting.md) for the Linux build and [collaboration instructions](AGENTS.md) before contributing.

## Try it on Windows

1. Run `Adaptive-Replication-Engine-Setup-0.1.1-x64.exe`. The installer is unsigned and installs for your Windows account. It contains .NET and Python. The desktop window uses the Microsoft Edge WebView2 Evergreen Runtime.
2. Click **Finish**. Choose **Continue offline** or select an AI provider. Open **Settings** to change it later. The offline tutorial works without an account. Open **Workspace guide** from the tutorial or Settings to see how to check your own paper, use voice or review a repair rule.
3. Choose **Start tutorial**. Review the failed path, inspect the files and select **Apply to copy and run**. The notebook should return a score gap of 0.42 and a rounded p-value of 0.031.
4. Select **Omit the highest score**. The gap should fall to 0.30. Open **Run log** to see the original failure and each subsequent attempt. Use **Export report** to save HTML, Markdown or JSON.

The score example uses 20 simulated scores. To try a published calculation, open **Studies** and select **Django code review**. The example uses the authors’ labels and aggregation code to reproduce [Table 2, page 4](https://leopoldomt.github.io/assets/pdf/2026-vem.pdf#page=4). The result is 44 of 50, or 88%. The check covers the aggregation. It does not independently validate the labels or rerun the detection study.

## Check a real spreadsheet omission

1. Select **Studies → Debt and growth** or run `are demo debt`. The example uses 20 rows from the [authors’ correction workbook](https://rogoff.scholars.harvard.edu/publications/growth-time-debt). The first formula matches the workbook and omits a numeric value.
2. Select **Include all 20 rows**. The engine changes only the endpoint on a copy. Mean real GDP growth changes from −0.0222% to +0.3014%. Belgium is the only extra numeric mean.
3. [Check the source formulas and limitations](examples/debt/README.md). This comparison uses a Python reconstruction of the 2013 workbook. The original article's −0.1% preceded a separate cleanup.

## Use your own material

1. Choose **New study**. Select a PDF, text or Markdown paper. Supply a local folder, ZIP or public GitHub repository with the complete commit ID. Importing from GitHub contacts GitHub. Local import works offline.
2. Open **Source**. Check the entry script, notebook and data. In **Set comparison rules**, search for the table row or enter the reported value yourself. Confirm the units, location and output key. A script should print a unique line like `gap = 0.42` or a JSON object with numeric values. A single bare number uses the key `result`.
3. Choose an exact comparison, decimal places with ties to even, or an absolute tolerance. Run the unmodified code. When no rule exists, the first run can help you find the printed keys.
4. Check results and open the log. A blocked run has no verdict. A difference means the code ran and at least one value was outside its rule. A missing or repeated value needs review. Adaptive only proposes narrow setup changes with one local target.
5. Keep any repair and sensitivity test separate from the first attempt. Replay uses a saved attempt's rules. A new original run uses your latest settings. Check exported logs for content you do not want to share.

## Start from the CLI

Open **Replication command prompt** in the Windows Start menu. The installer leaves PATH unchanged. In PowerShell, use the full executable path.

```powershell
$are = Join-Path $env:LOCALAPPDATA 'Programs\Adaptive Replication Engine\are.exe'
& $are doctor
& $are demo scores
& $are demo debt
$run = (& $are demo django --json | ConvertFrom-Json).data
& $are inspect $run.studyId --run $run.id
& $are report $run.studyId --run $run.id --out "$HOME\Documents\Django-$($run.id).html"
```

For a Linux x64 server, unpack the archive as a regular user on a glibc system. Use a dedicated working directory and a persistent library. No desktop, system Python or .NET SDK is required.

```sh
tar -xzf adaptive-replication-engine-0.1.1-linux-x64.tar.gz
cd adaptive-replication-engine
export ARE_HOME="$HOME/.local/share/adaptive-replication"
./are doctor
./are demo scores
./are demo debt
./are demo django --json
```

Under WSL, extract the package in your Linux home directory. A cold start on a mounted Windows drive can exceed the default time limit. For example, `./are demo scores --timeout 60` gives the example more time. The engine keeps any timed-out attempt in the run history.

`are serve` accepts newline-delimited JSON on standard input. It does not open a port. A cloud job can start the executable like any other process. See the [CLI reference](docs/cli.md).

## Where the work goes

The default Windows library is `%LOCALAPPDATA%\AdaptiveReplication\Library`. Set `ARE_HOME` or use `--home` to work with a separate library. It contains source copies, extracted text, runs, rules and settings. Keep it out of version control. The app does not sync it. Uninstall leaves your library in place.

The runner supports Python's available standard library, local Python modules, simple pure Python wheels and sequential notebook code cells. It ignores saved notebook output. Network package installs, shell commands, IPython magic, native libraries such as NumPy, GPU workloads and arbitrary environments are outside this build. A file may be at most 16 MiB. A study may include up to 1,500 supported files and 48 MiB of supported code and data. The default execution limit is 15 seconds, with a 256 MiB guest memory cap. Use small, public inputs you are permitted to process.

## Pre-event work and attribution

The Adaptive Decision Network research and Open Scientific Replication Engine proposal supplied the initial concepts. The research papers, corrections, source archives, third-party models, tools and runtimes are prior work. See the [Venter sources and scope](audit/venter/README.md) and [third-party notices](THIRD-PARTY-NOTICES.md).

The first public project commit is [eaec243](https://github.com/EricLott/adaptive-replication-engine/commit/eaec243), dated January 1, 2027. The stated build window began December 31, 2026 at 9 AM Pacific. The paired audit, approval flow, benchmark and recorded walkthrough are tracked as separate January 1 changes. Git history cannot date every file in the initial import. The team must confirm the origin of that material before attesting to [event eligibility](https://events.cerebralvalley.ai/e/gemini-new-year-hackathon).

The debt example uses published country data and a new Python calculation. The Django example includes upstream code and labels. Automated transport tests use labelled stubs. The [saved review trials](audit/benchmark.json) used fresh Antigravity calls.

## Guides

- [Install, build or remove the app](docs/installation.md)
- [Commands, JSON protocol and evidence](docs/cli.md)
- [Connect Antigravity or Gemini](docs/providers.md)
- [Python isolation and limitations](docs/sandbox.md)
- [Third-party components](THIRD-PARTY-NOTICES.md)
