# Host the Adaptive browser demo

## Public demonstration

[GitHub Pages](https://ericlott.github.io/adaptive-replication-engine/) serves the recorded review, a browser calculation and an archived CLI receipt. It has no server, API credentials or live model calls. To build it from the project root, run `npm ci --prefix ui` and `node ui/build-web.mjs --pages`. Check the five assets in `.build/pages-dist` against the expected HTML, JavaScript, license, CSS and SVG files. The published `gh-pages` branch contains those files and an empty `.nojekyll`. Keep the server build separate.

## Prepare the live server

Use PowerShell 7.4 or newer from the project root. The browser build uses Node 22 and the existing dependencies in `ui/node_modules`. The [Linux archive](../artifacts/adaptive-replication-engine-0.1.1-linux-x64.tar.gz) must be available under `artifacts`.

1. Build the browser files and create a fresh Docker build directory.

   ```powershell
   node ./ui/build-web.mjs
   if ($LASTEXITCODE -ne 0) { throw 'Browser build failed.' }
   $context = ./web/prepare-cloud.ps1
   Get-ChildItem -LiteralPath $context -Recurse -File
   ```

2. Check the directory. It contains the Dockerfile, the checked Linux archive, the listed server modules, the study metadata, the aggregate verification files and the compiled browser files. The JavaScript license file is included when present. Only this directory belongs in the build context. Keep credentials, source papers, participant data and local libraries out of the build.

3. On a Docker build host with access to the base image and Debian package repositories, build the Linux x64 image.

   ```powershell
   docker build --platform linux/amd64 --tag adaptive-browser:0.1.1 $context
   ```

The build checks the archive hash and retains the CLI notices and licenses. The unprivileged `node` account runs both studies. The debt comparison must change by **+0.3236 percentage points** at row 49. The prediction study must score 2,025 correct predictions out of 3,013 attempts and return separate execution and replay IDs. These checks use no Gemini key.

## Runtime settings

| Setting | Value |
| --- | --- |
| `ARE_HOSTED` | The image sets `1`. The HTTP server binds to all interfaces. Hosted review requests require a matching HTTPS origin. |
| `PORT` | Defaults to `8080`. The hosting platform can supply its own port. |
| `ARE_CLI` | The image sets `/opt/adaptive/are`. The binary includes .NET, Wasmtime and a WASI Python runtime. |
| `GEMINI_API_KEY` | Inject a server-side secret at runtime. Keep it out of Docker build arguments, source files, browser code and logs. The CLI child receives a separate environment. |
| `ARE_CONCURRENCY` and `ARE_MAX_READS_PER_HOUR` | The server defaults to two active jobs and 30 Gemini requests per rolling hour per process. A restart resets the counters. |

Terminate HTTPS at the hosting platform and preserve the public host header. Provide a writable temporary directory for each worker and allow child processes. Allow outbound HTTPS to the [PMC archive](https://pmc-oa-opendata.s3.amazonaws.com/PMC4911116.1/PMC4911116.1.xml), the [debt paper publisher](https://carmenreinhart.com/wp-content/uploads/2020/02/growth_in_time_debt_aer.pdf) and the Gemini API. The server checks source digests before sending a paper to Gemini. Allow time for model inference, CLI execution and cleanup.

Keep the service private until the owner approves the target, spending limit and public access. Configure provider quotas, a platform instance limit and request limits across instances. Per-process counters alone cannot limit total spend.

## Verify a candidate deployment

1. Check `GET /healthz`, `GET /api/audit` and `GET /api/audit/protocol`. Request a fresh blind reading and verify the exact quotes or abstention. Confirm the interaction in provider usage records. Run the verification and check the exported replay IDs. For the separate debt example open `GET /api/study` and check for 20 rows, `local: false` and `gemini: true`. The flag only indicates key configuration.
2. Open the HTTPS URL in a clean browser. Request a new paper review. Check the proposal against Figure 2 and confirm a real request in provider usage records. Test a failure separately. A failed read must not appear as a live proposal.
3. Approve row 46 and compare it with row 47. The first change should be zero. The second should be +0.3236 percentage points. Download the evidence and confirm that each comparison has a distinct study ID.

For local HTTP development, run the [browser server](server.mjs) with hosted mode off. A plain HTTP Docker port forward can check health, but it cannot complete the hosted HTTPS workflow.
