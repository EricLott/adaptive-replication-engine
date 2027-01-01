import { spawn, execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { createInterface } from "node:readline";

const windows = process.platform === "win32";
const validId = (s) => typeof s === "string" && /^[a-f0-9]{16}$/.test(s);
const digest = (s) => typeof s === "string" && /^[a-f0-9]{64}$/.test(s);
const metrics = ["mean_growth", "countries", "country_years"];

function requireEvidence(ok) {
  if (!ok) throw new Error("Adaptive could not verify the saved evidence.");
}

function checkRun(run, study, status) {
  requireEvidence(
    validId(run?.id) &&
      run.studyId === study &&
      run.status === status &&
      run.entry === "check_range.py" &&
      run.execution?.exitCode === 0 &&
      run.execution.limited === false &&
      digest(run.snapshot) &&
      digest(run.inputHash) &&
      Array.isArray(run.readings) &&
      run.readings.length === metrics.length &&
      run.readings.every(
        (r, i) =>
          r?.key === metrics[i] &&
          Number.isFinite(r.observed) &&
          run.values?.[r.key] === r.observed &&
          Number.isFinite(r.difference) &&
          typeof r.raw === "string" &&
          typeof r.rawDelta === "string",
      ),
  );
}

export function startEngine(cli, home, signal) {
  // No server credentials, user profile, CLI settings or model arguments cross this boundary.
  const env = { ARE_HOME: home, HOME: home, TMPDIR: home, TEMP: home, TMP: home };
  if (windows) {
    env.SystemRoot = process.env.SystemRoot;
    env.WINDIR = process.env.WINDIR;
  }
  const child = spawn(cli, ["serve"], {
    env,
    cwd: home,
    windowsHide: true,
    detached: !windows,
    stdio: ["pipe", "pipe", "ignore"],
  });
  const closed = new Promise((done) => child.once("close", done));
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  const replies = lines[Symbol.asyncIterator]();
  const interrupt = () => lines.close();
  child.once("error", interrupt);
  child.stdin.on("error", interrupt);
  lines.on("error", interrupt);
  signal.addEventListener("abort", interrupt, { once: true });

  async function request(command, fields = {}) {
    signal.throwIfAborted();
    child.stdin.write(JSON.stringify({ command, ...fields }) + "\n");
    const line = await replies.next();
    signal.throwIfAborted();
    if (line.done) throw new Error("Adaptive stopped before the check finished.");
    const reply = JSON.parse(line.value);
    if (reply?.ok !== true || !reply.data) throw new Error("Adaptive could not complete the check.");
    return reply.data;
  }

  async function close() {
    signal.removeEventListener("abort", interrupt);
    child.stdin.end(); // Normal EOF lets the CLI dispose of its Python worker.
    const force = setTimeout(() => {
      if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
      if (windows) {
        execFile(
          join(env.SystemRoot, "System32", "taskkill.exe"),
          ["/PID", String(child.pid), "/T", "/F"],
          { env, windowsHide: true, timeout: 3000 },
          (error) => {
            if (error && child.exitCode === null && child.signalCode === null) child.kill();
          },
        );
      } else {
        // The CLI owns its own process group on Linux, including the WASI worker.
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch {
          if (child.exitCode === null && child.signalCode === null) child.kill();
        }
      }
    }, 1500);
    await closed;
    clearTimeout(force);
    lines.close();
  }
  return { request, close };
}

/** Only the approved endpoint can originate in the browser. The server supplies the CLI path. */
export async function runComparison({ cli, endpoint, signal }) {
  if (!Number.isInteger(endpoint) || endpoint < 45 || endpoint > 49)
    throw new RangeError("Choose a last row from 45 through 49.");
  if (typeof cli !== "string" || !isAbsolute(cli))
    throw new Error("Configure the absolute path to the Adaptive CLI.");
  const deadline = AbortSignal.timeout(80_000);
  const active = signal ? AbortSignal.any([signal, deadline]) : deadline;
  active.throwIfAborted();
  const home = await mkdtemp(join(resolve(tmpdir()), "are-comparison-"));
  let engine;
  try {
    active.throwIfAborted();
    engine = startEngine(cli, home, active);
    const { request } = engine;
    const sample = await request("sample", { example: "debt" });
    const study = sample.id;
    requireEvidence(validId(study) && sample.example === "debt" && sample.entry === "check_range.py");
    const original = await request("run", { study });
    if (original.status !== "matched") throw new Error("The original run did not match. The test stopped.");
    checkRun(original, study, "matched");
    const test = {
      file: "range.csv",
      mode: "replace",
      column: "last_row",
      row: 1,
      value: String(endpoint),
    };
    const result = await request("sensitivity", { study, run: original.id, test });
    checkRun(result, study, "sensitivity");
    const selected = { study, run: result.id };
    const { trace } = await request("inspect", selected);
    requireEvidence(Array.isArray(trace) && trace.length === 2);
    const [baseline, changed] = trace;
    checkRun(baseline, study, "matched");
    checkRun(changed, study, "sensitivity");
    requireEvidence(
      baseline.id === original.id &&
        changed.id === result.id &&
        changed.parent === baseline.id &&
        baseline.kind === "original" &&
        changed.kind === "sensitivity" &&
        baseline.snapshot === sample.snapshot &&
        changed.snapshot === baseline.snapshot &&
        digest(changed.changedFileSha256) &&
        digest(changed.baselineSha256) &&
        Object.entries(test).every(([key, value]) => changed.variation?.[key] === value),
    );

    const reports = {};
    for (const format of ["html", "md", "json"]) {
      const out = join(home, "evidence." + format);
      const info = await request("report", { ...selected, out });
      const bytes = await readFile(out, { signal: active });
      requireEvidence(
        bytes.length === info.bytes && createHash("sha256").update(bytes).digest("hex") === info.sha256,
      );
      reports[format] = bytes.toString("utf8");
    }
    return { baseline, changed, reports };
  } finally {
    try {
      await engine?.close();
    } finally {
      // home is always the freshly allocated directory, never a request field.
      await rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  }
}
