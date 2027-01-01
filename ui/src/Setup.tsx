import { useState, useRef } from "react";
import {
  Button,
  Field,
  Select,
  Input,
  MessageBar,
  MessageBarBody,
  Spinner,
} from "@fluentui/react-components";
import { FolderOpen20Regular, Document20Regular, CheckmarkCircle20Regular } from "@fluentui/react-icons";
import { type Prefs, type Job, type Study, type Models, call, providerName, apiError } from "./api";
import { Modal } from "./design";
import { WorkspaceGuide } from "./Guide";

type ImportKind = "folder" | "zip" | "github";
export function ImportStudy({
  close,
  job,
  show,
}: {
  close: () => void;
  job: Job;
  show: (id: string) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [citation, setCitation] = useState("");
  const [kind, setKind] = useState<ImportKind>("folder");
  const [paper, setPaper] = useState("");
  const [path, setPath] = useState("");
  const [commit, setCommit] = useState("");
  const [error, setError] = useState("");
  async function choose(type: "paper" | "folder" | "zip") {
    try {
      setError("");
      const pick = await call<string | null>("choose", { kind: type });
      if (pick) type === "paper" ? setPaper(pick) : setPath(pick);
    } catch (e) {
      setError(apiError(e));
    }
  }
  const ok = paper && path.trim() && (kind !== "github" || /^[a-f0-9]{40}$/i.test(commit.trim()));
  const submit = () =>
    job("Importing the study", async () => {
      const study = await call<Study>("import", {
        title: name.trim() || undefined,
        citation: citation.trim() || undefined,
        paper,
        [kind]: path.trim(),
        commit: kind === "github" ? commit.trim() : undefined,
      });
      await show(study.id);
    });
  return (
    <Modal
      title="New study"
      close={close}
      actions={
        <>
          <Button onClick={close}>Cancel</Button>
          <Button appearance="primary" disabled={!ok} onClick={submit}>
            {kind === "github" ? "Download and import" : "Import study"}
          </Button>
        </>
      }
    >
      <p>
        Choose the paper and the code that produced its results. Adaptive saves a local copy before you run
        anything.
      </p>
      <Field label="Study name" hint="Leave blank to use the name of the paper file.">
        <Input maxLength={150} value={name} onChange={(_, d) => setName(d.value)} />
      </Field>
      <div className="pick">
        <Button icon={<Document20Regular />} onClick={() => choose("paper")}>
          Choose paper
        </Button>
        <span className="muted safe">{paper || "PDF, Markdown or text"}</span>
      </div>
      <Field label="Code and data">
        <Select
          value={kind}
          onChange={(_, d) => {
            setKind(d.value as ImportKind);
            setPath("");
          }}
        >
          <option value="folder">Local folder</option>
          <option value="zip">ZIP archive</option>
          <option value="github">Public GitHub repository</option>
        </Select>
      </Field>
      {kind === "github" ? (
        <>
          <Field
            label="Repository"
            hint="This sends the repository and commit to GitHub. Your paper stays here."
          >
            <Input placeholder="owner/repository" value={path} onChange={(_, d) => setPath(d.value)} />
          </Field>
          <Field label="Full commit ID" hint="Use the 40-character ID to fix the version.">
            <Input value={commit} onChange={(_, d) => setCommit(d.value)} />
          </Field>
        </>
      ) : (
        <div className="pick">
          <Button icon={<FolderOpen20Regular />} onClick={() => choose(kind)}>
            {kind === "zip" ? "Choose ZIP" : "Choose folder"}
          </Button>
          <span className="muted safe">{path || "Include a .py or .ipynb file."}</span>
        </div>
      )}
      <Field label="Citation (optional)">
        <Input
          value={citation}
          onChange={(_, d) => setCitation(d.value)}
          placeholder="Author, title, year or DOI"
          maxLength={450}
        />
      </Field>
      <p className="muted">
        For small Python studies with local data and standard libraries. Limit each file to 16 MiB and the
        package to 48 MiB.
      </p>
      {error && <p role="alert">{error}</p>}
    </Modal>
  );
}

type SetupProps = {
  models: Models;
  theme: Prefs["theme"];
  update: (m: Models) => void;
  changeTheme: (p: Prefs) => void;
  dialog: boolean;
  done: () => void;
};
export function Settings({ models, theme, update, changeTheme, dialog, done }: SetupProps) {
  const [selected, select] = useState(models.provider);
  const [chat, setChat] = useState(models.chatModel === "antigravity-default" ? "" : models.chatModel);
  const [decision, setDecision] = useState(
    models.decisionModel === "antigravity-default" ? "gemini-decision-2" : models.decisionModel,
  );
  const [voice, setVoice] = useState(models.voiceModel);
  const [forget, setForget] = useState(false);
  const [warning, setWarning] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const key = useRef<HTMLInputElement>(null);
  async function persist(clear = false) {
    setWarning("");
    setMessage("");
    setSaving(true);
    try {
      const gemini = selected === "gemini";
      const args = clear
        ? { approve: true }
        : {
            provider: selected,
            ...(gemini
              ? {
                  apiKey: key.current?.value.trim() || undefined,
                  chatModel: chat.trim() || undefined,
                  decisionModel: decision,
                  voiceModel: voice,
                }
              : {}),
          };
      if (key.current) key.current.value = "";
      const status = await call<Models>(clear ? "forget" : "configure", args);
      select(status.provider);
      update(status);
      setForget(false);
      setMessage(
        clear
          ? "Saved provider settings removed. Environment variables are unchanged."
          : "Saved. Adaptive will ask before sharing study information.",
      );
      if (dialog) done();
    } catch (e) {
      setWarning(apiError(e));
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="stack setup">
      {!dialog && (
        <>
          <h2>Appearance</h2>
          <Field label="Theme" orientation="horizontal">
            <Select
              value={theme}
              onChange={async (_, d) => {
                try {
                  changeTheme(await call<Prefs>("preferences", { theme: d.value }));
                } catch (e) {
                  setWarning(apiError(e));
                }
              }}
            >
              <option value="system">Use Windows setting</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </Select>
          </Field>
          <hr />
          <h2>Assistant</h2>
        </>
      )}
      {dialog && models.provider === "offline" ? (
        <p>
          Choose offline guidance, use a signed-in Antigravity CLI, or save a Gemini key once. You can
          change this in Settings.
        </p>
      ) : (
        <p className="muted">
          Current provider · {providerName(models)}
          {models.provider !== "offline"
            ? " · " + (models.configured ? "Configured locally" : "Setup required")
            : ""}
        </p>
      )}
      <Field label="Provider">
        <Select
          value={selected}
          onChange={(_, d) => {
            select(d.value as Models["provider"]);
            setWarning("");
            setMessage("");
          }}
        >
          <option value="offline">Offline · Local guidance</option>
          <option value="gemini">Gemini · Chat, decisions and voice</option>
          <option value="antigravity">Antigravity CLI · Chat and decisions</option>
        </Select>
      </Field>
      {selected === "offline" && (
        <p>Get short explanations from the run record. All calculations and comparisons work offline.</p>
      )}
      {selected === "gemini" && (
        <>
          <Field
            label="Gemini API key"
            hint={
              models.hasGeminiKey
                ? "Leave blank to keep the key from " +
                  (models.keySource === "windows" ? "Windows." : models.keySource + ".")
                : "Windows protects this key for your user account. Enter it once."
            }
          >
            <Input
              ref={key}
              type="password"
              autoComplete="off"
              spellCheck={false}
              placeholder={models.hasGeminiKey ? "Saved key available" : "Enter your key"}
            />
          </Field>
          <details>
            <summary>Model settings</summary>
            <div className="stack pad-top">
              <Field label="Chat model ID">
                <Input
                  value={chat}
                  placeholder="Keep current Gemini model"
                  onChange={(_, d) => setChat(d.value)}
                />
              </Field>
              <Field label="Decision model">
                <Select value={decision} onChange={(_, d) => setDecision(d.value)}>
                  <option value="gemini-decision-2">Gemini Decision 2</option>
                  <option value="gemini-decision-1">Gemini Decision 1</option>
                </Select>
              </Field>
              <Field label="Voice model">
                <Select value={voice} onChange={(_, d) => setVoice(d.value)}>
                  <option value="gemini-live-1">Gemini Live 1</option>
                  <option value="gemini-live-duplex-1">Gemini Live Duplex 1</option>
                </Select>
              </Field>
            </div>
          </details>
        </>
      )}
      {selected === "antigravity" && (
        <p>
          {models.hasAntigravity
            ? "Adaptive found the Antigravity CLI. It will use your signed-in account and default model."
            : "Install the Antigravity CLI and sign in with agy before you select it."}{" "}
          Voice requires Gemini.
        </p>
      )}
      {selected !== "offline" && (
        <p className="muted">
          Saving only checks local settings. Online use can cost money. The provider receives your message
          and a summary of the selected run. Voice also sends microphone audio.
        </p>
      )}
      {warning && (
        <MessageBar intent="error">
          <MessageBarBody>{warning}</MessageBarBody>
        </MessageBar>
      )}
      {message && (
        <MessageBar intent="success">
          <MessageBarBody>{message}</MessageBarBody>
        </MessageBar>
      )}
      <div className="row wrap">
        <Button
          appearance="primary"
          disabled={saving}
          icon={saving ? <Spinner size="tiny" /> : <CheckmarkCircle20Regular />}
          onClick={() => persist()}
        >
          {dialog && selected === "offline" ? "Continue offline" : "Save settings"}
        </Button>
        {dialog && selected !== "offline" && (
          <Button disabled={saving} onClick={done}>
            Cancel
          </Button>
        )}
        {(models.provider !== "offline" || models.keySource === "windows") && (
          <Button appearance="subtle" disabled={saving} onClick={() => setForget(true)}>
            Forget provider
          </Button>
        )}
      </div>
      {forget && (
        <Modal
          title="Remove saved settings?"
          close={() => setForget(false)}
          actions={
            <>
              <Button onClick={() => setForget(false)}>Cancel</Button>
              <Button appearance="primary" onClick={() => persist(true)}>
                Remove settings
              </Button>
            </>
          }
        >
          <p>
            This deletes the saved key and returns Adaptive to offline mode. It leaves studies, environment
            variables and the external account unchanged.
          </p>
        </Modal>
      )}
      {!dialog && (
        <>
          <hr />
          <h2>About Adaptive</h2>
          <p>Adaptive Replication Engine · 0.1.1</p>
          <p className="muted">
            The local engine runs supported Python files in an isolated copy. The assistant can explain a
            run or suggest a next step. Only you can approve a change.
          </p>
          <WorkspaceGuide />
        </>
      )}
    </div>
  );
}
