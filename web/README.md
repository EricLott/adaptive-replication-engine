# Adaptive browser lab

[Open the public demo](https://ericlott.github.io/adaptive-replication-engine/). Choose **View recorded Gemini review**, inspect the two citations and select **Run independent check**. Use **Inspect evidence** for the browser report, JSON export and archived CLI identifiers. The GitHub Pages build has no backend. It can recalculate the measures and check the receipt without a key.

## How the blind review works

1. [The source loader](source.mjs) verifies the [PLOS ONE article by Mascret et al.](https://doi.org/10.1371/journal.pone.0157215) and the original R file against [fixed digests](study.json). It extracts the title, abstract, body, table text and captions. Figures are represented by their captions. The model receives the paper text, the full program and the CSV headers and row count. No individual observations are sent.
2. [The reviewer](blind.mjs) asks Gemini for a material concern, a quote from each source, a proposed check and a competing explanation. It can abstain. The prompt and schema do not name a suspected issue, a particular function or a target number. The first reading receives no verifier output or prior review. The study itself was selected after a separate data investigation. A blind reading here means that the answer was withheld from the prompt. It cannot rule out knowledge from training.
3. The [recorded reading](recording.json) was obtained from Gemini Helium through the local Antigravity CLI on 1 January 2027. The [capture command](capture-review.mjs) uses a fresh directory, restricted tools and the same instructions and source material. It preserves the first structured response. The model follows a transposed caption for the data filename. The lab identifies the CSV as S2 and the program as S3 from the actual contents.
4. After reading, the server checks both citations and tests whether the cited claim is in scope. A different concern or an abstention stays visible and can only lead to a separate manual check. The [verification program](replication/README.md) uses fixed source data and a reviewed calculation. No model text or browser code enters the CLI. Independent fitting takes place offline. The browser and CLI recompute the scores from aggregate counts and probability sums.

The original sources are credited to Nicolas Mascret and colleagues, 2016, under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The lab adds the review, independently computed aggregates and a reproducible verification. Its scope is one published claim. Historical novelty and the authors' original execution history remain unresolved.

## Run locally

Use Node.js 22.15 or later and Adaptive CLI 0.1.1 with its complete application folder. Use commands from the project root. The Windows launcher uses PowerShell 7.4 or later.

1. If building from source, install the locked frontend packages and compile the browser interface.

   ```powershell
   npm ci --prefix ui
   node ui/build-web.mjs
   ```

2. Start the Windows server. The launcher checks the local build and the default Windows installation. Use `-Cli` to specify another complete installation.

   ```powershell
   ./web/Start-Local.ps1
   ```

   On Linux, extract the CLI archive on a native Linux filesystem. Set `ARE_CLI` to its absolute executable path and run `node web/server.mjs`. The default local address is `127.0.0.1:4327`. Use Ctrl+C to stop the foreground process.

3. Open the lab. For a real reading, provide a Gemini key in the local dialog or set `GEMINI_API_KEY` in the server process environment before launch. A local key entered in the dialog applies to one request. The service does not save it. The deployed configuration disables key entry. Keep the key out of code, shared links and logs. See [Gemini key management](https://ai.google.dev/gemini-api/docs/api-key).
4. Select **View recorded Gemini review** for a local verification without a key, or follow the steps below for a fresh reading. If you keep a local key in an ignored `.env` file, set `ARE_CLI` to the executable path and use `node --env-file=.env web/server.mjs` from the project root.

## Read live through local Antigravity

With the authenticated Antigravity CLI on your path, run `./web/Start-Local.ps1 -Antigravity` or start the local Node server with `ARE_ANTIGRAVITY=1`. Select **Read with Gemini**. This consumes your Antigravity Gemini allowance. The CLI receives the public paper, analysis script and data structure in a fresh directory with tools disabled. The server checks the exact quotes before offering verification. You can also select the recording separately. Failures never trigger another provider.

This option applies to the prediction study on localhost only. The hosted build omits the Antigravity adapter. An Antigravity reading does not demonstrate a live call to the Gemini developer API.

## Get a fresh blind reading

With the server running, open [the browser lab](http://127.0.0.1:4327). Select **Read with Gemini** when a server key is configured, or **Use a key for a new Gemini reading** on localhost. No key entry is offered on a public host. Each request starts a new interaction. A failed request is visible and never replaced with a recording. Provider quota and charges can apply.

1. Inspect `GET /api/audit/protocol` to see the unfilled instructions and schema. The server retrieves only the fixed study files. If the archive is unavailable, set `ARE_SOURCE_DIR` to a local directory containing the unchanged `PMC4911116.1.xml` and `pone.0157215.s003.R`.
2. Approve the supported check, or reject it. Save the review and result together. The server compares a fresh CLI run with a second replay. The JSON distinguishes live results, archived reviews, rejected suggestions and manual checks.
3. For an alternative direct local reading with an authenticated Antigravity installation, run `node web/capture-review.mjs .build/reading.json` from the repository root. Choose a new output filename each time. This does not verify Gemini API access. Never put a model key in a browser bundle, a commit or a screenshot.

## Debt study on the server

Select **Explore the debt study** and **Read with Gemini**. The service verifies the [published PDF](https://carmenreinhart.com/wp-content/uploads/2020/02/growth_in_time_debt_aer.pdf#page=3) by SHA-256. A trusted operator can supply the identical PDF with `ARE_PAPER_PDF`. Google receives the paper and the 20-row extract. Review the range and select **Approve and run**.

| Stage | Source of the decision |
| --- | --- |
| Paper | Gemini reads the six-page PDF and the 20-row country extract. The server checks the citation, sign, group size, proposed ranges and numeric row against this case. |
| Test | Gemini chooses full coverage or the first omitted numeric country. The reviewer can select any endpoint from 45 to 49. A rejected recommendation cannot start a comparison. |
| Execution | The server opens a fresh private CLI library. It runs the baseline, changes one value in a copy of `range.csv` and asks the CLI to inspect and export both attempts. No model output is used as code, a target number or a verdict. |
| Evidence | The CLI supplies the values, difference and hashes. The browser offers the original HTML, JSON and Markdown reports. The temporary library is removed after each job. Save reports before leaving. |

The paper’s Figure 2 reports a negative average in the highest debt group. The [authors’ correction](https://carmenreinhart.com/wp-content/uploads/2020/02/36_data.pdf#page=8) separates an earlier cleanup from the range edit. The browser tests the latter. The original formula in the workbook uses seven numeric means and 71 country-years. Extending through row 46 changes nothing. Row 47 adds Belgium, taking the estimate from −0.0222% to +0.3014%. Row 49 yields the same result. Use the [independent checker](../examples/debt/README.md) to trace the values to the published workbook.

The CLI report’s replay command applies only in its original library. Browser jobs discard that library. Choose the same endpoint to rerun the case. For a persistent library, use the installed command line. A fresh run gets new IDs.

## Test the service

After building the UI, set `ARE_CLI` to a complete installation for the real worker checks.

```powershell
$env:ARE_CLI = (Resolve-Path .build/windows-review-011/are.exe).Path
node --test --test-concurrency=1 web/*.test.mjs
```

The tests use offline HTTP responses for Gemini. The production client uses [document input](https://ai.google.dev/gemini-api/docs/document-processing) and [structured responses](https://ai.google.dev/gemini-api/docs/structured-output). A successful live reading should show a proposed range and cited rows. Save the proposal, check the request against provider usage and verify that rejecting the proposal leaves the CLI idle. Failed calls must stay visible. Never record credentials for a demo.

Set `ARE_TEST_PUBLIC_SOURCE=1` to verify the saved citations and input digest against the public archive. This check makes no Gemini API request. See [hosting and verification](hosting.md) for the server build and public release checks.
