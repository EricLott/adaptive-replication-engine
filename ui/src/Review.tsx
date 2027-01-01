import { useState } from "react";
import { Button, TabList, Tab, Checkbox, Field, Input, ProgressBar } from "@fluentui/react-components";
import {
  ArrowDownload20Regular,
  SoundWaveCircle20Regular,
  Play20Filled,
  ArrowRight20Regular,
  Checkmark20Regular,
  ChevronRight16Regular,
  Dismiss20Regular,
} from "@fluentui/react-icons";
import {
  call,
  type Run,
  type Metric,
  type Job,
  type Detail,
  type Models,
  type Lesson,
  type Change,
  format,
} from "./api";
import { Results, TestForm, Timeline, Diff } from "./Results";
import { Source, Log } from "./Source";
import { Modal, IconButton } from "./design";
import { Assistant } from "./Assistant";
import { WorkspaceGuide } from "./Guide";

type Props = {
  detail: Detail;
  models: Models;
  update: (d: Detail) => void;
  guide: boolean;
  finish: () => void;
  notify: (text: string) => void;
  job: Job;
  home: () => void;
  settings: () => void;
};
type TabId = "result" | "source" | "log";
function Tutorial({ a, finish, save }: { a: Run; finish: () => void; save: () => void }) {
  const n = a.status === "sensitivity" ? 3 : a.status === "matched" ? 2 : 1;
  const text =
    n === 1
      ? "The original notebook stopped. Review the proposed path, then run the copy."
      : n === 2
        ? "The two values now match Table 2. Omit the highest score to see how much the gap changes."
        : "Compare the two bars. Export the evidence to share the original error, the repair and the test.";
  return (
    <div className="walk">
      <div className="spread">
        <strong>Tutorial · {n} of 3</strong>
        <IconButton text="End tutorial" icon={<Dismiss20Regular />} click={finish} />
      </div>
      <ProgressBar value={n} max={3} aria-label="Tutorial progress" />
      <p>{text}</p>
      {n === 3 && (
        <div className="row wrap">
          <Button appearance="primary" icon={<Checkmark20Regular />} onClick={finish}>
            Finish tutorial
          </Button>
          <Button appearance="subtle" onClick={save}>
            Save report
          </Button>
          <WorkspaceGuide />
        </div>
      )}
    </div>
  );
}

export function Review({ detail: d, update, guide, finish, notify, job, home, settings, models }: Props) {
  const { study: s, run: a } = d;
  const [tab, showTab] = useState<TabId>(a ? "result" : "source");
  const [ask, talk] = useState(false);
  const [dialog, show] = useState<"run" | "test" | "learn" | "report" | null>(null);
  const [seconds, limit] = useState("15");
  const [reuse, allow] = useState(false);
  const [checked, confirm] = useState(false);
  const [planEdits, revise] = useState(0);
  const baseline = a?.variation ? d.trace.at(-2) : a;
  const inspect = async (run?: string) => update(await call<Detail>("inspect", { study: s.id, run }));
  const choose = (run: string, target: TabId = "result") =>
    job("Opening the run", async () => {
      await inspect(run);
      showTab(target);
      if (run !== a?.id) finish();
    });
  const act = (command: string, extra: Record<string, unknown> = {}) => {
    const msg: Record<string, string> = {
      run: "Running the study",
      repair: "Running the repaired copy",
      sensitivity: "Testing one change",
      replay: "Replaying saved inputs",
    };
    return job(msg[command], async () => {
      const result = await call<Run>(command, {
        study: s.id,
        run: command === "run" ? undefined : a?.id,
        ...extra,
      });
      await inspect(result.id);
      show(null);
      showTab("result");
      talk(false);
      if (command === "replay" || command === "run") finish();
      if (command === "replay") notify("Replayed the saved inputs. The original run is still in Run log.");
    });
  };
  const start = () => {
    allow(false);
    limit("15");
    show("run");
  };
  const test = () =>
    guide || (s.example === "debt" && a?.planRevision === 0 && a.status === "matched")
      ? act("sensitivity")
      : show("test");
  const savePlan = (entry: string, claims: Metric[]) =>
    job("Saving the comparison", async () => {
      await call("plan", { study: s.id, entry, claims });
      await inspect(a?.id);
      revise((n) => n + 1);
      finish();
      notify("Saved for the next run. Previous runs keep their original comparison rules.");
    });
  const exportReport = () =>
    job("Saving evidence", async () => {
      const path = await call<string | null>("choose", { kind: "report" });
      if (path) {
        const out = await call<{ file: string }>("report", { study: s.id, run: a?.id, out: path });
        show(null);
        notify("Saved report to " + out.file);
      }
    });
  const learn = () =>
    job("Recording your review", async () => {
      const rule = await call<Lesson>("learn", { study: s.id, run: baseline?.id, approve: true });
      show(null);
      notify(
        "Review saved. " +
          (rule.reviews.length < 2
            ? "Review the same repair on a different dataset before activation."
            : "Open Repair rules to manage this rule."),
      );
    });
  const advice = (action: string) => {
    talk(false);
    if (action === "run") start();
    if (action === "review") showTab("source");
    if (action === "repair") showTab("result");
    if (action === "sensitivity") show("test");
    if (action === "report") show("report");
  };
  const tabClick = (t: TabId) => {
    showTab(t);
    talk(false);
  };
  return (
    <div className="review page">
      <div className="crumbs">
        <button className="link" onClick={home}>
          Studies
        </button>
        <ChevronRight16Regular />
        <span>{s.title}</span>
      </div>
      <header className="spread wrap">
        <div className="study-title">
          <h1>{s.title}</h1>
          <p>{s.kind}</p>
        </div>
        <div className="row wrap">
          {a ? (
            <Button icon={<ArrowDownload20Regular />} onClick={() => show("report")}>
              Export report
            </Button>
          ) : (
            tab !== "source" && (
              <Button icon={<Play20Filled />} onClick={start}>
                Run study
              </Button>
            )
          )}
          <Button
            className="ask-button"
            icon={<SoundWaveCircle20Regular />}
            appearance="primary"
            aria-pressed={ask}
            onClick={() => talk(!ask)}
          >
            Ask
          </Button>
        </div>
      </header>
      <TabList
        size="large"
        aria-label="Study"
        selectedValue={tab}
        onTabSelect={(_, v) => tabClick(v.value as TabId)}
      >
        <Tab value="result">Results</Tab>
        <Tab value="source">Source</Tab>
        <Tab value="log" disabled={!a}>
          Run log
        </Tab>
      </TabList>
      {guide && a && <Tutorial a={a} finish={finish} save={() => show("report")} />}
      {tab === "source" ? (
        <Source key={planEdits} d={d} plan={savePlan} run={start} />
      ) : tab === "log" && a ? (
        <Log d={d} select={(id) => choose(id, "log")} replay={() => act("replay")} />
      ) : a ? (
        <div className="split">
          <Results
            d={d}
            guide={guide}
            source={() => tabClick("source")}
            log={() => tabClick("log")}
            repair={(reuse) => act("repair", { reuse })}
            test={test}
            teach={() => {
              confirm(false);
              show("learn");
            }}
            rerun={start}
            another={() => show("test")}
          />
          <Timeline d={d} select={(id) => choose(id)} log={() => tabClick("log")} />
        </div>
      ) : (
        <section className="blank">
          <h2>No runs yet</h2>
          <p>
            {s.claims.length
              ? "The first run uses the unmodified source files."
              : "Select a reported value in Source, or run once to see what the program prints."}
          </p>
          <div className="row wrap">
            <Button onClick={() => showTab("source")}>Check source</Button>
            <Button appearance="primary" onClick={start}>
              Run study
            </Button>
          </div>
        </section>
      )}
      {ask && (
        <Assistant
          key={a?.id || s.id}
          d={d}
          models={models}
          settings={() => {
            talk(false);
            settings();
          }}
          close={() => talk(false)}
          advice={advice}
        />
      )}
      {dialog === "test" && (
        <TestForm
          s={s}
          close={() => show(null)}
          run={(test: Change) => act("sensitivity", { test, run: baseline?.id })}
        />
      )}
      {dialog === "run" && (
        <Modal
          title="Run the original code"
          close={() => show(null)}
          actions={
            <>
              <Button onClick={() => show(null)}>Cancel</Button>
              <Button
                appearance="primary"
                icon={<Play20Filled />}
                disabled={!Number.isInteger(+seconds) || +seconds < 1 || +seconds > 120}
                onClick={() => act("run", { reuse, timeout: +seconds })}
              >
                Start run
              </Button>
            </>
          }
        >
          <p className="safe">
            Run <b>{s.entry}</b> in a separate Python environment with read-only inputs and no network
            access.
          </p>
          {s.claims.length ? (
            <dl className="checks">
              {s.claims.map((c) => (
                <div key={c.key}>
                  <dt>
                    {c.label || c.key} · {c.expectedText ?? String(c.expected)} {c.unit}
                  </dt>
                  <dd>
                    {c.locator} · {c.rule}
                  </dd>
                </div>
              ))}
            </dl>
          ) : (
            <p>
              You have no comparison rules. The engine can show what the code prints, but cannot declare a
              match.
            </p>
          )}
          <Field label="Time limit in seconds" hint="Set a limit from 1 to 120.">
            <Input type="number" min="1" max="120" value={seconds} onChange={(_, v) => limit(v.value)} />
          </Field>
          <Checkbox
            label="If a path fails, try a matching active repair rule on a second copy."
            checked={reuse}
            onChange={(_, v) => allow(!!v.checked)}
          />
        </Modal>
      )}
      {dialog === "learn" && baseline?.applied && (
        <Modal
          title="Review for reuse"
          close={() => show(null)}
          actions={
            <>
              <Button onClick={() => show(null)}>Cancel</Button>
              <Button appearance="primary" disabled={!checked} onClick={learn}>
                Record review
              </Button>
            </>
          }
        >
          <Diff fix={baseline.applied} />
          <p>
            The rule would replace the folder prefix only when one file fits. A second reviewed dataset and
            explicit activation are required.
          </p>
          <Checkbox
            checked={checked}
            onChange={(_, v) => confirm(!!v.checked)}
            label="I checked that this is the intended dataset and the repair only changes how the code finds it."
          />
        </Modal>
      )}
      {dialog === "report" && (
        <Modal
          title="Export report"
          close={() => show(null)}
          actions={
            <>
              <Button onClick={() => show(null)}>Cancel</Button>
              <Button
                appearance="primary"
                icon={<ArrowRight20Regular />}
                iconPosition="after"
                onClick={exportReport}
              >
                Choose file
              </Button>
            </>
          }
        >
          <p>
            Save the selected run and the steps that led to it. Choose HTML for a reader, Markdown for notes
            or JSON for another tool.
          </p>
          <p className="muted">
            Reports can include file names, printed data and error logs. Check the file before you share it.
            Adaptive saves it locally.
          </p>
        </Modal>
      )}
    </div>
  );
}
