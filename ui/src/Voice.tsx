import { useState, useRef, useEffect } from "react";
import { Button, Spinner, ProgressBar } from "@fluentui/react-components";
import {
  Mic20Regular,
  MicOff20Regular,
  CallEnd20Filled,
  SoundWaveCircle48Regular,
} from "@fluentui/react-icons";
import { call, voiceInput, apiError } from "./api";

type Caption = { source: string; text: string; id: string };
type Mode = "consent" | "connecting" | "talk" | "ending" | "end";
class AudioSession {
  context: AudioContext;
  stream?: MediaStream;
  mic?: AudioWorkletNode;
  muted = false;
  private next = 0;
  private closed = false;
  private queue = new Set<AudioBufferSourceNode>();
  constructor() {
    this.context = new AudioContext({ sampleRate: 16000 });
  }
  async begin(onLost: () => void, level: (value: number) => void) {
    if (this.closed) return;
    const input = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
    });
    if (this.closed) {
      input.getTracks().forEach((track) => track.stop());
      return;
    }
    this.stream = input;
    input.getTracks().forEach((t) => (t.onended = onLost));
    await this.context.audioWorklet.addModule("./capture.js");
    if (this.closed) return;
    const mic = new AudioWorkletNode(this.context, "adaptive-capture", { numberOfOutputs: 0 });
    this.mic = mic;
    mic.port.onmessage = (e) => {
      if (!this.muted && !this.closed) {
        const samples = new Int16Array(e.data);
        let sum = 0;
        for (const sample of samples) sum += (sample / 32768) ** 2;
        level(Math.min(1, Math.sqrt(sum / samples.length) * 5));
        voiceInput({ type: "audio", data: btoa(String.fromCharCode(...new Uint8Array(e.data))) });
      }
    };
    mic.onprocessorerror = onLost;
    this.context.createMediaStreamSource(input).connect(mic);
  }
  mute(active: boolean) {
    this.muted = active;
    this.stream?.getAudioTracks().forEach((t) => (t.enabled = !active));
    this.mic?.port.postMessage(active);
    if (active) voiceInput({ type: "mute" });
  }
  play(data: string) {
    if (this.closed) return;
    const bytes = Uint8Array.from(atob(data), (ch) => ch.charCodeAt(0));
    if (!bytes.length || bytes.length % 2) return;
    const samples = new Int16Array(bytes.buffer);
    const output = this.context.createBuffer(1, samples.length, 24000);
    output.copyToChannel(
      Float32Array.from(samples, (v) => v / 32768),
      0,
    );
    const src = this.context.createBufferSource();
    src.buffer = output;
    src.connect(this.context.destination);
    this.next = Math.max(this.next, this.context.currentTime + 0.025);
    this.queue.add(src);
    src.onended = () => this.queue.delete(src);
    src.start(this.next);
    this.next += output.duration;
  }
  interrupt() {
    this.queue.forEach((x) => {
      try {
        x.stop();
      } catch {}
    });
    this.queue.clear();
    this.next = 0;
  }
  release() {
    if (this.closed) return;
    this.closed = true;
    this.interrupt();
    this.mic?.disconnect();
    this.mic?.port.close();
    this.stream?.getTracks().forEach((t) => t.stop());
    void this.context.close();
  }
}

export function Voice({ study, run, done }: { study: string; run?: string; done: () => void }) {
  const [mode, setMode] = useState<Mode>("consent");
  const [problem, error] = useState("");
  const [muted, setMuted] = useState(false);
  const [inputLevel, setLevel] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (mode !== "talk") return;
    const start = performance.now();
    const timer = setInterval(() => setElapsed(Math.floor((performance.now() - start) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [mode]);
  const [lines, show] = useState<Caption[]>([]);
  const engine = useRef<AudioSession | null>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const clear = () => {
    engine.current?.release();
    engine.current = null;
  };
  const end = (problem = "") => {
    if (engine.current) voiceInput({ type: problem ? "cancel" : "stop" });
    clear();
    error(problem);
    setMode(problem ? "end" : "ending");
  };
  const start = async () => {
    try {
      setMode("connecting");
      const audio = new AudioSession();
      engine.current = audio;
      await audio.context.resume();
      if (engine.current === audio) await call("voiceStart", { study, run, online: true });
    } catch (e) {
      clear();
      error(apiError(e));
      setMode("end");
    }
  };
  useEffect(() => {
    const event = async (e: Event) => {
      const v = (e as CustomEvent).detail;
      const s = engine.current;
      if (v.type === "ended" || v.type === "error") {
        clear();
        if (v.type === "error") error(v.error?.message || "Voice disconnected.");
        setMode("end");
        return;
      }
      if (!s) return;
      try {
        if (v.type === "ready") {
          await s.begin(() => end("The microphone stopped. Check your audio device."), setLevel);
          if (engine.current === s) setMode("talk");
        }
        if (v.type === "audio") s.play(v.data);
        if (v.type === "interrupted") s.interrupt();
        if (v.type === "transcript") show((prev) => [...prev.filter((x) => x.id !== v.id), v].slice(-100));
      } catch {
        end("Could not start audio. Check the microphone and Windows permissions.");
      }
    };
    window.addEventListener("are-voice", event);
    return () => {
      window.removeEventListener("are-voice", event);
      if (engine.current) voiceInput({ type: "cancel" });
      clear();
    };
  }, []);
  useEffect(() => {
    if (viewport.current) viewport.current.scrollTop = viewport.current.scrollHeight;
  }, [lines]);
  return (
    <section className="voice stack">
      <SoundWaveCircle48Regular />
      <h2>
        {mode === "consent"
          ? "Talk through this run"
          : mode === "talk"
            ? muted
              ? "Microphone muted"
              : "Listening"
            : mode === "end"
              ? "Voice ended"
              : mode === "ending"
                ? "Ending…"
                : "Connecting…"}
      </h2>
      {mode === "consent" ? (
        <>
          <p>
            Gemini Live will receive your microphone audio and this run’s evidence summary. Audio plays
            through your speakers. You can interrupt or stop at any time.
          </p>
          <p className="muted">
            Charges can apply even while muted. Sessions end after ten minutes. Use headphones for clearer
            audio.
          </p>
          <div className="row wrap">
            <Button appearance="primary" icon={<Mic20Regular />} onClick={start}>
              Start voice
            </Button>
            <Button onClick={done}>Back to chat</Button>
          </div>
        </>
      ) : (
        <>
          {mode === "connecting" && <Spinner size="small" />}
          {problem && <p role="alert">{problem}</p>}
          {mode === "talk" && (
            <div className="voice-level">
              <div className="spread">
                <span>Microphone level</span>
                <span>
                  {String(Math.floor(elapsed / 60)).padStart(2, "0")}:
                  {String(elapsed % 60).padStart(2, "0")} / 10:00
                </span>
              </div>
              <ProgressBar aria-label="Microphone level" value={muted ? 0 : inputLevel} thickness="large" />
              {muted && <p className="small">The session is still connected. End voice to stop charges.</p>}
            </div>
          )}
          <div ref={viewport} className="captions" role="log" aria-label="Live captions">
            {lines.map((line) => (
              <p key={line.id}>
                <b>{line.source === "user" ? "You" : "Adaptive"}</b> {line.text}
              </p>
            ))}
          </div>
          {mode === "end" ? (
            <Button onClick={done}>Back to chat</Button>
          ) : (
            <div className="row wrap">
              {mode === "talk" && (
                <Button
                  icon={muted ? <Mic20Regular /> : <MicOff20Regular />}
                  onClick={() => {
                    engine.current?.mute(!muted);
                    setMuted(!muted);
                  }}
                >
                  {muted ? "Unmute" : "Mute"}
                </Button>
              )}
              <Button disabled={mode === "ending"} icon={<CallEnd20Filled />} onClick={() => end()}>
                End voice
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
