type Obj = Record<string, unknown>;
type Message = { id: number; request: Obj };
interface Host {
  postMessage(m: Message): void;
  addEventListener(name: "message", cb: (e: MessageEvent) => void): void;
}
declare global {
  interface Window {
    chrome?: { webview?: Host };
  }
}
const host = window.chrome?.webview;
let seq = 0;
const waiting = new Map<number, { resolve: (x: any) => void; reject: (e: Error) => void }>();
host?.addEventListener("message", (e) => {
  if (e.data.voice) {
    window.dispatchEvent(new CustomEvent("are-voice", { detail: e.data.voice }));
    return;
  }
  const { id, response } = e.data;
  const op = waiting.get(id);
  if (!op) return;
  waiting.delete(id);
  if (response?.ok) op.resolve(response.data);
  else op.reject(new Error(response?.error?.message ?? "The local command failed."));
});
export function call<T = unknown>(command: string, args: Obj = {}): Promise<T> {
  if (!host) return Promise.reject(new Error("Open this view from the Adaptive desktop app."));
  return new Promise((resolve, reject) => {
    const id = ++seq;
    waiting.set(id, { resolve, reject });
    try {
      host.postMessage({ id, request: { command, ...args } });
    } catch {
      waiting.delete(id);
      reject(new Error("Unable to reach the local engine."));
    }
  });
}
export const voiceInput = (event: Obj) =>
  host?.postMessage({ id: 0, request: { command: "voiceInput", event } });
export type Prefs = { onboarded: boolean; theme: "dark" | "light" | "system" };
export type Models = {
  provider: "offline" | "gemini" | "antigravity";
  configured: boolean;
  hasGeminiKey: boolean;
  hasAntigravity: boolean;
  chatModel: string;
  decisionModel: string;
  voiceModel: string;
  voiceAvailable: boolean;
  keySource: string;
};
export type Summary = {
  id: string;
  title: string;
  kind: string;
  entry: string;
  created: string;
  latest?: string;
  status?: string;
  runs: number;
  updated: string;
};
export type Metric = {
  key: string;
  label?: string;
  expected: number | string;
  expectedText?: string;
  digits?: number;
  tolerance?: number | string;
  toleranceText?: string;
  locator: string;
  unit?: string;
  rule?: string;
};
export type Change = { file: string; mode: string; column?: string; row?: number; value?: string };
export type Study = {
  planRevision: number;
  id: string;
  title: string;
  kind: string;
  citation?: string;
  entry: string;
  example?: string;
  claims: Metric[];
  test?: Change;
  files: { path: string; bytes: number; sha256: string }[];
  snapshot: string;
  paperHash: string;
  sourceUrl?: string;
  excluded: number;
  warnings: string[];
};
export type Repair = {
  kind: string;
  before: string;
  after: string;
  from: string;
  to: string;
  reason: string;
};
export type Reading = {
  key: string;
  observed?: number;
  difference?: number;
  matched?: boolean;
  note?: string;
  raw?: string;
  rawDelta?: string;
};
export type HistoryItem = {
  id: string;
  studyId: string;
  title: string;
  created: string;
  kind: string;
  status: string;
  summary: string;
  milliseconds: number;
  parent?: string;
  replayOf?: string;
  ruleId?: string;
};
export type Run = Omit<HistoryItem, "milliseconds" | "title"> & {
  planRevision: number;
  entry: string;
  snapshot: string;
  claims: Metric[];
  execution: {
    exitCode: number;
    stdout: string;
    stderr: string;
    error?: string;
    limited: boolean;
    milliseconds: number;
  };
  readings: Reading[];
  values: Record<string, number>;
  suggestion?: Repair;
  applied?: Repair;
  variation?: Change;
  change?: string;
  inputHash: string;
  engineVersion: string;
  timeout: number;
  runtime: string;
};
export type Detail = {
  study: Study;
  history: HistoryItem[];
  run?: Run;
  trace: Run[];
  candidates: { location: string; excerpt: string; number: string }[];
  suggestedRule?: string;
};
export type Lesson = {
  id: string;
  kind: string;
  from: string;
  to: string;
  active: boolean;
  reviews: {
    study: string;
    run: string;
    snapshot: string;
    input: string;
    targetHash: string;
    time: string;
  }[];
};
export const when = (s: string) =>
  new Date(s).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
export const format = (value?: number, digits?: number) =>
  value === undefined ? "Missing" : digits == null ? value.toString() : value.toFixed(digits);
export const label: Record<string, string> = {
  original: "Original run",
  repair: "Repair",
  replay: "Replay",
  sensitivity: "Sensitivity test",
  unverified: "Unchecked",
  matched: "Match",
  different: "Different",
  blocked: "Blocked",
  review: "Needs review",
  ready: "Ready",
};
export const seconds = (ms: number) => (ms < 1000 ? ms + " ms" : (ms / 1000).toFixed(1) + " s");
export type Job = (label: string, work: () => Promise<void>) => Promise<void>;
export const providerName = (m: Models) =>
  m.provider === "gemini" ? "Gemini" : m.provider === "antigravity" ? "Antigravity" : "Offline";
export const apiError = (e: unknown) => (e instanceof Error ? e.message : "The action stopped.");
