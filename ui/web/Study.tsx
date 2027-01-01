import { useState } from "react";
import {
  ArrowUpRight20Regular,
  BookOpen20Regular,
  Checkmark16Regular,
  Table20Regular,
  DocumentPdf24Regular,
  ArrowRight20Regular,
  Info20Regular,
  ArrowCounterclockwise20Regular,
} from "@fluentui/react-icons";

export const paperLink =
  "https://carmenreinhart.com/wp-content/uploads/2020/02/growth_in_time_debt_aer.pdf#page=3";
export const correctionLink = "https://carmenreinhart.com/wp-content/uploads/2020/02/36_data.pdf#page=8";
export const bookLink =
  "https://web.archive.org/web/20181126010623id_/http://www.carmenreinhart.com/user_uploads/data/41_data.xlsx";
export type Row = { row: number; country: string; years: number; mean: string };
export type Status = {
  rows: Row[];
  gemini: boolean;
  engine: boolean;
  model: string;
  hash: string;
  local: boolean;
};
export function Spark() {
  return (
    <svg className="spark" viewBox="0 0 44 44" aria-hidden="true">
      <defs>
        <linearGradient id="prism" x1=".04" y1=".9" x2=".84" y2=".16">
          <stop stopColor="#f05b73" />
          <stop offset=".32" stopColor="#8860fa" />
          <stop offset=".72" stopColor="#3777f5" />
          <stop offset="1" stopColor="#52c5ec" />
        </linearGradient>
      </defs>
      <path d="M22 0Q24 20 44 22Q24 24 22 44Q20 24 0 22Q20 20 22 0" fill="url(#prism)" />
    </svg>
  );
}
export function Top({ step, guide, reset }: { step: number; guide: () => void; reset: () => void }) {
  return (
    <header>
      <div className="nav shell">
        <a className="brand" href="#lab" aria-label="Return to the blind review">
          <img width="35" height="35" src="./adaptive.svg" alt="" />
          Adaptive
        </a>
        <ol className="steps">
          {["Read paper", "Review test", "Verify result"].map((s, i) => (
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
            <button className="ghost" onClick={reset} aria-label="Start over" title="Start over">
              <ArrowCounterclockwise20Regular />
            </button>
          )}
          <button className="ghost" onClick={guide}>
            <Info20Regular /> Guide
          </button>
        </div>
      </div>
    </header>
  );
}
export function Title() {
  return (
    <div className="title">
      <div>
        <h1>Growth in a Time of Debt</h1>
        <p>
          Reinhart &amp; Rogoff <span>·</span> American Economic Review <span>·</span> 2010
        </p>
      </div>
      <a href={paperLink} target="_blank" rel="noreferrer">
        View paper <ArrowUpRight20Regular />
      </a>
    </div>
  );
}
const bars = [
  ["Below 30%", 4.1, 4.2, 443],
  ["30–60%", 2.8, 3.0, 442],
  ["60–90%", 2.8, 2.9, 199],
  ["Above 90%", -0.1, 1.6, 96],
] as const;
function Figure() {
  const y = (n: number) => 195 - 34 * n;
  return (
    <article className="figure">
      <div className="overline">
        Figure 2 <span>/</span> Published results
      </div>
      <h2>Real GDP growth by debt level</h2>
      <p>20 advanced economies, 1946–2009</p>
      <div className="legend">
        <i /> Mean growth <i /> Median growth
      </div>
      <svg
        className="plot"
        viewBox="0 0 548 264"
        role="img"
        aria-label="Published mean growth falls from 4.1% in the lowest debt group to minus 0.1% in the highest. The highest group contains 96 country-years."
      >
        <rect x="419" width="125" height="260" rx="9" fill="#f0f4ff" />
        {[5, 4, 3, 2, 1, 0].map((n) => (
          <g key={n}>
            <text x="29" y={y(n) + 4} textAnchor="end">
              {n}%
            </text>
            <path d={"M40 " + y(n) + "H540"} stroke={n ? "#e5e9ef" : "#8c97a9"} />
          </g>
        ))}
        {bars.map(([name, mean, median, count], i) => {
          const x = 100 + i * 127;
          return (
            <g key={name}>
              {[mean, median].map((v, k) => (
                <g key={k}>
                  <rect
                    x={x - 31 + 33 * k}
                    y={Math.min(y(v), 195)}
                    width="29"
                    height={Math.abs(v * 34)}
                    rx="2"
                    fill={k ? "#a7c9fd" : "#335ad3"}
                  />
                  <text
                    x={x - 16 + 33 * k}
                    y={v < 0 ? y(v) + 14 : y(v) - 7}
                    className={v < 0 ? "negative" : "value"}
                    textAnchor="middle"
                  >
                    {v.toFixed(1).replace("-", "−")}
                  </text>
                </g>
              ))}
              <text x={x} y="232" textAnchor="middle" className="group">
                {name}
              </text>
              <text x={x} y="250" textAnchor="middle">
                n = {count}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="axis">Public debt as a share of GDP</div>
      <div className="foot">
        Redrawn from Figure 2, p. 575. Values from the authors’{" "}
        <a href={correctionLink} target="_blank" rel="noreferrer">
          2013 correction, Table 1
        </a>
        . Each count (n) represents country-years.
      </div>
    </article>
  );
}
export function Materials({
  rows,
  endpoint,
  showBook,
}: {
  rows: Row[];
  endpoint: number;
  showBook: boolean;
}) {
  const [tab, setTab] = useState(showBook ? 1 : 0);
  return (
    <section className="panel material" aria-label="Study materials">
      <div className="tabs">
        {["Paper", "Workbook"].map((label, i) => (
          <button key={label} aria-pressed={i === tab} onClick={() => setTab(i)}>
            {i ? <Table20Regular /> : <BookOpen20Regular />}
            {label}
          </button>
        ))}
        <span>{tab ? "2013 correction" : "2010 paper"}</span>
      </div>
      {tab === 0 ? <Figure /> : <Workbook rows={rows} endpoint={endpoint} />}
    </section>
  );
}
function Workbook({ rows, endpoint }: { rows: Row[]; endpoint: number }) {
  const [all, setAll] = useState(false);
  return (
    <article className="workbook">
      <div className="overline">
        Workbook <span>/</span> Summary sheet
      </div>
      <h2>Countries above 90% debt</h2>
      <p>Each numeric country mean gets equal weight.</p>
      <div className="formula">
        <strong>L51</strong> <code>=AVERAGE(L30:L{endpoint})</code>
      </div>
      <div className="scroll" tabIndex={0} role="region" aria-label="Country data">
        <table>
          <thead>
            <tr>
              <th>Row</th>
              <th>Country</th>
              <th>Years</th>
              <th>L · Growth</th>
            </tr>
          </thead>
          <tbody>
            {rows
              .filter((r) => all || r.row >= 43)
              .map((r) => (
                <tr
                  key={r.row}
                  className={r.row > endpoint ? "out" : r.row > 44 && r.mean ? "included" : ""}
                >
                  <td>{r.row}</td>
                  <td>{r.country}</td>
                  <td>{r.years}</td>
                  <td>{r.mean ? Number(r.mean).toFixed(4).replace("-", "−") + "%" : "n.a."}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      <div className="row">
        <button className="link" onClick={() => setAll(!all)}>
          {all ? "Show last 7 rows" : "Show all 20 rows"}
        </button>
        <a href={bookLink} target="_blank" rel="noreferrer">
          Source workbook <ArrowUpRight20Regular />
        </a>
      </div>
      <div className="foot">
        Gray rows fall outside the selected range. The calculation skips cells marked n.a.
      </div>
    </article>
  );
}
export function Intro({
  status,
  read,
  manual,
}: {
  status: Status | null;
  read: () => void;
  manual: () => void;
}) {
  return (
    <div className="intro">
      <div className="gem">
        <Spark />
        Gemini
      </div>
      <h2>What should we test?</h2>
      <p>Gemini reads Figure 2 and the country data, then proposes a test for you to review.</p>
      <div className="sources">
        <div>
          <DocumentPdf24Regular />
          <div>
            <b>Original paper</b>
            <small>PDF · 6 pages</small>
          </div>
        </div>
        <div>
          <Table20Regular />
          <div>
            <b>Correction workbook</b>
            <small>Extract · 20 country rows</small>
          </div>
        </div>
      </div>
      <button className="primary" onClick={read} disabled={!status}>
        Read with Gemini <ArrowRight20Regular />
      </button>
      <p className="micro">
        {!status
          ? "Checking availability…"
          : status.gemini
            ? "Sends the public paper and table to Gemini."
            : status.local
              ? "Connect a Gemini API key to read the paper."
              : "Live analysis is unavailable on this server."}
      </p>
      <button className="link manual" onClick={manual} disabled={!status}>
        Review manually
      </button>
    </div>
  );
}
