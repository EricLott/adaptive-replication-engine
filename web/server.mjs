// A narrow browser service for two published studies. Never forward browser
// JSON to are serve. Both runtime adapters build their own requests.
import { createServer } from "node:http";
import { readFile, access } from "node:fs/promises";
import { resolve, join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { runComparison } from "./engine.mjs";
import { runStudy } from "./verify-study.mjs";
import { blindReview, reviewProtocol } from "./blind.mjs";
import { study, loadSource } from "./source.mjs";
import { coversClaim } from "./check-scope.mjs";
import { DEFAULT_MODEL, proposeTest } from "./gemini.mjs";
import { readPaper, readTable, paperHash, tableHash, paperUrl } from "./paper.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const publicFiles = new Map([
  ["/", ["index.html", "text/html"]],
  ["/app.js", ["app.js", "text/javascript"]],
  ["/app.css", ["app.css", "text/css"]],
  ["/adaptive.svg", ["adaptive.svg", "image/svg+xml"]],
  ["/app.js.LEGAL.txt", ["app.js.LEGAL.txt", "text/plain"]],
]);
const error = (status, message) => Object.assign(new Error(message), { status });
async function parse(req) {
  if (
    req.headers["content-type"]?.split(";")[0] !== "application/json" ||
    req.headers["x-adaptive"] !== "review"
  )
    throw error(415, "Use the Adaptive review page.");
  let len = 0;
  const chunks = [];
  for await (const chunk of req) {
    len += chunk.length;
    if (len > 2048) throw error(413, "The request is too large.");
    chunks.push(chunk);
  }
  try {
    const obj = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!obj || Array.isArray(obj) || typeof obj !== "object") throw new Error();
    return obj;
  } catch {
    throw error(400, "Invalid review request.");
  }
}
function int(value, name) {
  if (!Number.isInteger(+value) || +value < 1 || +value > 100000) throw Error("Check " + name);
  return Number(value);
}

export async function createLab({
  cli,
  hosted = false,
  key,
  model = DEFAULT_MODEL,
  paperFile,
  maxReads = 30,
  concurrent = 2,
  provider = proposeTest,
  reviewer = blindReview,
  localReader,
  verify = runStudy,
  sourceLoader = loadSource,
  sourceDirectory,
  compare = runComparison,
  loadPaper = readPaper,
  assets = join(here, "dist"),
}) {
  if (localReader && (hosted || typeof localReader !== "function"))
    throw Error("Antigravity requires a local server.");
  await access(cli);
  const { table, rows } = await readTable(cli);
  const parallel = int(concurrent, "ARE_CONCURRENCY");
  const budget = int(maxReads, "ARE_MAX_READS_PER_HOUR");
  let busy = 0;
  let paper;
  let article;
  const reads = [];
  const staticAssets = new Map();
  for (const [path, [name, type]] of publicFiles) {
    try {
      staticAssets.set(path, { type, data: await readFile(join(assets, name)) });
    } catch (e) {
      if (!name.endsWith(".txt")) throw e;
    }
  }
  const server = createServer(async (req, res) => {
    const { method, url, headers } = req;
    const controller = new AbortController();
    res.on("close", () => {
      if (!res.writableEnded) controller.abort();
    });
    const signal = controller.signal;
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Content-Type-Options", "nosniff");
    // Fluent icons attach empty style tags before setting CSSOM rules. Permit that hash only.
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; connect-src 'self'; img-src 'self' data:; script-src 'self'; style-src 'self' 'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='",
    );
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    const send = (status, body) => {
      if (res.destroyed || res.writableEnded) return;
      res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify(body));
    };
    try {
      const localHosts = ["127.0.0.1:" + req.socket.localPort, "localhost:" + req.socket.localPort];
      if (!hosted && !localHosts.includes(headers.host))
        throw error(403, "Use the local Adaptive address.");
      if (method === "GET") {
        if (url === "/healthz") return send(200, { ok: true });
        if (url === "/api/audit") return send(200, {
          hash: study.hash, local: !hosted, gemini: !!key, ...(localReader && { antigravity: true }),
        });
        if (url === "/api/audit/protocol") return send(200, reviewProtocol());
        if (url === "/api/study")
          return send(200, {
            rows,
            local: !hosted,
            engine: true,
            gemini: !!key,
            model,
            hash: paperHash,
            paperUrl,
            tableHash,
          });
        const file = staticAssets.get(url);
        if (!file) throw error(404, "Page not found.");
        res.writeHead(200, { "Content-Type": file.type + "; charset=utf-8" });
        return res.end(file.data);
      }
      if (method !== "POST" || !["/api/read", "/api/run", "/api/audit/read", "/api/audit/run"].includes(url))
        throw error(404, "Page not found.");
      if (
        headers.origin !== (hosted ? "https://" : "http://") + headers.host ||
        (headers["sec-fetch-site"] && headers["sec-fetch-site"] !== "same-origin")
      )
        throw error(403, "Use the same site for this request.");
      const data = await parse(req);
      if (busy >= parallel) throw error(429, "The lab is busy. Try again in a moment.");
      busy++;
      try {
        if (url === "/api/audit/run") {
          if (Object.keys(data).length !== 2 || data.approved !== true || data.hash !== study.hash)
            throw error(400, "Confirm the study and approve the independent check.");
          try {
            return send(200, await verify({ cli, signal }));
          } catch {
            throw error(502, "Adaptive could not verify and replay the calculation. No result was accepted.");
          }
        }
        if (url === "/api/read" || url === "/api/audit/read") {
          const blind = url === "/api/audit/read";
          const viaCli = blind && !!localReader && data.provider === "antigravity";
          const allowed = viaCli ? ["hash", "provider"] : !hosted && !key ? ["hash", "key"] : ["hash"];
          if (Object.keys(data).some((k) => !allowed.includes(k)) || data.hash !== (blind ? study.hash : paperHash))
            throw error(400, "Confirm the published paper before requesting analysis.");
          const credential = key || (!hosted && data.key);
          if (!viaCli && (typeof credential !== "string" || !/^[\x21-\x7E]{12,300}$/.test(credential)))
            throw error(
              503,
              hosted
                ? "Gemini is unavailable on this server."
                : "Connect a valid Gemini API key to read the paper.",
            );
          const now = Date.now();
          while (reads.length && reads[0] <= now - 3600000) reads.shift();
          if (reads.length >= budget)
            throw error(429, "The Gemini request limit has been reached for this hour.");
          try {
            if (blind) article ??= await sourceLoader({ directory: sourceDirectory, signal });
            else paper ??= await loadPaper({ file: paperFile, signal });
          } catch {
            throw error(
              503,
              blind ? "The published study files could not be verified. No request was sent to Gemini." :
                "The published PDF is unavailable or its checksum changed. No request was sent to Gemini.",
            );
          }
          signal.throwIfAborted();
          if (reads.length >= budget)
            throw error(429, "The Gemini request limit has been reached for this hour.");
          reads.push(Date.now());
          try {
            if (blind) {
              const proposal = viaCli
                ? await localReader({ source: article, signal })
                : await reviewer({ source: article, key: credential, signal });
              const checkAvailable = proposal.supported === true && article.paper.includes(proposal.claim) &&
                article.code.includes(proposal.codeQuote) && coversClaim(proposal.claim);
              return send(200, {
                ...proposal, checkAvailable, provider: viaCli ? "Antigravity CLI" : "Gemini API",
                readAt: new Date().toISOString(),
                sourceHash: study.hash, codeHash: study.codeHash,
              });
            }
            const proposal = await provider({ pdf: paper, table, key: credential, model, signal });
            return send(200, {
              proposal,
              source: { paperUrl, paperHash, tableHash },
              readAt: new Date().toISOString(),
            });
          } catch (e) {
            if (
              /^(model_(auth|quota|timeout|cancelled|request|http|response)|source_mismatch|proposal_invalid)$/.test(
                e?.code,
              )
            )
              return send(e.code === "model_quota" ? 429 : 502, { error: e.message, code: e.code });
            if (viaCli) throw error(502, "Antigravity could not complete the reading. Check the CLI sign-in and quota.");
            throw error(502, "Gemini could not complete the reading. No comparison was run.");
          }
        }
        if (
          Object.keys(data).length !== 2 ||
          data.approved !== true ||
          !Number.isInteger(data.endpoint) ||
          data.endpoint < 45 ||
          data.endpoint > 49
        )
          throw error(400, "Approve a last row between 45 and 49.");
        try {
          const result = await compare({ cli, endpoint: data.endpoint, signal });
          return send(200, result);
        } catch {
          throw error(
            502,
            "Adaptive could not verify both calculations. No result was accepted. Check the installed CLI and retry.",
          );
        }
      } finally {
        busy--;
      }
    } catch (e) {
      if (signal.aborted) return;
      if (e.status) return send(e.status, { error: e.message });
      send(500, { error: "The request stopped. Please retry." });
    }
  });
  server.requestTimeout = 15000;
  server.headersTimeout = 10000;
  return server;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const env = process.env;
  const hosted = env.ARE_HOSTED === "1";
  const port = int(env.PORT || 4327, "PORT");
  const cli = resolve(env.ARE_CLI || join(here, "..", ".build", "windows-review-011", "are.exe"));
  const host = hosted ? "0.0.0.0" : "127.0.0.1";
  try {
    const lab = await createLab({
      cli,
      hosted,
      key: env.GEMINI_API_KEY || env.GOOGLE_API_KEY,
      localReader: !hosted && env.ARE_ANTIGRAVITY === "1"
        ? (await import("./capture-review.mjs")).antigravityReview : undefined,
      model: env.ARE_GEMINI_MODEL || DEFAULT_MODEL,
      paperFile: env.ARE_PAPER_PDF,
      sourceDirectory: env.ARE_SOURCE_DIR,
      maxReads: env.ARE_MAX_READS_PER_HOUR,
      concurrent: env.ARE_CONCURRENCY,
    });
    lab.on("error", () => {
      console.error("Unable to start the browser lab. Check PORT.");
      process.exitCode = 1;
    });
    lab.listen(port, host, () => console.log("Adaptive lab listening on http://" + host + ":" + port));
  } catch {
    console.error("Check the 0.1.1 ARE_CLI path, browser build and server limits. See web/README.md.");
    process.exitCode = 1;
  }
}
