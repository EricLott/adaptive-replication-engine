import { useState } from "react";
import { Button, Field, Select, Input, Checkbox } from "@fluentui/react-components";
import {
  CheckmarkCircle24Filled,
  Warning24Regular,
  Play20Filled,
  ArrowRight20Regular,
  DataBarHorizontal20Regular,
  BranchFork20Regular,
  Checkmark16Regular,
  Info24Regular,
} from "@fluentui/react-icons";
import {
  format,
  when,
  seconds,
  label,
  type Detail,
  type Run,
  type Study,
  type Change,
  type Metric,
  type Repair,
} from "./api";
import { Modal, Status } from "./design";

export function Diff({ fix }: { fix: Repair }) {
  return (
    <dl className="diff">
      <div>
        <dt>Original</dt>
        <dd>
          <code>{fix.before}</code>
        </dd>
      </div>
      <div>
        <dt>On the copy</dt>
        <dd>
          <code>{fix.after}</code>
        </dd>
      </div>
    </dl>
  );
}
const unit = (c: Metric) => (c.unit === "%" ? "%" : "");
const reported = (c: Metric) => (c.expectedText ?? String(c.expected)) + unit(c);
const measured = (raw: string | undefined, c: Metric) => {
  if (raw == null) return "Missing";
  const [whole, fraction = ""] = raw.split(".");
  if (c.digits && fraction.length < c.digits) return whole + "." + fraction.padEnd(c.digits, "0") + unit(c);
  return raw + unit(c);
};
export function Comparison({ run }: { run: Run }) {
  const common = run.claims.every((c) => c.locator === run.claims[0]?.locator)
    ? run.claims[0]?.locator
    : "";
  return (
    <div className="comparison">
      <div className="tableFrame">
        <table aria-label="Reported and observed values">
          <thead>
            <tr>
              <th scope="col">Measure</th>
              <th scope="col">{common || "Reported"}</th>
              <th scope="col">Rerun</th>
            </tr>
          </thead>
          <tbody>
            {run.claims.map((c) => {
              const x = run.readings.find((r) => r.key === c.key);
              return (
                <tr key={c.key}>
                  <th scope="row">
                    {c.label || c.key}
                    {c.unit && c.unit !== "%" ? <span className="muted"> ({c.unit})</span> : null}
                    {!common && <small>{c.locator}</small>}
                  </th>
                  <td>{reported(c)}</td>
                  <td>
                    {x?.matched === true && c.digits != null ? reported(c) : measured(x?.raw, c)}
                    {x?.matched === false && <small className="warn">Outside rule</small>}
                    {x?.note && <small>{x.note}</small>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <details className="rules-pop">
        <summary>Comparison rules and raw values</summary>
        <dl className="meta">
          {run.claims.map((c) => (
            <div key={c.key}>
              <dt>{c.key}</dt>
              <dd>
                {c.rule} · {run.readings.find((r) => r.key === c.key)?.raw ?? "No value"}
              </dd>
            </div>
          ))}
        </dl>
      </details>
    </div>
  );
}
function Chart({ baseline, test, study }: { baseline: Run; test: Run; study: Study }) {
  const [index, select] = useState(0);
  const c = baseline.claims[index];
  if (!c) return null;
  const original = baseline.readings.find((r) => r.key === c.key);
  const first = original?.observed;
  const next = test.readings.find((r) => r.key === c.key);
  if (first == null || next?.observed == null) return <p>There is no comparable value for {c.key}.</p>;
  const last = next.observed;
  const min = Math.min(0, first, last),
    max = Math.max(0, first, last),
    span = max - min || 1;
  const fraction = (n: number) => (100 * (n - min)) / span;
  const zero = fraction(0);
  const demo =
    study.example === "scores" &&
    test.variation?.mode === "drop-max" &&
    test.variation?.column === "score" &&
    test.change?.includes("score = 8.5");
  const restored =
    study.example === "debt" &&
    baseline.planRevision === 0 &&
    test.variation?.file === "range.csv" &&
    test.variation?.column === "last_row" &&
    test.variation?.mode === "replace" &&
    test.variation?.row === 1 &&
    test.variation?.value === "49";
  const delta = next.difference ?? last - first;
  const exactDelta = next.rawDelta?.replace(/^-/, "") ?? String(Math.abs(delta));
  const longLabels = [original?.raw, next.raw].some((x) => (x?.length ?? 0) > 11);
  const relative = first > 0 && c.unit !== "%" ? Math.abs((delta / first) * 100) : null;
  const percent =
    relative == null
      ? ""
      : relative === 0
        ? "0%"
        : relative < 0.1
          ? "under 0.1%"
          : format(relative, relative < 1 ? 1 : 0) + "%";
  const measure = c.label || c.key;
  const direction = delta > 0 ? "rose" : "fell";
  const bar = (title: string, v: number, alt = false) => (
    <div className="bar-line">
      <span>{title}</span>
      <div aria-hidden className="bar-field">
        <i className="axis" style={{ left: zero + "%" }} />
        <div
          className={"bar" + (alt ? " changed" : "")}
          style={{ left: Math.min(zero, fraction(v)) + "%", width: Math.abs(zero - fraction(v)) + "%" }}
        />
      </div>
      <strong>{measured(alt ? next.raw : original?.raw, c)}</strong>
    </div>
  );
  return (
    <section className="sensitivity">
      <div className="spread wrap">
        <h2>Sensitivity test</h2>
        {baseline.claims.length > 1 && (
          <Select
            size="small"
            aria-label="Measure to plot"
            value={String(index)}
            onChange={(_, d) => select(Number(d.value))}
          >
            {baseline.claims.map((m, i) => (
              <option key={m.key} value={i}>
                {m.label || m.key}
              </option>
            ))}
          </Select>
        )}
      </div>
      {restored ? (
        <p className="muted">Only Belgium in L47 adds a number. Its 25 years count as one country mean.</p>
      ) : !demo && <p className="muted safe">{test.change}</p>}
      <div className={longLabels ? "bars long-labels" : "bars"}>
        {bar(demo ? "All scores" : restored ? "Rows 30–44" : "Baseline", first)}
        {bar(demo ? "Without 8.5" : restored ? "Rows 30–49" : "Changed input", last, true)}
      </div>
      <p className="insight">
        <strong>{measure}</strong>{" "}
        {delta === 0
          ? "stayed the same."
          : direction +
            " by " +
            exactDelta +
            (c.unit === "%"
              ? " percentage point" + (Math.abs(delta) === 1 ? "" : "s")
              : c.unit
                ? " " + c.unit
                : "") +
            (relative != null ? " (" + percent + ")." : ".")}
      </p>
      <details className="rules-pop">
        <summary>All changes</summary>
        <dl className="meta">
          {baseline.claims.map((m) => {
            const x = baseline.readings.find((v) => v.key === m.key),
              y = test.readings.find((v) => v.key === m.key);
            return (
              <div key={m.key}>
                <dt>{m.label || m.key}</dt>
                <dd>
                  {measured(x?.raw, m)} → {measured(y?.raw, m)} · Δ {y?.rawDelta ?? "Missing"}
                </dd>
              </div>
            );
          })}
        </dl>
      </details>
    </section>
  );
}

export function Timeline({ d, log, select }: { d: Detail; log: () => void; select: (id: string) => void }) {
  return (
    <aside className="inspector">
      <h2>Run details</h2>
      <ol className="timeline">
        {d.trace.map((r) => (
          <li key={r.id} className={"step " + r.status}>
            {r.kind === "repair" && r.applied && (
              <div className="step-fix">
                <strong>{r.applied.kind === "path" ? "Path repaired" : "Local import fixed"}</strong>
                <small>{r.applied.after}</small>
                {r.ruleId && <small>Rule {r.ruleId}</small>}
              </div>
            )}
            <button className="time-action" onClick={() => (r.id === d.run?.id ? log() : select(r.id))}>
              <span className="time-mark">{r.status === "matched" ? <Checkmark16Regular /> : null}</span>
              <strong>{r.kind === "repair" ? "Rerun" : label[r.kind]}</strong>
              <small>
                {r.suggestion?.kind === "path"
                  ? r.suggestion.before.split("/").at(-1) + " missing"
                  : r.status === "sensitivity"
                    ? r.change
                    : r.status === "matched"
                      ? "Matched"
                      : label[r.status]}
              </small>
            </button>
          </li>
        ))}
      </ol>
      <button className="link" onClick={log}>
        View full log
      </button>
      {d.run && (
        <div className="runInfo">
          <small>{when(d.run.created)}</small>
          <small>
            {d.run.entry} · {seconds(d.run.execution.milliseconds)}
          </small>
        </div>
      )}
    </aside>
  );
}

type ResultProps = {
  d: Detail;
  guide: boolean;
  source: () => void;
  log: () => void;
  repair: (reuse: boolean) => void;
  test: () => void;
  teach: () => void;
  rerun: () => void;
  another: () => void;
};
export function Results({ d, guide, source, log, repair, test, teach, rerun, another }: ResultProps) {
  const r = d.run!;
  const baseline = r.status === "sensitivity" ? (d.trace.at(-2) ?? r) : r;
  const canTeach =
    baseline.kind === "repair" &&
    baseline.applied?.kind === "path" &&
    baseline.status === "matched" &&
    !baseline.ruleId;
  const match = baseline.status === "matched";
  const blocked = baseline.status === "blocked";
  const rangeCheck = d.study.example === "debt" && !baseline.planRevision && match;
  const title = match
    ? baseline.applied
      ? "Match after repair"
      : "Reported values match"
    : blocked
      ? "Run blocked"
      : label[baseline.status];
  return (
    <div className="results">
      <h2 className="result-title">
        {match ? (
          <CheckmarkCircle24Filled className="success" />
        ) : baseline.status === "unverified" ? (
          <Info24Regular />
        ) : (
          <Warning24Regular className="warn" />
        )}
        {rangeCheck ? "The shorter formula matches" : title}
      </h2>
      {blocked ? (
        <div className="stack">
          <p className="safe">{r.summary}</p>
          {r.suggestion ? (
            <>
              <Diff fix={r.suggestion} />
              <p className="muted">
                Check that the proposed file is the one the authors intended. Adaptive keeps the original
                files and the failed run.
              </p>
              <div className="row wrap">
                <Button appearance="primary" icon={<Play20Filled />} onClick={() => repair(false)}>
                  Apply to copy and run
                </Button>
                {d.suggestedRule && <Button onClick={() => repair(true)}>Use reviewed rule</Button>}
                <Button appearance="subtle" onClick={source}>
                  Inspect files
                </Button>
              </div>
            </>
          ) : (
            <>
              <p>
                No automatic repair is available for this error. Check the traceback and the selected entry
                file.
              </p>
              <div className="row wrap">
                <Button appearance="primary" onClick={log}>
                  Inspect error
                </Button>
                <Button onClick={source}>Check source</Button>
              </div>
            </>
          )}
        </div>
      ) : (
        <>
          {!match && <p className="safe">{baseline.summary}</p>}
          {d.study.example === "debt" && (
            <p className="scope">
              {rangeCheck
                ? "In the 2013 correction workbook, L51 averages rows 30–44. The country list ends at row 49."
                : "This checks a workbook extract. Compare your settings with the authors’ correction in Source."}
            </p>
          )}
          {d.study.example === "django" && (
            <p className="scope">
              {r.planRevision
                ? "This run uses your edited comparison. Check the original Table 2 before you share it."
                : "This check uses the authors’ review labels. It covers the Table 2 calculation only."}
            </p>
          )}
          {baseline.readings.length > 0 ? (
            <Comparison run={baseline} />
          ) : (
            <div className="stack">
              <pre>{baseline.execution.stdout || "The program printed no values."}</pre>
              <Button appearance="primary" onClick={source}>
                Set comparison rules
              </Button>
            </div>
          )}
          {r.status === "sensitivity" ? (
            <Chart key={r.id} baseline={baseline} test={r} study={d.study} />
          ) : null}
          {(r.status === "matched" || r.status === "different") && (
            <div className="next-run stack">
              <h2>Sensitivity test</h2>
              <p>
                {rangeCheck
                  ? "Does the sign change if the formula includes the five remaining rows?"
                  : d.study.example === "scores"
                  ? "How much does the highest score affect the gap?"
                  : d.study.example === "django"
                    ? "What happens if one review label changes?"
                    : "Change one input in a copy and compare the result with this run."}
              </p>
              <Button appearance="primary" icon={<DataBarHorizontal20Regular />} onClick={test}>
                {guide ? "Omit the highest score" : rangeCheck ? "Include all 20 rows" : "Test one change"}
              </Button>
            </div>
          )}
          {r.status === "review" && <Button onClick={source}>Check output keys</Button>}
          {r.status === "sensitivity" && !guide && <Button onClick={another}>Try another change</Button>}
        </>
      )}

      {r.applied && !guide && (
        <details className="applied">
          <summary>Review the setup repair</summary>
          <Diff fix={r.applied} />
          {canTeach && (
            <Button icon={<BranchFork20Regular />} onClick={teach}>
              Review for reuse
            </Button>
          )}
        </details>
      )}
      {!guide && (
        <div className="runAgain">
          <Button appearance="subtle" icon={<Play20Filled />} onClick={rerun}>
            Run original again
          </Button>
        </div>
      )}
    </div>
  );
}

export function TestForm({ s, close, run }: { s: Study; close: () => void; run: (v: Change) => void }) {
  const files = s.files.filter((f) => /\.(tsv|csv)$/i.test(f.path));
  const [file, setFile] = useState(s.test?.file || files[0]?.path || "");
  const [mode, setMode] = useState(s.test?.mode || "drop-max");
  const [column, setColumn] = useState(s.test?.column || "");
  const [row, setRow] = useState(String(s.test?.row || 1));
  const [value, setValue] = useState(s.test?.value || "");
  const needsRow = ["replace", "drop-row"].includes(mode),
    needsColumn = mode !== "drop-row";
  const valid =
    file &&
    (!needsColumn || !!column.trim()) &&
    (!needsRow || (Number.isInteger(+row) && +row >= 1)) &&
    (mode !== "replace" || value.trim());
  return (
    <Modal
      title="Test one change"
      close={close}
      actions={
        <>
          <Button onClick={close}>Cancel</Button>
          <Button
            appearance="primary"
            disabled={!valid}
            onClick={() =>
              run({
                file,
                mode,
                column: needsColumn ? column : undefined,
                row: needsRow ? +row : undefined,
                value: mode === "replace" ? value : undefined,
              })
            }
          >
            Run test
          </Button>
        </>
      }
    >
      {!files.length ? (
        <p>This study has no CSV or TSV file. Import a package with a data table to test a change.</p>
      ) : (
        <>
          <p>
            Change one copy of the data. Keep the same code, repair and comparison rules as the selected
            run.
          </p>
          <Field label="Data file">
            <Select value={file} onChange={(_, d) => setFile(d.value)}>
              {files.map((f) => (
                <option key={f.path}>{f.path}</option>
              ))}
            </Select>
          </Field>
          <Field label="Change">
            <Select value={mode} onChange={(_, d) => setMode(d.value)}>
              <option value="drop-max">Omit the row with the highest value</option>
              <option value="drop-min">Omit the row with the lowest value</option>
              <option value="drop-row">Omit a specific row</option>
              <option value="replace">Replace one value</option>
            </Select>
          </Field>
          {needsColumn && (
            <Field label="Column name" hint="Use the exact text from the header.">
              <Input value={column} onChange={(_, d) => setColumn(d.value)} />
            </Field>
          )}
          {needsRow && (
            <Field label="Row number" hint="The first row after the header is 1.">
              <Input type="number" min="1" value={row} onChange={(_, d) => setRow(d.value)} />
            </Field>
          )}
          {mode === "replace" && (
            <Field label="Replacement value">
              <Input value={value} onChange={(_, d) => setValue(d.value)} />
            </Field>
          )}
        </>
      )}
    </Modal>
  );
}
