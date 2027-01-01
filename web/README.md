# Adaptive browser lab

Open [the local browser lab](http://127.0.0.1:4327) while the service is running. Use **Read with Gemini** for a live proposal or **Review manually** for an offline calculation. A manual run uses the same real CLI and does not count as a Gemini call.

The browser lab supports **Growth in a Time of Debt** and one comparison on the authors’ 2013 workbook. It accepts no other papers, arbitrary code or file paths.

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
4. Select **Read with Gemini**. The service retrieves the exact [published PDF](https://carmenreinhart.com/wp-content/uploads/2020/02/growth_in_time_debt_aer.pdf#page=3) and checks its SHA-256. A trusted operator can supply the identical PDF with `ARE_PAPER_PDF` if the author’s site is unavailable. The full paper and 20-row extract go to Google. Provider terms, usage limits and charges apply.
5. Check the proposed claim, row evidence and test. Choose the suggested endpoint or override it. Select **Approve and run**. Open **Inspect evidence** to download the report and, after a model reading, the separate proposal and reviewer selection.

## What the system verifies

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
node --test --test-concurrency=1 web/engine.test.mjs web/gemini.test.mjs web/server.test.mjs
```

The tests use offline HTTP responses for Gemini. The production client uses [document input](https://ai.google.dev/gemini-api/docs/document-processing) and [structured responses](https://ai.google.dev/gemini-api/docs/structured-output). A successful live reading should show a proposed range and cited rows. Save the proposal, check the request against provider usage and verify that rejecting the proposal leaves the CLI idle. Failed calls must stay visible. Never record credentials for a demo.

See [hosting and verification](hosting.md) for the separate Linux build context. The local session has no public URL.
