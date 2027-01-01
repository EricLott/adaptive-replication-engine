import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowCounterclockwise20Regular,
  ArrowDownload20Regular,
  ArrowLeft16Regular,
  ArrowRight20Regular,
  ArrowUpRight20Regular,
  Checkmark16Regular,
  Code20Regular,
  DocumentText20Regular,
  Info20Regular,
  ShieldCheckmark20Regular,
  Table20Regular,
} from "@fluentui/react-icons";
import { Spark } from "./Study";
import { Dialog, save } from "./shared";
import { getStudy, readStudy, verifyStudy, type Study, type Proposal, type Result } from "./audit-client";
import "./audit.css";

const repo = "https://github.com/EricLott/adaptive-replication-engine";
const setup = repo + "/blob/main/web/README.md";
const instructions = repo + "/blob/main/web/blind.mjs";
const pct = (v: number) => (100 * v).toFixed(2) + "%";
const count = (v: number) => v.toLocaleString("en-US");
type Mode = "intro" | "manual" | "proposal";
type Modal = "guide" | "key" | "proof" | null;

function External({
  href,
  children,
  className,
}: {
  href: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <a href={href} className={className} target="_blank" rel="noreferrer">
      {children}
      <ArrowUpRight20Regular />
    </a>
  );
}

function StudyCard({ study }: { study: Study }) {
  return (
    <section className="study-sheet" aria-label="Study materials">
      <div className="folio">
        <svg viewBox="0 0 560 130" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          {Array.from({ length: 37 }, (_, i) => (
            <path
              key={i}
              d={`M 60 ${240 - i * 3} C 180 ${170 - i * 5} 245 ${210 - i * 7} 320 ${92 - i * 2} S 472 ${-90 + i * 7} 596 ${2 + i * 4}`}
            />
          ))}
        </svg>
        <span>PLOS ONE</span>
        <small>Research article &nbsp; / &nbsp; {study.year}</small>
      </div>
      <div className="paper-heading">
        <h2>{study.title}</h2>
        <p>
          Mascret et al. &nbsp; · &nbsp; <span>DOI {study.doi}</span>
        </p>
      </div>
      <div className="research-files">
        <External href={study.source}>
          <DocumentText20Regular />
          <span>Published paper</span>
          <small>Full text</small>
        </External>
        <External href={study.data}>
          <Table20Regular />
          <span>Trial data</span>
          <small>{count(study.rows)} rows · CSV</small>
        </External>
        <External href={study.code}>
          <Code20Regular />
          <span>Analysis code</span>
          <small>R script</small>
        </External>
      </div>
    </section>
  );
}

function Help({ close, study }: { close: () => void; study?: Study }) {
  return (
    <Dialog title="Your first review" close={close}>
      <ol className="guide">
        <li>
          <b>Open the sources.</b> Read the article, check the data fields and inspect the authors’ script.
        </li>
        <li>
          <b>Choose a review.</b>{" "}
          {study?.recorded && !study.gemini && !study.antigravity
            ? "Inspect a recorded Gemini reading or review the study yourself. Opening the recording does not send a new model request."
            : study?.gemini || study?.local
              ? "Gemini can propose a concern or decline to flag one. The prompt gives it no suspected issue. You can also skip Gemini."
              : "This edition lets you check the study without a model. Use the setup guide for a live Gemini reading."}
        </li>
        <li>
          <b>Approve the check.</b> The lab runs a fixed calculation. A model cannot change it. A proposal
          about a different part of the study needs its own test.
        </li>
        <li>
          <b>Inspect the evidence.</b> Compare the values and save the report before you leave. A single
          check covers only one claim.
        </li>
      </ol>
      <button className="primary" onClick={close}>
        Start reviewing
      </button>
    </Dialog>
  );
}

function Connect({ close, read }: { close: () => void; read: (key: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <Dialog title="Use Gemini for one reading" close={close}>
      <p>
        The local service sends the public paper, script and data structure to Google. Provider limits and
        charges may apply.
      </p>
      <form
        autoComplete="off"
        onSubmit={(event) => {
          event.preventDefault();
          const key = ref.current!.value.trim();
          ref.current!.value = "";
          read(key);
        }}
      >
        <label htmlFor="blind-key">Gemini API key</label>
        <input
          id="blind-key"
          type="password"
          ref={ref}
          autoComplete="off"
          required
          spellCheck={false}
          minLength={12}
          maxLength={300}
        />
        <p className="fine">
          The app does not store this key.{" "}
          <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">
            Get an API key
          </a>
        </p>
        <button className="primary">
          Read with Gemini <ArrowRight20Regular />
        </button>
      </form>
    </Dialog>
  );
}

function Intro({
  study,
  read,
  readLocal,
  manual,
  connect,
}: {
  study: Study;
  read: () => void;
  readLocal: () => void;
  manual: () => void;
  connect: () => void;
}) {
  const cli = study.local && study.antigravity;
  const recorded = study.recorded && !study.gemini && !cli;
  const reader = study.gemini || study.local;
  return (
    <>
      <div className="lab-kicker">
        <ShieldCheckmark20Regular /> Replication lab
      </div>
      <h1>Can we reproduce the findings?</h1>
      <p className="explain">
        {recorded
          ? "Gemini reviewed the paper and code without a suggested issue. Inspect the saved reading, then decide whether to run an independent check."
          : reader
            ? "Ask Gemini to review the paper and code without a suggested issue. Inspect its reasoning, then decide whether to run an independent check."
            : "Inspect a published paper and its original code. Then use Adaptive to check a claim against the study data."}
      </p>
      {recorded || reader ? (
        <>
          <button className="primary" onClick={cli ? readLocal : read}>
            <Spark /> {recorded ? "View recorded Gemini review" : "Read with Gemini"}{" "}
            <ArrowRight20Regular />
          </button>
          <p className="caption">
            {cli
              ? "Live via Antigravity CLI · Uses your local Gemini quota. Google receives the public article, code and data structure."
              : recorded
              ? "Recorded reading · No live Gemini request"
              : study.gemini
                ? "Google receives the public text, script and data structure. Individual records stay out of the request."
                : "Use your own key for one reading on this device."}
          </p>
          <button className="link alt-action" onClick={manual}>
            Review without Gemini <ArrowRight20Regular />
          </button>
          {cli && (
            <button className="link inspect-prompt" onClick={read}>
              {study.gemini ? "Read using the Gemini API" : "View recorded Gemini review"}
            </button>
          )}
          {(recorded || (cli && !study.gemini)) &&
            (study.local ? (
              <button className="link inspect-prompt" onClick={connect}>
                Use a key for a new Gemini reading
              </button>
            ) : (
              <External className="inspect-prompt" href={setup}>
                Set up a live reading
              </External>
            ))}
          <External className="inspect-prompt" href={instructions}>
            Inspect review instructions
          </External>
        </>
      ) : (
        <>
          <button className="primary" onClick={manual}>
            Review the independent check <ArrowRight20Regular />
          </button>
          <p className="caption">
            {study.staticMode
              ? "This browser edition checks saved model outputs. No sign-in required."
              : "Adaptive runs the calculation with the command-line engine."}
          </p>
          <div className="reader-info">
            <Spark />
            <div>
              <b>Blind review with Gemini</b>
              <p>
                Live reading is unavailable on this site. The local app can ask Gemini to examine the
                sources without a suggested issue.
              </p>
              <External href={setup}>Set up a live reading</External>
            </div>
          </div>
        </>
      )}
    </>
  );
}

function Candidate({ proposal }: { proposal: Proposal }) {
  const p = proposal;
  return (
    <div className="candidate">
      <div className="gem small">
        <Spark /> Gemini{" "}
        <span className={p.recordedAt ? "sample" : "tag"}>
          {p.recordedAt ? "Recorded review" : p.supported ? "Proposed check" : "No proposal"}
        </span>
      </div>
      {p.recordedAt && (
        <p className="record-info">
          {[p.provider, p.model].filter(Boolean).join(" · ")}
          <br />
          Recorded{" "}
          <time dateTime={p.recordedAt}>
            {new Date(p.recordedAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "long" })}
          </time>
        </p>
      )}
      <p>{p.issue || "The reader did not identify a testable issue."}</p>
      {p.supported && (
        <>
          <h3>Claim from the paper</h3>
          <blockquote>{p.claim}</blockquote>
          <h3>Code from the researchers</h3>
          <pre>{p.codeQuote}</pre>
          <h3>Suggested test</h3>
          <p>{p.plan}</p>
          {p.recordedAt && (
            <p className="caption">
              <b>Source check.</b> The paper’s captions swap the two files. Gemini followed the caption.
              The CSV is S2 and the R program is S3. Adaptive uses the actual file contents.
            </p>
          )}
          {p.alternative && (
            <>
              <h3>Another explanation</h3>
              <p>{p.alternative}</p>
            </>
          )}
        </>
      )}
      <details>
        <summary>Reading details</summary>
        <p>{[p.provider, p.model].filter(Boolean).join(" · ")}</p>
        <External href={instructions}>Inspect review instructions</External>
        {p.promptHash && (
          <dl>
            <dt>Review protocol SHA-256</dt>
            <dd>{p.promptHash}</dd>
          </dl>
        )}
        {p.inputHash && (
          <dl>
            <dt>Input SHA-256</dt>
            <dd>{p.inputHash}</dd>
          </dl>
        )}
        {Object.entries(p.usage ?? {}).map(([name, value]) => (
          <p key={name}>
            {name.replaceAll("_", " ")} · {String(value)}
          </p>
        ))}
      </details>
    </div>
  );
}

function Approval({
  study,
  proposal,
  verify,
  back,
  manual,
}: {
  study: Study;
  proposal: Proposal | null;
  verify: () => void;
  back: () => void;
  manual: () => void;
}) {
  const abstained = proposal && !proposal.supported;
  return (
    <>
      <button className="link return" onClick={back}>
        <ArrowLeft16Regular /> Back to study
      </button>
      <h1>{proposal ? (abstained ? "Gemini abstained" : "Review the proposal") : "Review the check"}</h1>
      {proposal && <Candidate proposal={proposal} />}
      {proposal && (!proposal.checkAvailable || abstained) ? (
        <>
          <p className="caption">
            {abstained
              ? "A reader can miss an issue. Adaptive can still perform the study’s independent check."
              : "Adaptive has no automated test for this suggestion. You can run a separate, manual review of the study’s model. That check cannot verify Gemini’s proposal."}
          </p>
          <button
            className="link alt-action"
            onClick={() =>
              save("gemini-review.json", JSON.stringify(proposal, null, 2), "application/json")
            }
          >
            <ArrowDownload20Regular /> Save this reading
          </button>
          <button className="primary" onClick={manual}>
            Switch to manual review <ArrowRight20Regular />
          </button>
        </>
      ) : (
        <>
          <div className="check-plan">
            <h3>
              <ShieldCheckmark20Regular /> What Adaptive will test
            </h3>
            <p>
              Compare the study’s reported model performance with predictions for observations withheld from
              training.
            </p>
            <p>
              {study.staticMode
                ? "Your browser will recalculate the measures from saved outputs. It will not refit the model."
                : "The verification engine will score the saved predictions, replay the calculation and save the evidence."}
            </p>
            {proposal && (
              <p>
                <b>Check the scope.</b> This test checks the reported claim. Other parts of Gemini’s
                explanation may need separate evidence.
              </p>
            )}
          </div>
          <button className="primary" onClick={verify}>
            {proposal ? "Run independent check" : "Approve and run"} <ArrowRight20Regular />
          </button>
          {proposal && (
            <button className="link alt-action" onClick={manual}>
              Reject proposal and review manually
            </button>
          )}
        </>
      )}
    </>
  );
}

function Metric({ label, amount, className }: { label: string; amount: number; className: string }) {
  return (
    <div className={"metric " + className}>
      <div>
        <span>{label}</span>
        <b>{pct(amount)}</b>
      </div>
      <svg viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true">
        <rect width="100" height="8" />
        <rect width={100 * amount} height="8" />
      </svg>
    </div>
  );
}

function Comparison({ data }: { data: Result }) {
  return (
    <div className="study-sheet comparison">
      <div className="lab-kicker">Classification accuracy</div>
      <h2>How often was the model right?</h2>
      <Metric label="Published" amount={0.78} className="published" />
      <Metric label="Recalculated" amount={data.accuracy} className="recalculated" />
      <Metric label="Always predict a miss" amount={data.baseline} className="baseline" />
      <div className="ruler" aria-hidden="true">
        <span>0%</span>
        <span>50%</span>
        <span>100%</span>
      </div>
      <div className="counts">
        <div>
          <b>
            {count(data.correct)} / {count(data.attempts)}
          </b>
          <span>Correct predictions</span>
        </div>
        <div>
          <b>
            {count(data.detected)} / {count(data.makes)}
          </b>
          <span>Successful shots identified</span>
        </div>
      </div>
      <p className="caption">
        Each prediction used a model trained without that observation. A probability above 0.5 counts as a
        predicted make.
      </p>
    </div>
  );
}

function Findings({
  study,
  data,
  proposal,
  inspect,
  reset,
}: {
  study: Study;
  data: Result;
  proposal: Proposal | null;
  inspect: () => void;
  reset: () => void;
}) {
  const delta = (data.accuracy - 0.78) * 100;
  return (
    <>
      <div className="lab-kicker">
        <ShieldCheckmark20Regular /> {study.staticMode ? "Browser calculation" : "Adaptive verification"}
      </div>
      <h1>
        {Math.abs(delta) < 0.005
          ? "Accuracy matches the paper"
          : `Accuracy is ${Math.abs(delta).toFixed(2)} points ${delta < 0 ? "lower" : "higher"}`}
      </h1>
      <p className="explain">
        The paper reports 78% accuracy. Counting correct predictions gives <b>{pct(data.accuracy)}</b>.
        Predicting a miss every time gives {pct(data.baseline)}.
      </p>
      <div className="explanation">
        <h3>Why the numbers differ</h3>
        <p>
          The script’s <code>cv.glm</code> function uses{" "}
          <a
            href="https://stat.ethz.ch/R-manual/R-devel/library/boot/html/cv.glm.html"
            target="_blank"
            rel="noreferrer"
          >
            mean squared error
          </a>{" "}
          by default. Subtracting the reproduced error ({data.brier.toFixed(5)}) from one gives{" "}
          {pct(1 - data.brier)}. This explains the published number after rounding.
        </p>
        <p>
          The original run settings are unknown. This check concerns the prediction claim only. It does not
          settle the effects of stress.
        </p>
      </div>
      {proposal && (
        <p className="caption">
          Compare Gemini’s {proposal.recordedAt ? "recorded " : ""}suggestion with the calculation in the
          evidence. The model does not decide the result.
        </p>
      )}
      <button className="primary" onClick={inspect}>
        Inspect evidence <ArrowRight20Regular />
      </button>
      <button className="link alt-action" onClick={reset}>
        <ArrowCounterclockwise20Regular /> Start over
      </button>
    </>
  );
}

function Proof({
  study,
  data,
  proposal,
  earlier,
  close,
}: {
  study: Study;
  data: Result;
  proposal: Proposal | null;
  earlier: Proposal | null;
  close: () => void;
}) {
  const { report, ...results } = data;
  return (
    <Dialog title="Evidence for this check" close={close}>
      <p>
        {study.staticMode
          ? "The browser recalculated these measures from saved outputs."
          : "Adaptive scored and replayed the saved predictions in an isolated command-line run."}
      </p>
      <div className="downloads">
        <button
          className="secondary"
          onClick={() =>
            save(
              "adaptive-evidence.json",
              JSON.stringify({ study, proposal, excludedReading: earlier, results }, null, 2),
              "application/json",
            )
          }
        >
          <ArrowDownload20Regular /> Download JSON
        </button>
        {!!report && (
          <button className="secondary" onClick={() => save("adaptive-report.html", report, "text/html")}>
            <ArrowDownload20Regular />{" "}
            {study.staticMode ? "Browser report" : "CLI report"}
          </button>
        )}
      </div>
      <details open>
        <summary>Calculation and scope</summary>
        <p>{data.method}</p>
        <p>
          Withholding an entire participant at a time gives {pct(data.playerAccuracy)} accuracy. This tests
          performance on new people. The study included 19 participants.
        </p>
        <p className="fine">
          The paper describes a validation procedure. The deposited script has this branch turned off by
          default. The authors’ original execution log is unavailable.
        </p>
      </details>
      <details>
        <summary>Sources and identifiers</summary>
        <div className="evidence-sources">
          <External href={study.source}>Paper</External>
          <External href={study.data}>Data</External>
          <External href={study.code}>Code</External>
        </div>
        <dl>
          {[
            ["Source fingerprint", study.hash],
            ["Calculation fingerprint", data.hash],
            ["Run", data.run],
            ["Replay", data.replay],
            ["Archived CLI run", data.archivedRun],
            ["Archived CLI replay", data.archivedReplay],
            ["Archived receipt SHA-256", data.receiptHash],
          ]
            .filter(([, value]) => value)
            .map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
        </dl>
      </details>
      {proposal ? (
        <details>
          <summary>
            {proposal.recordedAt ? "Recorded Gemini review" : "Gemini’s original suggestion"}
          </summary>
          <Candidate proposal={proposal} />
        </details>
      ) : (
        <p className="fine">Manual review. No Gemini proposal was used for this calculation.</p>
      )}
      {earlier && <EarlierReading proposal={earlier} />}
    </Dialog>
  );
}

function EarlierReading({ proposal }: { proposal: Proposal }) {
  return (
    <details>
      <summary>Earlier Gemini review · separate from this check</summary>
      <Candidate proposal={proposal} />
    </details>
  );
}

export function Audit() {
  const [study, setStudy] = useState<Study>();
  const [mode, setMode] = useState<Mode>("intro");
  const [request, setRequest] = useState<"loading" | "opening" | "reading" | "running" | null>("loading");
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const accepted = mode === "proposal" ? proposal : null;
  const earlier = mode === "manual" ? proposal : null;
  const [data, setData] = useState<Result | null>(null);
  const [modal, show] = useState<Modal>(null);
  const [error, setError] = useState("");
  const active = useRef(0);
  const reading = useRef<AbortController | null>(null);
  const focus = useRef<HTMLElement>(null);
  function move() {
    requestAnimationFrame(() => {
      if (!focus.current) return;
      focus.current.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    });
  }
  function switchTo(next: Mode) {
    reading.current?.abort();
    active.current++;
    setError("");
    setRequest(null);
    if (next !== "manual") setProposal(null);
    setData(null);
    setMode(next);
    show(null);
    move();
  }
  function load() {
    const id = ++active.current;
    setError("");
    setRequest("loading");
    getStudy()
      .then((value) => {
        if (id === active.current) setStudy(value);
      })
      .catch(() => {
        if (id === active.current)
          setError("The study could not load. Check the connection and try again.");
      })
      .finally(() => {
        if (id === active.current) setRequest(null);
      });
  }
  useEffect(() => {
    load();
    return () => {
      reading.current?.abort();
      active.current++;
    };
  }, []);
  async function run(action: "reading" | "running", key?: string, viaCli = false) {
    if (!study || request) return;
    const id = ++active.current;
    const recorded = action === "reading" && study.recorded && !study.gemini && !key && !viaCli;
    setError("");
    show(null);
    setRequest(recorded ? "opening" : action);
    move();
    try {
      if (action === "reading") {
        reading.current = new AbortController();
        const answer = await readStudy(study, key, viaCli, reading.current.signal);
        if (active.current !== id) return;
        setProposal(answer);
        setMode("proposal");
      } else {
        const result = await verifyStudy(study, accepted);
        if (active.current !== id) return;
        setData(result);
      }
    } catch (e) {
      if (active.current === id)
        setError(
          recorded
            ? "The recording could not open. Try again or review manually."
            : e instanceof Error && e.name !== "TypeError" && !key?.length
              ? e.message
              : action === "reading"
                ? "Gemini could not read the study. Check the connection and key, or review manually."
                : "The verification could not finish. Please try again.",
        );
    } finally {
      if (active.current === id) {
        setRequest(null);
        move();
      }
    }
  }
  const close = () => show(null);
  const intro = () => switchTo("intro");
  const manual = () => switchTo("manual");
  const step = data ? 2 : mode === "intro" ? 0 : 1;
  return (
    <div className="audit-lab">
      <header>
        <div className="shell nav">
          <button
            className="brand"
            onClick={intro}
            disabled={!study}
            aria-label="Adaptive, return to study"
          >
            <img width="34" height="34" src="./adaptive.svg" alt="" />
            Adaptive
          </button>
          <ol className="steps" aria-label="Review progress">
            {["Study", "Review", "Evidence"].map((s, i) => (
              <li
                key={s}
                aria-current={i === step ? "step" : undefined}
                className={i <= step ? "current" : ""}
              >
                <b>{i < step ? <Checkmark16Regular /> : i + 1}</b>
                {s}
              </li>
            ))}
          </ol>
          <div className="tools">
            {step > 0 && (
              <button className="ghost" onClick={intro} aria-label="Start over" title="Start over">
                <ArrowCounterclockwise20Regular />
              </button>
            )}
            <button className="ghost" onClick={() => show("guide")}>
              <Info20Regular /> Guide
            </button>
          </div>
        </div>
      </header>
      <main className="shell">
        <div className={"case-grid" + (data ? " resolved" : "")}>
          {study && (data ? <Comparison data={data} /> : <StudyCard study={study} />)}
          <section className="case-action" ref={focus} tabIndex={-1} aria-label="Review workspace">
            {error && <div role="alert">{error}</div>}
            {request === "opening" ? (
              <p role="status">Opening recorded review…</p>
            ) : request ? (
              <div className="pending" role="status">
                <div className="pulse">
                  {request === "reading" ? <Spark /> : <img src="./adaptive.svg" width="39" alt="" />}
                </div>
                <h1>
                  {request === "reading"
                    ? "Reading with Gemini"
                    : request === "running"
                      ? "Checking the evidence"
                      : "Opening the study"}
                </h1>
                {request !== "loading" && (
                  <>
                    <p className="explain">
                      {request === "reading"
                        ? "Reviewing the paper and code for a claim worth testing."
                        : "Calculating the measures from independent predictions."}
                    </p>
                    <button className="link alt-action" onClick={intro}>
                      Return to study
                    </button>
                  </>
                )}
              </div>
            ) : !study ? (
              <button className="primary" onClick={load}>
                Try again
              </button>
            ) : data ? (
              <Findings
                study={study}
                data={data}
                proposal={accepted}
                inspect={() => show("proof")}
                reset={intro}
              />
            ) : mode === "intro" ? (
              <Intro
                study={study}
                manual={manual}
                connect={() => show("key")}
                readLocal={() => run("reading", undefined, true)}
                read={() => (study.gemini || study.recorded ? run("reading") : show("key"))}
              />
            ) : (
              <Approval
                study={study}
                proposal={accepted}
                verify={() => run("running")}
                back={intro}
                manual={manual}
              />
            )}
            {earlier && !request && <EarlierReading proposal={earlier} />}
          </section>
        </div>
        <footer>
          <span>Adaptive Replication Engine</span>
          <div>
            {study && !study.staticMode && (
              <a href="#debt">
                Explore the debt study <ArrowRight20Regular />
              </a>
            )}
            <External href={repo}>Source code</External>
          </div>
        </footer>
      </main>
      {modal === "guide" && <Help close={close} study={study} />}
      {modal === "key" && study?.local && !study.gemini && (
        <Connect close={close} read={(key) => run("reading", key)} />
      )}
      {modal === "proof" && data && study && (
        <Proof close={close} study={study} data={data} proposal={accepted} earlier={earlier} />
      )}
    </div>
  );
}
