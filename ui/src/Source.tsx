import { useState, useEffect } from "react";
import {
  Button,
  Field,
  Input,
  Select,
  Spinner,
  MessageBar,
  MessageBarBody,
} from "@fluentui/react-components";
import {
  Open20Regular,
  Add20Regular,
  Delete20Regular,
  Edit20Regular,
  Play20Filled,
} from "@fluentui/react-icons";
import {
  call,
  apiError,
  format,
  type Metric,
  type Study,
  type Run,
  type Detail,
  type Job,
  when,
  label,
  seconds,
} from "./api";
import { Modal, IconButton, Status } from "./design";
import { Diff } from "./Results";

type PlanRow = {
  key: string;
  value: string;
  locator: string;
  label: string;
  unit: string;
  mode: "exact" | "digits" | "tolerance";
  rule: string;
};
function draft(c?: Metric): PlanRow {
  return {
    key: c?.key ?? "",
    value: c?.expectedText ?? String(c?.expected ?? ""),
    locator: c?.locator ?? "",
    label: c?.label ?? "",
    unit: c?.unit ?? "",
    mode: c?.digits != null ? "digits" : c?.tolerance ? "tolerance" : "exact",
    rule: String(c?.digits ?? c?.toleranceText ?? c?.tolerance ?? 0),
  };
}
function validNumber(text: string) {
  return (
    /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text.trim()) &&
    Number.isFinite(+text) &&
    (Number(text) !== 0 || !/[1-9]/.test(text.split(/e/i)[0]))
  );
}
function Plan({
  d,
  close,
  save,
}: {
  d: Detail;
  close: () => void;
  save: (entry: string, rows: Metric[]) => void;
}) {
  const { study: s, run: r } = d;
  const [entry, setEntry] = useState(s.entry);
  const [rows, setRows] = useState<PlanRow[]>(s.claims.length ? s.claims.map(draft) : [draft()]);
  const [err, error] = useState("");
  const [query, search] = useState("");
  const [suggestions, suggest] = useState(d.candidates);
  const [looking, loading] = useState(false);
  useEffect(() => {
    if (!query.trim()) {
      suggest(d.candidates);
      loading(false);
      return;
    }
    let active = true;
    loading(true);
    const timer = setTimeout(async () => {
      try {
        const values = await call<Detail["candidates"]>("findings", { study: s.id, query });
        if (active) suggest(values);
      } catch (e) {
        if (active) {
          suggest([]);
          error(apiError(e));
        }
      } finally {
        if (active) loading(false);
      }
    }, 240);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, s.id, d.candidates]);
  const set = (i: number, change: Partial<PlanRow>) => {
    setRows(rows.map((old, j) => (i === j ? { ...old, ...change } : old)));
    error("");
  };
  const submit = () => {
    const out: Metric[] = [];
    for (const row of rows) {
      if (!row.key.trim() || !validNumber(row.value) || !row.locator.trim())
        return error("For each check, enter an output key, a reported number and its location.");
      if (row.mode === "digits" && (!/^\d+$/.test(row.rule) || +row.rule > 15))
        return error("Enter a whole number of decimal places from 0 to 15.");
      if (row.mode === "tolerance" && (!validNumber(row.rule) || +row.rule < 0))
        return error("Enter a tolerance of zero or more.");
      // The CLI validates precision and comparison rules before saving the plan.

      out.push({
        key: row.key.trim(),
        expected: row.value.trim(),
        locator: row.locator.trim(),
        label: row.label.trim() || undefined,
        unit: row.unit.trim() || undefined,
        digits: row.mode === "digits" ? +row.rule : undefined,
        tolerance:
          row.mode === "tolerance"
            ? row.rule.trim()
            : row.mode === "exact" && s.claims.find((c) => c.key === row.key)?.tolerance === 0
              ? 0
              : undefined,
      });
    }
    if (new Set(out.map((x) => x.key)).size !== out.length)
      return error("Each output key can appear only once.");
    save(entry, out);
  };
  const values = Object.keys(r?.values || {});
  return (
    <Modal
      large
      title="Set up the comparison"
      close={close}
      actions={
        <>
          <Button onClick={close}>Cancel</Button>
          <Button appearance="primary" onClick={submit}>
            Save comparison
          </Button>
        </>
      }
    >
      <p>
        Match a printed output key to a number in the paper. New rules apply to future runs. Saved runs keep
        their own rules.
      </p>
      <Field label="Python entry file">
        <Select value={entry} onChange={(_, v) => setEntry(v.value)}>
          {s.files
            .filter((x) => /\.(py|ipynb)$/i.test(x.path))
            .map((f) => (
              <option key={f.path}>{f.path}</option>
            ))}
        </Select>
      </Field>
      {values.length > 0 && (
        <p className="muted safe">Keys from this run · {values.slice(0, 16).join(", ")}</p>
      )}
      {d.candidates.length > 0 && (
        <Field
          label="Search the paper"
          hint={
            looking
              ? "Searching…"
              : suggestions.length
                ? "Choose a result under each measure. Check the original paper before saving."
                : "No matching numbers found. Try another phrase or enter a value manually."
          }
        >
          <Input
            value={query}
            maxLength={180}
            placeholder="Search for a label, page or value"
            onChange={(_, v) => search(v.value)}
          />
        </Field>
      )}
      {rows.map((row, i) => (
        <section key={i} className="editMetric stack">
          <div className="spread">
            <h3>Measure {i + 1}</h3>
            {rows.length > 1 && (
              <IconButton
                text={"Remove measure " + (i + 1)}
                icon={<Delete20Regular />}
                click={() => setRows(rows.filter((_, j) => i !== j))}
              />
            )}
          </div>
          {suggestions.length > 0 && (
            <Field label="Numbers detected in the paper">
              <Select
                aria-label={"Paper suggestion " + (i + 1)}
                value=""
                disabled={looking}
                onChange={(_, v) => {
                  const c = suggestions[Number(v.value)];
                  if (v.value !== "" && c) set(i, { value: c.number, locator: c.location });
                }}
              >
                <option value="">Enter manually or choose a number</option>
                {suggestions.map((c, j) => (
                  <option key={j} value={j}>
                    {c.number} · {c.location} · {c.excerpt.slice(0, 105)}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <div className="fields">
            <Field label="Output key" required>
              <Input value={row.key} placeholder="gap" onChange={(_, v) => set(i, { key: v.value })} />
            </Field>
            <Field label="Reported value" required>
              <Input value={row.value} placeholder="0.42" onChange={(_, v) => set(i, { value: v.value })} />
            </Field>
            <Field label="Location in paper" required>
              <Input
                value={row.locator}
                placeholder="Table 2, page 4"
                onChange={(_, v) => set(i, { locator: v.value })}
              />
            </Field>
            <Field label="Measure name">
              <Input
                value={row.label}
                placeholder="Score gap"
                onChange={(_, v) => set(i, { label: v.value })}
              />
            </Field>
            <Field label="Unit">
              <Input value={row.unit} placeholder="points" onChange={(_, v) => set(i, { unit: v.value })} />
            </Field>
            <Field label="Comparison rule">
              <Select
                value={row.mode}
                onChange={(_, v) => set(i, { mode: v.value as PlanRow["mode"], rule: "0" })}
              >
                <option value="exact">Exact match</option>
                <option value="digits">Round the output</option>
                <option value="tolerance">Absolute tolerance</option>
              </Select>
            </Field>
            {row.mode !== "exact" && (
              <Field label={row.mode === "digits" ? "Decimal places" : "Maximum difference"}>
                <Input value={row.rule} onChange={(_, v) => set(i, { rule: v.value })} />
              </Field>
            )}
          </div>
        </section>
      ))}
      <Button
        icon={<Add20Regular />}
        disabled={rows.length >= 32}
        onClick={() => setRows([...rows, draft()])}
      >
        Add measure
      </Button>
      {err && (
        <MessageBar intent="error">
          <MessageBarBody>{err}</MessageBarBody>
        </MessageBar>
      )}
    </Modal>
  );
}
function FileView({ s }: { s: Study }) {
  const [file, setFile] = useState("");
  const [body, setBody] = useState<string>();
  const [problem, issue] = useState("");
  useEffect(() => {
    let active = true;
    setBody(undefined);
    issue("");
    void call<string>("source", { study: s.id, file: file || undefined })
      .then((t) => {
        if (active) setBody(t);
      })
      .catch((e) => {
        if (active) issue(apiError(e));
      });
    return () => {
      active = false;
    };
  }, [file, s.id]);
  const hash = file ? s.files.find((f) => f.path === file)?.sha256 : s.paperHash;
  function preview(text: string) {
    if (file.endsWith(".ipynb")) {
      try {
        const raw = JSON.parse(text);
        if (Array.isArray(raw.cells))
          return raw.cells
            .map(
              (cell: any, i: number) =>
                "[" +
                (i + 1) +
                "] " +
                cell.cell_type +
                "\n" +
                (Array.isArray(cell.source) ? cell.source.join("") : cell.source),
            )
            .join("\n\n");
      } catch {
        /* Show the raw notebook if it is incomplete. */
      }
    }
    return text.replaceAll("\f", "\n\n────────────\n\n");
  }
  return (
    <section className="stack file-view">
      <Field label="Preview">
        <Select value={file} onChange={(_, v) => setFile(v.value)}>
          <option value="">Paper text</option>
          {s.files.map((f) => (
            <option key={f.path}>{f.path}</option>
          ))}
        </Select>
      </Field>
      {problem ? (
        <p role="alert">{problem}</p>
      ) : body === undefined ? (
        <Spinner size="small" />
      ) : (
        <pre className={file ? "" : "paper-text"} tabIndex={0} aria-label="File preview">
          {preview(body) || "No selectable text. Check the original document."}
        </pre>
      )}
      <details>
        <summary>File details</summary>
        <p className="small safe">SHA-256 · {hash}</p>
        <p>
          {file
            ? "Preview includes the first 240,000 characters."
            : "PDF text may omit figures, formulas or table layout."}
        </p>
      </details>
    </section>
  );
}
export function Source({
  d,
  plan,
  run,
}: {
  d: Detail;
  plan: (entry: string, claims: Metric[]) => Promise<void>;
  run: () => void;
}) {
  const { study: s } = d;
  const [editing, edit] = useState(false);
  return (
    <div className="split source">
      <div className="stack">
        <h2>Paper and files</h2>
        {s.citation && <p className="safe">{s.citation}</p>}
        {(s.example === "django" || s.example === "debt") && (
          <Button appearance="subtle" icon={<Open20Regular />} onClick={() => void call("openPaper", { example: s.example })}>
            {s.example === "debt" ? "Read the authors’ correction" : "Read the paper in your browser"}
          </Button>
        )}
        {s.warnings.map((w, i) => (
          <MessageBar key={i} intent="warning">
            <MessageBarBody>{w}</MessageBarBody>
          </MessageBar>
        ))}
        <FileView s={s} />
      </div>
      <aside className="inspector stack">
        <h2>Next run</h2>
        <p className="safe">{s.entry}</p>
        {s.planRevision > 0 && <small>Comparison revision {s.planRevision}</small>}
        <p className="muted">
          {s.files.length} files · {s.excluded} excluded
        </p>
        {s.claims.length ? (
          <dl className="checks">
            {s.claims.map((c) => (
              <div key={c.key}>
                <dt>
                  {c.label || c.key} · {c.expectedText ?? String(c.expected)} {c.unit}
                </dt>
                <dd>{c.locator}</dd>
                <dd>
                  {c.key} · {c.rule}
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          <p>
            Select a number in the paper and the corresponding output key. You can also run the code first
            to see what it prints.
          </p>
        )}
        <Button
          appearance={s.claims.length ? "secondary" : "primary"}
          icon={<Edit20Regular />}
          onClick={() => edit(true)}
        >
          {s.claims.length ? "Edit comparison" : "Set comparison rules"}
        </Button>
        <Button
          icon={<Play20Filled />}
          appearance={s.claims.length ? "primary" : "secondary"}
          onClick={run}
        >
          {s.claims.length ? "Run study" : "Run without checks"}
        </Button>
        <details>
          <summary>Supported output</summary>
          <p>
            Use a unique line such as <code>gap = 0.42</code>, a JSON object with numeric values, or a
            single number with the key <code>result</code>.
          </p>
        </details>
      </aside>
      {editing && (
        <Plan
          d={d}
          close={() => edit(false)}
          save={async (entry, rows) => {
            await plan(entry, rows);
          }}
        />
      )}
    </div>
  );
}
export function Log({
  d,
  select,
  replay,
}: {
  d: Detail;
  select: (id: string) => void;
  replay: () => void;
}) {
  const a = d.run!;
  return (
    <div className="split log">
      <div className="stack">
        <div className="spread wrap">
          <h2>{label[a.kind]}</h2>
          <Status state={a.status} text={a.status === "sensitivity" ? "Complete" : undefined} />
        </div>
        <p className="safe">{a.summary}</p>
        {a.applied && <Diff fix={a.applied} />}
        {a.change && <p className="safe">{a.change}</p>}
        {a.execution.error && <p className="warn safe">{a.execution.error}</p>}
        <h3>Output</h3>
        <pre tabIndex={0} aria-label="Standard output">
          {a.execution.stdout || "No printed output."}
        </pre>
        {!!a.execution.stderr && (
          <>
            <h3>Traceback and messages</h3>
            <pre tabIndex={0} aria-label="Standard error">
              {a.execution.stderr}
            </pre>
          </>
        )}
        <Button onClick={replay}>Replay this run</Button>
        <details>
          <summary>Execution details</summary>
          <dl className="meta">
            {[
              ["Run", a.id],
              ["Created", when(a.created)],
              ["Replayed from", a.replayOf],
              ["File", a.entry],
              ["Runtime", a.runtime],
              ["Version", a.engineVersion],
              ["Exit code", String(a.execution.exitCode)],
              ["Duration", seconds(a.execution.milliseconds)],
              ["Time limit", a.timeout + " s"],
              ["Rule", a.ruleId],
              ["Snapshot", a.snapshot],
              ["Input hash", a.inputHash],
            ].map(([k, v]) =>
              v ? (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ) : null,
            )}
          </dl>
        </details>
      </div>
      <aside className="inspector">
        <h2>All runs</h2>
        {d.history.map((h) => (
          <button
            className="listItem logItem"
            aria-current={h.id === a.id ? "true" : undefined}
            key={h.id}
            onClick={() => select(h.id)}
          >
            <strong>
              {label[h.kind]} · {h.kind === h.status ? "Complete" : label[h.status]}
            </strong>
            <small>
              {when(h.created)} · {h.id.slice(0, 6)}
            </small>
          </button>
        ))}
      </aside>
    </div>
  );
}
