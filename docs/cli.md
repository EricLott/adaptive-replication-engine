# Adaptive CLI 0.1

The desktop host is a client of `are.exe`. The Linux executable is `are`. Both use the same commands, data formats, Python guest and numerical checks.

## Run the debt study

Use `are demo debt` to run a workbook check and its sensitivity test offline. The initial run calculates the equal-country mean from rows 30–44. The second changes one field in a settings table and includes rows 30–49. Run `are inspect STUDY_ID --json` to see both attempts. Follow [the independent check](../examples/debt/README.md) for the researchers’ workbook and two formulas.

## One study from start to finish

From a PowerShell prompt in the engine directory, run the following example. On Windows use `.\are.exe` if the program directory is outside PATH.

```powershell
$are = (Resolve-Path .\are.exe).Path
$sample = (& $are sample scores --json | ConvertFrom-Json).data
$id = $sample.id
& $are source $id
& $are findings $id --query "gap"
$first = (& $are run $id --json | ConvertFrom-Json).data
$first.suggestion
```

The sample intentionally exits with code 3. Check the proposed path against the file list before running this next part.

```powershell
$base = (& $are repair $id --run $first.id --json | ConvertFrom-Json).data
$base.readings
$change = (& $are sensitivity $id --run $base.id --file data/scores.csv --column score --mode drop-max --json | ConvertFrom-Json).data
& $are history $id
& $are replay $id --run $change.id
& $are report $id --run $change.id --out "$HOME\Documents\Score-$($change.id).html"
```

The first run stays blocked. The repaired baseline is a separate run. The sensitivity test compares its new values with that baseline. Use a new name for each report. The exporter refuses to replace an existing file.

### Check a saved comparison

1. Run `are inspect STUDY --run RUN --json`. Read `data.trace` in order. Each attempt records the study snapshot and an `inputHash` for the recipe.
2. For a sensitivity test, find the original file in `data.study.files`. The test records the edit in `variation`. In 0.1.1, `changedFileSha256` identifies the edited bytes. `baselineSha256` covers the baseline ID, input fingerprint, status, readings and standard output.
3. Use `replay` to repeat the selected attempt. A sensitivity replay uses the saved baseline. The engine checks the readings against the saved output and checks the recipe before execution. To measure both runs again, start a fresh baseline or repeat the demo.

Older 0.1.0 tests have an aggregate input fingerprint only. Replaying them checks that fingerprint against the reconstructed inputs. The new attempt records both additional digests. Local checks can reveal inconsistent records. They cannot authenticate the author or detect every coordinated edit to the library.

### Reuse a reviewed folder mapping

A path rule maps two exact folder strings. For example, `archive/first.csv` and `archive/second.csv` can teach `archive/` → `data/`. A request for `archive/third.csv` needs exactly one local `third.csv`, at `data/third.csv`, and a single quoted occurrence of the requested path. A request for `other/third.csv` does not match.

Use `learn --approve` only after checking the source of a successful manual repair. Two reviews must have distinct study snapshots and target file hashes. After activation, `run --reuse` still runs the original first. If a supporting target changed or a review is duplicated, the run stays blocked. Inspect the proposed change and use `disable` to retire the rule.

## Map a paper to a program

```text
are import --paper paper.pdf --folder study --title "Study name" --entry analysis.py
are import --paper paper.md --zip study.zip
are import --paper paper.txt --github owner/repository --commit FULL_40_CHARACTER_COMMIT
are findings STUDY --query "Overall"
are plan STUDY --entry analysis.py --metric precision --expected 88 --locator "Table 2, p. 4" --unit "%"
are run STUDY --timeout 20
```

The engine chooses an entry file if you omit it. Confirm the file before running a package with more than one program. Programs should use paths relative to the package root. Numeric suggestions can miss or misread text, especially in multi-column papers. Inspect the original before approving a value. Preview is limited to the first 80 PDF pages or 400,000 characters. Search works on this text, then ranks and returns at most 150 candidates. Source file previews are limited to 240,000 characters.

A bare number uses the key `result`. Print `precision = 88`, `precision: 88%` or `{"precision":88}` on one line to name a result. Percentages use the same scale as reported. No conversion takes place. A repeated or ambiguous key cannot produce a match. Choose an exact value by default, `--digits 2` to round the output using ties to even, or `--tolerance 0.01` for an absolute difference. The CLI uses decimal arithmetic. It rejects numbers that cannot be represented exactly. The desktop editor sends decimal text to keep all supported digits. JSON clients may pass a decimal string for an expected value or tolerance. Read `expectedText`, `toleranceText`, `raw` and `rawDelta` when the client cannot represent a long decimal exactly.

For several outputs, provide a JSON array with `are plan STUDY --claims checks.json`. Replace the full comparison plan at once. The editor can also change the entry file.

```json
[
  {"key":"gap","expected":0.42,"digits":2,"locator":"Table 2","label":"Score gap","unit":"points"},
  {"key":"p_value","expected":0.031,"digits":3,"locator":"Table 2","label":"p-value"}
]
```

## Commands

| Command | Result |
| --- | --- |
| `version`, `doctor`, `help` | Version, runtime location, model availability and help |
| `examples`, `sample scores`, `sample debt`, `sample django` | List the supplied examples or add a copy to the active library |
| `demo scores`, `demo debt`, `demo django` | Run the selected prepared example end to end, including its predefined test. JSON returns the final attempt |
| `list`, `history [STUDY]` | Local studies and attempts |
| `source STUDY [--file PATH]`, `findings STUDY [--query TEXT]` | Preview extracted paper text, a package file or suggested numbers |
| `inspect STUDY [--run RUN]` | Study, selected attempt, preceding steps, history and candidate values |
| `run STUDY [--reuse]` | Run the original. With reuse, allow a separate second attempt using a matching active rule |
| `repair STUDY --run RUN` | Stage a separate copy with the single proposed change. The CLI does not install network packages |
| `sensitivity STUDY --run RUN --file PATH --mode MODE` | Change one CSV or TSV input. Use `drop-min` or `drop-max` with `--column NAME`, `drop-row --row 1`, or `replace --row 1 --column NAME --value VALUE` |
| `replay STUDY --run RUN` | Run the saved input recipe again. A new measurement can differ if the script uses random values |
| `report STUDY --run RUN --out PATH` | Save .html, .md or .json. Omit the destination for Markdown text |
| `learn STUDY --run RUN --approve` | Record human review of a successful path repair. Check the data identity yourself |
| `rules`, `activate RULE`, `disable RULE` | Review or change rule state. Activation needs two different reviewed datasets. Reuse requires an unambiguous local target and explicit opt-in |
| `models`, `configure offline`, `configure antigravity`, `configure gemini --prompt-key` | Check or save a provider. Use `--key-stdin` for redirected input or an environment secret on Linux |
| `context STUDY`, `ask STUDY --question TEXT`, `decide STUDY` | Preview shared evidence, ask about a run or request a next action. Add `--online` to use a configured model |
| `voice STUDY --online` | Start the [Gemini Live stream](providers.md). It requires a client for microphone and playback |
| `forget --approve`, `preferences` | Remove saved model settings or inspect desktop preferences |

Use the 16-character ID from a response for STUDY, RUN or RULE. `--run` defaults to the latest run when omitted. Each data-row index starts at 1 after the header. A tied minimum or maximum needs a specific row number. A data change on a copy supplies no new match verdict.

## Desktop and job protocol

Use `--json` for a single invocation or start `are serve` for repeated requests in a private child process. Exchange UTF-8 JSON, one object per line. Send a command string plus named arguments in camel case. The host selects a library when starting the process, then reads one response before sending another request. Voice uses its own process. The protocol can read local files and create reports with the user's privileges. Keep it private to trusted code. It has no HTTP listener or network authentication.

```json
{"command":"doctor"}
{"command":"sample","example":"django"}
{"command":"list"}
```

Use the returned study ID in subsequent requests.

```json
{"command":"run","study":"0123456789abcdef","timeout":15}
{"command":"inspect","study":"0123456789abcdef"}
{"command":"report","study":"0123456789abcdef","out":"review.json"}
```

A response includes `version` and either `ok: true` with `data`, or `ok: false` with an error code and message. Inspect `data.status` to determine what the evidence shows. A successfully processed request may still describe a blocked study.

| Single-command exit | Meaning |
| --- | --- |
| 0 | Request completed, calculation matched or sensitivity test completed |
| 1 | Input, permission, provider or engine error |
| 2 | The completed run differs from the reported value |
| 3 | The program could not complete |
| 4 | No configured comparison, missing output or ambiguous evidence |

If a difference cannot fit in the exact decimal range, the result needs review. Check the original units before rescaling any values.

A file hash helps identify changed inputs. It cannot certify the source or protect the library from someone who can edit the host files. Keep the original public release and your report. JSON retains exact decimal strings for observed values and differences alongside numeric fields. The independent checks cannot determine whether the supplied script is a sound analysis.
