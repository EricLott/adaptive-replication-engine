import { useState, useEffect, useRef, useCallback, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import {
  Button,
  FluentProvider,
  Spinner,
  MessageBar,
  MessageBarBody,
  MessageBarActions,
  mergeClasses,
  Tooltip,
  Input,
  useModalAttributes,
} from "@fluentui/react-components";
import {
  Add20Regular,
  Library20Regular,
  History20Regular,
  BranchFork20Regular,
  HatGraduation20Regular,
  Settings20Regular,
  ArrowRight20Regular,
  Dismiss20Regular,
  ArrowClockwise20Regular,
  Search20Regular,
  BookOpen24Regular,
  Table24Regular,
  DocumentCheckmark24Regular,
  FolderOpen24Regular,
  ChevronRight20Regular,
  ChevronDown20Regular,
} from "@fluentui/react-icons";
import {
  call,
  apiError,
  when,
  label,
  seconds,
  type Summary,
  type Models,
  type Prefs,
  type Job,
  type Detail,
  type Study,
  type HistoryItem,
  type Lesson,
  type Run,
  providerName,
} from "./api";
import { Brand, light, dark, useStyles, Status, Busy, Modal, IconButton } from "./design";
import { ImportStudy, Settings } from "./Setup";
import { Review } from "./Review";
import { WorkspaceGuide } from "./Guide";
import "./style.css";

type Page = "studies" | "review" | "history" | "rules" | "settings" | "tutorial";
type Open = (id: string, run?: string) => void;
const nav: { page: Page; text: string; icon: ReactNode }[] = [
  { page: "studies", text: "Studies", icon: <Library20Regular /> },
  { page: "history", text: "Run history", icon: <History20Regular /> },
  { page: "rules", text: "Repair rules", icon: <BranchFork20Regular /> },
  { page: "tutorial", text: "Tutorial", icon: <HatGraduation20Regular /> },
  { page: "settings", text: "Settings", icon: <Settings20Regular /> },
];

function Welcome({
  start,
  skip,
  settings,
  models,
}: {
  start: () => void;
  skip: () => void;
  settings: () => void;
  models: Models;
}) {
  return (
    <main className="welcome">
      <header className="spread">
        <Brand />
        <Button appearance="subtle" onClick={skip}>
          Skip tutorial
        </Button>
      </header>
      <section className="intro">
        <div className="intro-text">
          <p className="eyebrow">Guided tutorial</p>
          <h1>Reproduce a result with a sample study</h1>
          <p className="lead">
            Run a Python notebook, fix a missing file path and see how one score changes the result.
          </p>
          <div className="stack start-intro">
            <Button
              appearance="primary"
              size="large"
              icon={<ArrowRight20Regular />}
              iconPosition="after"
              onClick={start}
            >
              Start tutorial
            </Button>
            <span className="muted">Works offline with 20 simulated scores.</span>
          </div>
        </div>
        <div className="intro-photo">
          <img src="paper.png" alt="Two transparent sheets of plotted data on a light desk" />
        </div>
      </section>
      <footer className="spread wrap">
        <WorkspaceGuide />
        <Button appearance="transparent" onClick={settings} icon={<Settings20Regular />}>
          {models.provider === "offline" ? "Connect an AI provider" : providerName(models) + " settings"}
        </Button>
      </footer>
    </main>
  );
}

function Studies({
  rows,
  open,
  add,
  sample,
}: {
  rows: Summary[];
  open: Open;
  add: () => void;
  sample: (key: string) => void;
}) {
  const [query, setQuery] = useState("");
  const result = rows.filter((r) =>
    (r.title + " " + r.kind + " " + r.entry).toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <div className="page">
      <header className="spread wrap">
        <h1>Studies</h1>
        {rows.length > 0 && (
          <Input
            aria-label="Find a study"
            placeholder="Search studies"
            contentBefore={<Search20Regular />}
            value={query}
            onChange={(_, d) => setQuery(d.value)}
          />
        )}
      </header>
      {rows.length === 0 ? (
        <div className="empty-feature">
          <div className="stack">
            <h2>Which result do you want to check?</h2>
            <p>
              Bring a paper and its Python code, or open a study below. Adaptive saves your work on this
              device.
            </p>
            <Button appearance="primary" onClick={add} icon={<FolderOpen24Regular />}>
              Import a study
            </Button>
          </div>
          <img src="detail.png" alt="" />
        </div>
      ) : (
        <section className="listing" aria-label="Study list">
          <div className="studyRow col-head">
            <span>Study</span>
            <span>Latest result</span>
            <span>Updated</span>
            <span />
          </div>
          {result.map((s) => (
            <button key={s.id} className="listItem studyRow" onClick={() => open(s.id)}>
              <span className="safe">
                <strong>{s.title}</strong>
                <small>
                  {s.kind} · {s.runs} {s.runs === 1 ? "run" : "runs"}
                </small>
              </span>
              <Status state={s.status} />
              <span className="muted">{when(s.updated)}</span>
              <ChevronRight20Regular />
            </button>
          ))}
          {!result.length && <p className="empty">No studies match this search.</p>}
        </section>
      )}
      <section className="starter">
        <h2>Example studies</h2>
        <button className="listItem exampleRow" onClick={() => sample("debt")}>
          <Table24Regular />
          <span>
            <strong>Debt and growth</strong>
            <small>Run a workbook check · See what happens when an average skips five rows.</small>
          </span>
          <ArrowRight20Regular />
        </button>
        <button className="listItem exampleRow" onClick={() => sample("django")}>
          <BookOpen24Regular />
          <span>
            <strong>Django code review</strong>
            <small>Published study · Check the 88% precision in Table 2 using 50 review labels.</small>
          </span>
          <ArrowRight20Regular />
        </button>
        <button className="listItem exampleRow" onClick={() => sample("scores")}>
          <DocumentCheckmark24Regular />
          <span>
            <strong>Score comparison</strong>
            <small>Synthetic example · Investigate a missing path in a Python notebook.</small>
          </span>
          <ArrowRight20Regular />
        </button>
      </section>
    </div>
  );
}
function History({ rows, open }: { rows: HistoryItem[]; open: Open }) {
  return (
    <div className="page">
      <h1>Run history</h1>
      <p className="lead-small">Open a run to see its inputs, output and comparison rules.</p>
      <div className="listing">
        <div className="historyRow col-head">
          <span>Study and run</span>
          <span>Result</span>
          <span>Duration</span>
          <span>Started</span>
        </div>
        {rows.map((h) => (
          <button className="listItem historyRow" key={h.id} onClick={() => open(h.studyId, h.id)}>
            <span className="safe">
              <strong>{h.title}</strong>
              <small>
                {label[h.kind]} · {h.id.slice(0, 8)}
              </small>
            </span>
            <Status state={h.status} />
            <span className="muted">{seconds(h.milliseconds)}</span>
            <span className="muted">{when(h.created)}</span>
          </button>
        ))}
        {!rows.length && <p className="empty">Run a sample or import a study to see the history here.</p>}
      </div>
    </div>
  );
}

function Rules({ lessons, open, toggle }: { lessons: Lesson[]; open: Open; toggle: (r: Lesson) => void }) {
  return (
    <div className="page">
      <h1>Repair rules</h1>
      <p className="lead-small">
        Approve the same path fix on two different datasets before you enable it. You choose when to use an
        active rule.
      </p>
      {!lessons.length && (
        <div className="blank">
          <BranchFork20Regular />
          <h2>No reviewed repairs yet</h2>
          <p>
            After a path repair produces a match, review it in Results. Save your review to start a rule.
          </p>
        </div>
      )}
      {lessons.map((r) => (
        <article key={r.id} className="lesson stack">
          <div className="spread wrap">
            <h2 className="safe">
              {r.from || "Root"} → {r.to || "Root"}
            </h2>
            <Button
              appearance={r.active ? "secondary" : "primary"}
              disabled={r.reviews.length < 2}
              onClick={() => toggle(r)}
            >
              {r.active ? "Disable rule" : "Activate rule"}
            </Button>
          </div>
          <p>
            {r.active ? "Active" : "Inactive"} · {r.reviews.length} of 2 required reviews
          </p>
          <details>
            <summary>
              Supporting runs <ChevronDown20Regular />
            </summary>
            {r.reviews.map((v) => (
              <button className="listItem evidenceLink" key={v.run} onClick={() => open(v.study, v.run)}>
                <span>
                  {v.run} · {when(v.time)}
                </span>
                <ArrowRight20Regular />
              </button>
            ))}
          </details>
        </article>
      ))}
    </div>
  );
}

// Keep a Fluent focus manager for the lifetime of the shell. If the last Tabster
// consumer goes away with a dialog, its deferred aria-hidden cleanup is lost.
function WorkspaceRoot({ className, children }: { className: string; children: ReactNode }) {
  const { triggerAttributes } = useModalAttributes();
  return (
    <div {...triggerAttributes} tabIndex={-1} className={className}>
      {children}
    </div>
  );
}

function Application() {
  const styles = useStyles();
  const [prefs, setPrefs] = useState<Prefs>();
  const [models, setModels] = useState<Models>();
  const [page, setPage] = useState<Page>("studies");
  const [studies, setStudies] = useState<Summary[]>([]);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [detail, setDetail] = useState<Detail>();
  const [guide, setGuide] = useState(false);
  const [showImport, setImport] = useState(false);
  const [config, setConfig] = useState(false);
  const [notice, setNotice] = useState("");
  const [fail, setFail] = useState("");
  const [busy, setBusy] = useState("");
  const [sysDark, setSysDark] = useState(matchMedia("(prefers-color-scheme: dark)").matches);
  const working = useRef(false);
  const stopped = useRef(false);
  const main = useRef<HTMLElement>(null);
  const job: Job = useCallback(async (message, work) => {
    if (working.current) return;
    working.current = true;
    stopped.current = false;
    setNotice("");
    setFail("");
    const timer = setTimeout(() => setBusy(message), 350);
    try {
      await work();
    } catch (e) {
      if (stopped.current) setNotice("Stopped. Check Run history for any completed steps.");
      else setFail(apiError(e));
    } finally {
      clearTimeout(timer);
      working.current = false;
      setBusy("");
    }
  }, []);
  const start = () =>
    job("Opening your library", async () => {
      const initial = await call<{ setup: boolean }>("startup");
      const p = await call<Prefs>("preferences");
      const m = await call<Models>("models");
      setStudies(await call<Summary[]>("list"));
      setModels(m);
      setPrefs(p);
      setPage(p.onboarded ? "studies" : "tutorial");
      if (initial.setup && !p.onboarded && !m.configured) setConfig(true);
    });
  useEffect(() => {
    void start();
    const system = matchMedia("(prefers-color-scheme: dark)");
    const changed = () => setSysDark(system.matches);
    system.addEventListener("change", changed);
    return () => system.removeEventListener("change", changed);
  }, []);
  useEffect(() => {
    main.current?.scrollTo(0, 0);
    if (page === "tutorial") {
      if (!config)
        document.querySelector<HTMLElement>(".start-intro button")?.focus({ preventScroll: true });
    } else {
      main.current?.focus({ preventScroll: true });
    }
  }, [page, detail?.study.id]);
  const show = async (id: string, run?: string, tutorial = false) => {
    const d = await call<Detail>("inspect", { study: id, run });
    setDetail(d);
    setGuide(tutorial);
    setPage("review");
    setImport(false);
  };
  const open: Open = (id, run) => job("Opening the study", () => show(id, run));
  const remember = async () => {
    if (!prefs?.onboarded) setPrefs(await call<Prefs>("preferences", { onboarded: true }));
  };
  const go = (where: Page) =>
    job("Opening " + (nav.find((n) => n.page === where)?.text ?? "study"), async () => {
      if (where === "history") setHistory(await call<HistoryItem[]>("history"));
      if (where === "rules") setLessons(await call<Lesson[]>("rules"));
      if (where === "studies") {
        await remember();
        setStudies(await call<Summary[]>("list"));
      }
      if (where === "settings") setModels(await call<Models>("models"));
      setPage(where);
      setGuide(false);
    });
  const sample = (example: string, tutorial = false) =>
    job(tutorial ? "Running the sample notebook" : example === "debt" ? "Checking the workbook extract" : "Opening the example", async () => {
      const s = await call<Study>("sample", { example });
      let r: Run | undefined;
      if (tutorial || example === "debt") r = await call<Run>("run", { study: s.id });
      await show(s.id, r?.id, tutorial);
      await remember();
    });
  const settings = models && prefs && (
    <Settings
      models={models}
      theme={prefs.theme}
      update={setModels}
      changeTheme={setPrefs}
      dialog={config}
      done={() => setConfig(false)}
    />
  );
  const railItem = (n: (typeof nav)[number]) => (
    <Tooltip key={n.page} content={n.text} relationship="label" positioning="after">
      <Button
        icon={n.icon as any}
        aria-label={n.text}
        className="rail-item"
        appearance="subtle"
        aria-current={page === n.page || (n.page === "studies" && page === "review") ? "page" : undefined}
        onClick={() => go(n.page)}
      >
        <span>{n.text}</span>
      </Button>
    </Tooltip>
  );
  const isDark = prefs?.theme === "dark" || (prefs?.theme !== "light" && sysDark);
  return (
    <FluentProvider theme={isDark ? dark : light} className={isDark ? "dark" : "light"}>
      <WorkspaceRoot className={mergeClasses(styles.root, "shell")}>
        {!models || !prefs ? (
          <div className="startup">
            <Brand />
            {fail ? (
              <Button onClick={start}>Try again</Button>
            ) : (
              <Spinner label="Opening Adaptive" size="small" />
            )}
          </div>
        ) : page === "tutorial" ? (
          <Welcome
            start={() => sample("scores", true)}
            skip={() => go("studies")}
            settings={() => setConfig(true)}
            models={models}
          />
        ) : (
          <>
            <nav className={mergeClasses(styles.rail, "rail")} aria-label="Workspace">
              <div className="rail-logo">
                <Brand />
              </div>
              <Button
                className="add"
                appearance="primary"
                icon={<Add20Regular />}
                aria-label="New study"
                onClick={() => setImport(true)}
              >
                <span>New study</span>
              </Button>
              {nav.slice(0, 3).map(railItem)}
              <div className="fill" />
              {nav.slice(3).map(railItem)}
            </nav>
            <main ref={main} tabIndex={-1} className="workspace">
              {notice && (
                <MessageBar className="notice" intent="success">
                  <MessageBarBody>{notice}</MessageBarBody>
                  <MessageBarActions
                    containerAction={
                      <IconButton
                        text="Dismiss notification"
                        click={() => setNotice("")}
                        icon={<Dismiss20Regular />}
                      />
                    }
                  />
                </MessageBar>
              )}
              {page !== "review" && page !== "settings" && (
                <div className="refresh">
                  <IconButton text="Refresh" icon={<ArrowClockwise20Regular />} click={() => go(page)} />
                </div>
              )}
              {page === "studies" && (
                <Studies rows={studies} open={open} add={() => setImport(true)} sample={sample} />
              )}
              {page === "history" && <History rows={history} open={open} />}
              {page === "rules" && (
                <Rules
                  lessons={lessons}
                  open={open}
                  toggle={(r) =>
                    job("Updating the repair rule", async () => {
                      await call(r.active ? "disable" : "activate", { rule: r.id });
                      setLessons(await call<Lesson[]>("rules"));
                    })
                  }
                />
              )}
              {page === "settings" && (
                <div className="page settings">
                  <h1>Settings</h1>
                  {settings}
                </div>
              )}
              {page === "review" && detail && (
                <Review
                  key={detail.study.id}
                  detail={detail}
                  update={setDetail}
                  models={models}
                  guide={guide}
                  finish={() => setGuide(false)}
                  notify={setNotice}
                  job={job}
                  home={() => go("studies")}
                  settings={() => setConfig(true)}
                />
              )}
            </main>
          </>
        )}
        {config && (
          <Modal
            title={!prefs?.onboarded ? "Choose your assistant" : "Assistant settings"}
            close={() => setConfig(false)}
          >
            {settings}
          </Modal>
        )}
        {showImport && <ImportStudy close={() => setImport(false)} job={job} show={show} />}
        {busy && (
          <Busy
            message={busy}
            stop={() => {
              stopped.current = true;
              void call("stop").catch(() => {});
            }}
          />
        )}
        {fail && (
          <Modal
            title="Adaptive needs your attention"
            close={() => setFail("")}
            actions={
              <Button appearance="primary" onClick={() => setFail("")}>
                Got it
              </Button>
            }
          >
            <p className="safe" role="alert">
              {fail}
            </p>
          </Modal>
        )}
      </WorkspaceRoot>
    </FluentProvider>
  );
}
createRoot(document.getElementById("root")!).render(<Application />);
