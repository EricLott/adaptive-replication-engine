# Host the Adaptive browser demo

## Prepare a local build

Use PowerShell 7.4 or newer from the project root. The browser build uses Node 22 and the existing dependencies in `ui/node_modules`. The [Linux archive](../artifacts/adaptive-replication-engine-0.1.1-linux-x64.tar.gz) must be available under `artifacts`.

1. Build the browser files and create a fresh Docker build directory.

   ```powershell
   node ./ui/build-web.mjs
   if ($LASTEXITCODE -ne 0) { throw 'Browser build failed.' }
   $context = ./web/prepare-cloud.ps1
   Get-ChildItem -LiteralPath $context -Recurse -File
   ```

2. Check the directory. It contains the Dockerfile, the checked Linux archive, four server modules and the compiled browser files. The JavaScript license file is included when present. Only this directory belongs in the build context. The project library, tests, credentials, source PDFs and development profiles stay out of it.

3. On a Docker build host with access to the base image and Debian package repositories, build the Linux x64 image.

   ```powershell
   docker build --platform linux/amd64 --tag adaptive-browser:0.1.1 $context
   ```

The image build checks the archive hash, retains the CLI notices and licenses, and includes only the debt example. The final process runs as the unprivileged `node` account. A build check opens the source table and runs the actual CLI through the Node adapter. The change at row 49 must equal **+0.3236 percentage points**. This check uses no Gemini key.

## Runtime settings

| Setting | Value |
| --- | --- |
| `ARE_HOSTED` | The image sets `1`. The HTTP server binds to all interfaces. Hosted review requests require a matching HTTPS origin. |
| `PORT` | Defaults to `8080`. The hosting platform can supply its own port. |
| `ARE_CLI` | The image sets `/opt/adaptive/are`. The binary includes .NET, Wasmtime and a WASI Python runtime. |
| `GEMINI_API_KEY` | Inject a server-side secret at runtime. Keep it out of Docker build arguments, source files, browser code and logs. The CLI child receives a separate environment. |
| `ARE_CONCURRENCY` and `ARE_MAX_READS_PER_HOUR` | The server defaults to two active jobs and 30 Gemini requests per rolling hour per process. A restart resets the counters. |

Terminate HTTPS at the hosting platform and preserve the public host header. Provide a writable temporary directory for each worker and allow child processes. Allow outbound HTTPS to the [paper publisher](https://carmenreinhart.com/wp-content/uploads/2020/02/growth_in_time_debt_aer.pdf) and the Gemini API. The server fetches the paper on demand and checks its digest before sending it to Gemini. A CLI comparison has an 80-second deadline. Allow extra time for the response and cleanup.

Keep the service private until the owner approves the target, spending limit and public access. Configure provider quotas, a platform instance limit and request limits across instances. Per-process counters alone cannot limit total spend.

## Verify a candidate deployment

1. Check `GET /healthz` for a successful response. Open `GET /api/study` and check for 20 rows, `local: false` and `gemini: true`. The flag means a key is configured. It cannot prove a successful Gemini call.
2. Open the HTTPS URL in a clean browser. Request a new paper review. Check the proposal against Figure 2 and confirm a real request in provider usage records. Test a failure separately. A failed read must not appear as a live proposal.
3. Approve row 46 and compare it with row 47. The first change should be zero. The second should be +0.3236 percentage points. Download the evidence and confirm that each comparison has a distinct study ID.

For local HTTP development, run the [browser server](server.mjs) with hosted mode off. A plain HTTP Docker port forward can check health, but it cannot complete the hosted HTTPS workflow.
