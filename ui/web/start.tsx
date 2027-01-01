import { useEffect, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowRight20Regular,
  ArrowLeft16Regular,
  CheckmarkCircle20Filled,
  Dismiss20Regular,
  ArrowDownload20Regular,
  DataTrending20Regular,
  DocumentSearch20Regular,
} from "@fluentui/react-icons";
import { Intro, Top, Title, Materials, Spark, paperLink, correctionLink, type Status } from "./Study";
import "./study.css";
import "./review.css";

type Reading = { raw: string; rawDelta: string };
type Attempt = {
  id: string;
  readings: Reading[];
  inputHash: string;
  changedFileSha256: string;
  engineVersion: string;
  baselineSha256: string;
  studyId: string;
  execution: { stdout: string };
  status: string;
};
type Run = { baseline: Attempt; changed: Attempt; reports: Record<"html" | "json" | "md", string> };
type Analysis = {
  source: { paperHash: string; tableHash: string };
  proposal: {
    claim: string;
    endpoint: number;
    evidenceRow: number;
    country: string;
    test: string;
    caveat: string;
    rationale: string;
    model: string;
    requestId?: string;
    simulated?: boolean;
  };
  readAt: string;
};
type Busy = "reading" | "running" | null;
type Dlg = "guide" | "connect" | "evidence" | null;

async function api<T>(path: string, body?: object, signal?: AbortSignal): Promise<T> {
  const response = await fetch(
    "/api/" + path,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Adaptive": "review" },
          body: JSON.stringify(body),
          signal,
        }
      : { signal },
  );
  const reply = await response.json();
  if (!response.ok) throw Error(reply.error || "The server could not finish the request.");
  return reply;
}
function Dialog({ children, close, title }: { children: ReactNode; close: () => void; title: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      aria-labelledby="dialog-title"
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="dialog-body">
        <button className="close ghost" aria-label="Close dialog" onClick={close}>
          <Dismiss20Regular />
        </button>
        <h2 id="dialog-title">{title}</h2>
        {children}
      </div>
    </dialog>
  );
}
function Guide({ close }: { close: () => void }) {
  return (
    <Dialog close={close} title="Run your first replication">
      <ol className="guide">
        <li>
          <b>Read the paper.</b> Compare the mean and median for debt above 90% of GDP. Ask Gemini to read
          the PDF and the workbook extract, or review the case yourself.
        </li>
        <li>
          <b>Review the proposed test.</b> Inspect the highlighted rows. The 2013 workbook starts at a
          different value from the 2010 paper. Choose the last row that should count in its average.
        </li>
        <li>
          <b>Approve the run.</b> Adaptive runs the original and the change in separate copies. Try row 46
          and then row 47 to isolate the effect of one country.
        </li>
        <li>
          <b>Inspect the evidence.</b> Download the report before leaving. A match checks the selected
          arithmetic. It cannot establish what caused economic growth.
        </li>
      </ol>
      <button className="primary" onClick={close}>
        Got it
      </button>
    </Dialog>
  );
}
function Connection({
  status,
  close,
  read,
}: {
  status: Status;
  close: () => void;
  read: (key?: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <Dialog close={close} title={status.local ? "Connect Gemini" : "Gemini is unavailable"}>
      {status.local ? (
        <>
          <p>
            Use your own Gemini API key for this reading. The local server uses it once and does not save
            it.
          </p>
          <form
            autoComplete="off"
            onSubmit={(e) => {
              e.preventDefault();
              const k = input.current!.value.trim();
              input.current!.value = "";
              read(k);
            }}
          >
            <label htmlFor="credential">Gemini API key</label>
            <input
              type="password"
              id="credential"
              ref={input}
              required
              minLength={12}
              maxLength={300}
              autoComplete="off"
              spellCheck={false}
            />
            <p className="fine">
              The published PDF and 20 rows go to Google. Your provider’s usage limits and charges apply.{" "}
              <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">
                Get an API key
              </a>
            </p>
            <button className="primary">
              Read with Gemini <ArrowRight20Regular />
            </button>
          </form>
        </>
      ) : (
        <p>
          The host has not connected a Gemini account. You can still review the case manually and run the
          real CLI.
        </p>
      )}
    </Dialog>
  );
}
function ProposalLabel({ analysis }: { analysis: Analysis | null }) {
  return analysis ? (
    <div className="gem small">
      <Spark />
      Gemini{" "}
      <span className={analysis.proposal.simulated ? "sample" : "tag"}>
        {analysis.proposal.simulated ? "Simulated proposal" : "Paper analysis"}
      </span>
    </div>
  ) : (
    <div className="manual-title">
      <DocumentSearch20Regular /> Manual review
    </div>
  );
}
function Pending({ busy, cancel }: { busy: Busy; cancel: () => void }) {
  return (
    <div role="status" className="pending">
      <div className="pulse">
        {busy === "reading" ? <Spark /> : <img src="/adaptive.svg" alt="" width="39" />}
      </div>
      <h2>{busy === "reading" ? "Reading with Gemini" : "Running both calculations"}</h2>
      <p>
        {busy === "reading"
          ? "Checking the paper’s fingerprint and asking Gemini to compare Figure 2 with the workbook rows."
          : "Adaptive is checking the original, changing one setting on a copy and collecting the CLI reports."}
      </p>
      <button className="link manual" onClick={cancel}>
        Cancel
      </button>
    </div>
  );
}
function Review({
  analysis,
  endpoint,
  select,
  run,
  back,
}: {
  analysis: Analysis | null;
  endpoint: number;
  select: (v: number) => void;
  run: () => void;
  back: () => void;
}) {
  const p = analysis?.proposal;
  return (
    <>
      <ProposalLabel analysis={analysis} />
      <h2>Test the averaging range</h2>
      <div className="proposal">
        <a className="evidence-ref" href={paperLink} rel="noreferrer" target="_blank">
          Figure 2 · p. 575 ↗
        </a>
        <p>
          {p?.claim ??
            "Above 90% debt to GDP, the chart shows negative mean growth across 96 country-years."}
        </p>
        <div className="ref">Workbook · L51</div>
        <p>
          {p?.rationale ??
            "The original formula ends at row 44. The country table continues to row 49. Which of those rows contains a number?"}
        </p>
        {p && <p className="test-text">{p.test}</p>}
        <p className="caveat">
          {p?.caveat ??
            "The 2013 workbook includes a separate cleanup. Its starting value differs from the 2010 paper."}
        </p>
      </div>
      <fieldset className="picker">
        <legend>Last row to include{p && <small>Gemini suggests {p.endpoint}</small>}</legend>
        <div className="options">
          {[45, 46, 47, 48, 49].map((n) => (
            <button key={n} aria-pressed={n === endpoint} onClick={() => select(n)}>
              {n}
            </button>
          ))}
        </div>
      </fieldset>
      <div className="change">
        <code>L30:L44</code>
        <ArrowRight20Regular />
        <code>L30:L{endpoint}</code>
      </div>
      <button className="primary" onClick={run}>
        Approve and run <ArrowRight20Regular />
      </button>
      <button className="link manual" onClick={back}>
        <ArrowLeft16Regular /> Back to paper
      </button>
    </>
  );
}
const signed = (s: string) => (s[0] === "-" ? "−" + s.slice(1) : Number(s) > 0 ? "+" + s : s);
function save(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
function Results({
  data,
  endpoint,
  analysis,
  edit,
  inspect,
}: {
  data: Run;
  endpoint: number;
  analysis: Analysis | null;
  edit: () => void;
  inspect: () => void;
}) {
  const [a, b] = [data.baseline.readings, data.changed.readings];
  const delta = b[0].rawDelta,
    diff = Number(delta),
    reversed = Number(a[0].raw) < 0 && Number(b[0].raw) > 0;
  return (
    <>
      <div className="verified">
        <CheckmarkCircle20Filled /> Adaptive CLI · Baseline matched
      </div>
      <h2>{reversed ? "The mean changed sign" : diff ? "The mean changed" : "The mean stayed the same"}</h2>
      <div className="duo">
        {[a, b].map((readings, i) => (
          <div key={i}>
            <small>Rows 30–{i ? endpoint : 44}</small>
            <strong>{signed(readings[0].raw)}%</strong>
            <span>
              {readings[1].raw} countries · {readings[2].raw} country-years
            </span>
          </div>
        ))}
      </div>
      <div className="delta">
        <DataTrending20Regular />
        {signed(delta)} percentage points
      </div>
      <p>
        {diff
          ? "Belgium at row 47 adds a single country mean based on 25 years. The other restored cells contain no numeric growth value."
          : "The added rows contain no numeric means. Try row 47 to include Belgium."}
      </p>
      <p className="caveat">
        These are the 2013 workbook values. This test cannot determine whether high debt causes slower
        growth.
      </p>
      <div className="audit">
        <span>
          {analysis?.proposal.simulated
            ? "Simulated proposal"
            : analysis
              ? "Gemini proposal"
              : "Manual test"}
        </span>
        <span>Approved row {endpoint}</span>
      </div>
      <button className="primary" onClick={inspect}>
        Inspect evidence <ArrowRight20Regular />
      </button>
      <button className="link manual" onClick={edit}>
        Test another row
      </button>
    </>
  );
}
function Evidence({
  data,
  analysis,
  endpoint,
  close,
}: {
  data: Run;
  analysis: Analysis | null;
  endpoint: number;
  close: () => void;
}) {
  const { baseline: a, changed: b, reports } = data;
  const name = "Adaptive-L" + endpoint + "-" + b.id;
  return (
    <Dialog title="Evidence from the CLI" close={close}>
      <p>
        Adaptive {b.engineVersion} ran both calculations independently of Gemini. Download the evidence
        before closing this page.
      </p>
      <div className="downloads">
        {(["html", "json", "md"] as const).map((format, i) => (
          <button
            key={format}
            className="secondary"
            onClick={() =>
              save(
                name + "." + format,
                reports[format],
                ["text/html", "application/json", "text/markdown"][i],
              )
            }
          >
            <ArrowDownload20Regular />
            {["HTML", "JSON", "Markdown"][i]}
          </button>
        ))}
      </div>
      {analysis && (
        <button
          className="link"
          onClick={() =>
            save(
              name + "-proposal.json",
              JSON.stringify(
                { analysis, approvedEndpoint: endpoint, run: b.id, changedFileSha256: b.changedFileSha256 },
                null,
                2,
              ),
              "application/json",
            )
          }
        >
          <ArrowDownload20Regular /> Download proposal and selection
        </button>
      )}
      <details open>
        <summary>Program output</summary>
        <pre>{a.execution.stdout}</pre>
        <pre>{b.execution.stdout}</pre>
      </details>
      <details>
        <summary>Run IDs and SHA-256 hashes</summary>
        <dl>
          {[
            ["Baseline run", a.id],
            ["Changed run", b.id],
            ["Baseline input", a.inputHash],
            ["Changed input", b.inputHash],
            ["Edited range.csv", b.changedFileSha256],
            ["Baseline record", b.baselineSha256],
          ].map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      </details>
      {analysis && (
        <details>
          <summary>Proposal and sources</summary>
          <p>
            {analysis.proposal.simulated ? "Simulated response" : analysis.proposal.model} ·{" "}
            {analysis.readAt}
          </p>
          <p>{analysis.proposal.claim}</p>
          <p>{analysis.proposal.rationale}</p>
          <p>{analysis.proposal.test}</p>
          <p>
            Suggested row {analysis.proposal.endpoint}. Approved row {endpoint}.
          </p>
          <dl>
            <dt>Published PDF · SHA-256</dt>
            <dd>{analysis.source.paperHash}</dd>
            <dt>Workbook extract · SHA-256</dt>
            <dd>{analysis.source.tableHash}</dd>
          </dl>
        </details>
      )}
      <p className="fine">
        The CLI removes its temporary study after export. For a new run, use <code>are demo debt</code> for
        row 49 or choose another row here.{" "}
        <a href={correctionLink} target="_blank" rel="noreferrer">
          Authors’ correction
        </a>
      </p>
    </Dialog>
  );
}
function App() {
  const [status, setStatus] = useState<Status | null>(null);
  const [step, setStep] = useState(0);
  const [modal, show] = useState<Dlg>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [endpoint, setEndpoint] = useState(49);
  const [run, setRun] = useState<Run | null>(null);
  const [error, setError] = useState("");
  const active = useRef<AbortController | null>(null);
  const focus = useRef<HTMLElement>(null);
  const go = (s: number) => {
    setStep(s);
    setError("");
    requestAnimationFrame(() => focus.current?.focus({ preventScroll: true }));
    window.scrollTo(0, 0);
  };
  useEffect(() => {
    api<Status>("study")
      .then(setStatus)
      .catch(() => setError("The local service is unavailable. Restart it and reload this page."));
    return () => active.current?.abort();
  }, []);
  function cancel() {
    active.current?.abort();
    active.current = null;
    setBusy(null);
    setError("");
  }
  function reset() {
    cancel();
    setRun(null);
    setAnalysis(null);
    setEndpoint(49);
    go(0);
  }
  function manual() {
    setAnalysis(null);
    setEndpoint(49);
    go(1);
  }
  async function request(kind: Busy, key?: string) {
    if (!status || active.current) return;
    show(null);
    setError("");
    setBusy(kind);
    const controller = new AbortController();
    active.current = controller;
    const opts = controller.signal;
    try {
      if (kind === "reading") {
        const received = await api<Analysis>("read", { hash: status.hash, key }, opts);
        if (opts.aborted) return;
        setAnalysis(received);
        setEndpoint(received.proposal.endpoint);
        go(1);
      } else {
        const result = await api<Run>("run", { endpoint, approved: true }, opts);
        if (opts.aborted) return;
        setRun(result);
        go(2);
      }
    } catch (e) {
      if (!opts.aborted)
        setError(
          e instanceof Error && e.name !== "TypeError"
            ? e.message
            : "The connection stopped. Please retry.",
        );
    } finally {
      if (active.current === controller) {
        active.current = null;
        setBusy(null);
      }
    }
  }
  const close = () => show(null);
  return (
    <>
      <Top step={step} guide={() => show("guide")} reset={reset} />
      <main className="shell">
        <Title />
        <div className="layout">
          <Materials
            key={step === 0 ? "paper" : "workbook"}
            rows={status?.rows ?? []}
            endpoint={step === 0 ? 44 : endpoint}
            showBook={step !== 0}
          />
          <section
            className={"panel assistant stage" + step}
            ref={focus}
            aria-label="Review workspace"
            tabIndex={-1}
          >
            {error && <div role="alert">{error}</div>}
            {busy ? (
              <Pending busy={busy} cancel={cancel} />
            ) : step === 0 ? (
              <Intro
                status={status}
                read={() => (status?.gemini ? request("reading") : show("connect"))}
                manual={manual}
              />
            ) : step === 1 ? (
              <Review
                endpoint={endpoint}
                select={setEndpoint}
                analysis={analysis}
                run={() => request("running")}
                back={reset}
              />
            ) : (
              run && (
                <Results
                  data={run}
                  endpoint={endpoint}
                  analysis={analysis}
                  inspect={() => show("evidence")}
                  edit={() => {
                    setRun(null);
                    go(1);
                  }}
                />
              )
            )}
          </section>
        </div>
      </main>
      {modal === "guide" && <Guide close={close} />}
      {modal === "connect" && status && (
        <Connection status={status} close={close} read={(key) => request("reading", key)} />
      )}
      {modal === "evidence" && run && (
        <Evidence data={run} analysis={analysis} endpoint={endpoint} close={close} />
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
