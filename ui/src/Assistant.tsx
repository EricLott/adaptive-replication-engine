import { useEffect, useState, useRef } from "react";
import {
  AssistantRuntimeProvider,
  ThreadPrimitive,
  ComposerPrimitive,
  MessagePrimitive,
  useLocalRuntime,
  type ChatModelAdapter,
} from "@assistant-ui/react";
import { Button, Switch, Spinner, Dialog, DialogSurface, DialogTitle } from "@fluentui/react-components";
import {
  Send20Filled,
  Mic20Regular,
  Dismiss20Regular,
  CompassNorthwest20Regular,
  Settings20Regular,
  ArrowRight20Regular,
} from "@fluentui/react-icons";
import { call, providerName, apiError, type Models, type Detail } from "./api";
import { IconButton, useReturnFocus } from "./design";
import { Voice } from "./Voice";

type Args = { study: string; run?: string };
type Decision = {
  choice: string;
  confidence?: number;
  model: string;
  inputTokens?: number;
  outputTokens?: number;
};
type Answer = { text: string; model: string; inputTokens?: number; outputTokens?: number };
const choices: Record<string, string> = {
  review: "Review the source",
  run: "Set up a run",
  repair: "Review the repair",
  report: "Prepare a report",
  sensitivity: "Plan a sensitivity test",
};

function EvidenceMessage() {
  return (
    <MessagePrimitive.Root className="message answer">
      <strong>Adaptive</strong>
      <div>
        <MessagePrimitive.Parts />
      </div>
    </MessagePrimitive.Root>
  );
}
function MyMessage() {
  return (
    <MessagePrimitive.Root className="message mine">
      <strong>You</strong>
      <div>
        <MessagePrimitive.Parts />
      </div>
    </MessagePrimitive.Root>
  );
}
function Chat({ args, online, detail }: { args: Args; online: boolean; detail: Detail }) {
  const history = useRef<{ question: string; answer: string }[]>([]);
  const composer = useRef<HTMLTextAreaElement>(null);
  // A quick question disappears after the first message. Keep keyboard focus inside the dialog.
  const focusComposer = () => composer.current?.focus({ preventScroll: true });
  const prompts = detail.run
    ? [
        detail.run.status === "blocked" ? "Why did the run stop?" : "What does the result mean?",
        detail.run.suggestion || detail.run.applied
          ? "What changed in the repair?"
          : "What would be shared online?",
        "What should I check next?",
      ]
    : ["What should I check first?", "What would be shared online?"];
  const adapter: ChatModelAdapter = {
    async run({ messages }) {
      const last = messages.at(-1);
      const question =
        last?.content
          .filter((p) => p.type === "text")
          .map((p) => p.text)
          .join("\n") ?? "";
      let text: string;
      try {
        const result = await call<Answer>("ask", {
          ...args,
          online,
          question,
          conversation: online ? history.current : undefined,
        });
        if (online)
          history.current = [
            ...history.current.slice(-2),
            { question: question.slice(0, 2048), answer: result.text.slice(0, 2048) },
          ];
        text =
          result.text +
          (online
            ? "\n\n" +
              result.model +
              (result.inputTokens != null && result.outputTokens != null
                ? " · " + result.inputTokens + " input and " + result.outputTokens + " output tokens"
                : "")
            : "");
      } catch (e) {
        text = apiError(e);
      }
      return { content: [{ type: "text", text }] };
    },
  };
  const runtime = useLocalRuntime(adapter);
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <ThreadPrimitive.Root className="thread">
        <ThreadPrimitive.Viewport className="conversation">
          <ThreadPrimitive.Empty>
            <div className="prompts">
              <p>Ask about this run</p>
              {prompts.map((q) => (
                <ThreadPrimitive.Suggestion key={q} prompt={q} send className="prompt" onClick={focusComposer}>
                  {q}
                </ThreadPrimitive.Suggestion>
              ))}
            </div>
          </ThreadPrimitive.Empty>
          <ThreadPrimitive.Messages
            components={{ UserMessage: MyMessage, AssistantMessage: EvidenceMessage }}
          />
          <ThreadPrimitive.If running>
            <Spinner size="tiny" label="Reading the evidence" />
          </ThreadPrimitive.If>
        </ThreadPrimitive.Viewport>
        <ComposerPrimitive.Root className="composer">
          <ComposerPrimitive.Input
            ref={composer}
            aria-label="Your question"
            maxLength={8192}
            placeholder="Ask about this result"
            rows={2}
          />
          <ComposerPrimitive.Send aria-label="Send question" onClick={focusComposer}>
            <Send20Filled />
          </ComposerPrimitive.Send>
        </ComposerPrimitive.Root>
      </ThreadPrimitive.Root>
    </AssistantRuntimeProvider>
  );
}

type AssistantProps = {
  d: Detail;
  models: Models;
  close: () => void;
  settings: () => void;
  advice: (action: string) => void;
};
export function Assistant({ d, models, close, settings, advice }: AssistantProps) {
  useReturnFocus();
  const [online, setOnline] = useState(false);
  const [voice, setVoice] = useState(false);
  const [context, setContext] = useState("");
  const [thinking, setThinking] = useState(false);
  const [decision, setDecision] = useState<Decision>();
  const [issue, error] = useState("");
  const args = { study: d.study.id, run: d.run?.id };
  useEffect(() => {
    call<string>("context", args)
      .then((c) => setContext(JSON.stringify(JSON.parse(c), null, 2)))
      .catch((e) => error(apiError(e)));
  }, [args.study, args.run]);
  async function decide() {
    error("");
    setThinking(true);
    setDecision(undefined);
    try {
      setDecision(await call<Decision>("decide", { ...args, online }));
    } catch (e) {
      error(apiError(e));
    } finally {
      setThinking(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(_, v) => {
        if (!v.open) close();
      }}
    >
      <DialogSurface className="ask-panel">
        <div className="spread">
          <DialogTitle>Ask Adaptive</DialogTitle>
          <div className="row">
            <IconButton
              text="Assistant settings"
              icon={<Settings20Regular />}
              click={settings}
              disabled={voice}
            />
            <IconButton text="Close assistant" icon={<Dismiss20Regular />} click={close} />
          </div>
        </div>
        <p className="muted ellipsis">
          {d.study.title} · {d.run?.id.slice(0, 8) || "Before first run"}
        </p>
        {voice && <Voice {...args} done={() => setVoice(false)} />}
        <div className="ai-body" hidden={voice}>
          <div className="ai-mode">
            {models.configured ? (
              <Switch
                label={"Use " + providerName(models) + " in this panel"}
                checked={online}
                disabled={thinking}
                onChange={(_, v) => {
                  setOnline(v.checked);
                  setDecision(undefined);
                  error("");
                }}
              />
            ) : (
              <div className="spread">
                <strong>Offline guidance</strong>
                <Button appearance="transparent" onClick={settings}>
                  Connect provider
                </Button>
              </div>
            )}
            <p className="small">
              {online
                ? "Chat sends your message, up to three prior exchanges and the evidence summary. Decisions use the summary only. Charges may apply."
                : "Local rules use this run only. Questions and answers stay on this device."}
            </p>
            <details>
              <summary>Evidence summary</summary>
              <pre>{context || "Loading…"}</pre>
            </details>
          </div>
          <div className="row wrap">
            <Button
              icon={thinking ? <Spinner size="tiny" /> : <CompassNorthwest20Regular />}
              onClick={decide}
              disabled={thinking}
              disabledFocusable={thinking}
              aria-busy={thinking}
            >
              Suggest next step
            </Button>
            <Button
              icon={<Mic20Regular />}
              onClick={models.voiceAvailable ? () => setVoice(true) : settings}
            >
              {models.voiceAvailable ? "Voice" : "Set up voice"}
            </Button>
          </div>
          {decision && (
            <div className="choice">
              <span className="small">
                {decision.model === "local rules" ? "Based on this run" : decision.model}
                {decision.confidence != null
                  ? " · " + Math.round(decision.confidence * 100) + "% model confidence"
                  : ""}
              </span>
              <Button
                appearance="transparent"
                iconPosition="after"
                icon={<ArrowRight20Regular />}
                onClick={() => advice(decision.choice)}
              >
                {choices[decision.choice]}
              </Button>
            </div>
          )}
          {issue && <p role="alert">{issue}</p>}
          <Chat args={args} online={online} key={String(online)} detail={d} />
          <span className="small">
            {online ? "Check AI answers against the run. " : ""}Switching modes or closing this panel clears
            the chat.
          </span>
        </div>
      </DialogSurface>
    </Dialog>
  );
}
