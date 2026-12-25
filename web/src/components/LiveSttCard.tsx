import { useEffect, useRef, useState } from "react";
import { Pcm16Downsampler } from "../lib/resample";
import { WS_BASE } from "../lib/api";

const WS_LIVE_STT_URL = `${WS_BASE}/ws/live-stt`;

interface TranscriptTurn {
  text: string;
  languageCode?: string;
  confidence?: number;
}

type ServerSttEvent =
  | { type: "vad"; state: "start" | "end" }
  | { type: "partial"; text: string; languageCode?: string }
  | { type: "final"; text: string; languageCode?: string; confidence?: number }
  | { type: "error"; message: string; isFatal?: boolean };

interface LiveSttCardProps {
  token: string | null;
}

function getErrorMessage(err: unknown): string {
  if (err instanceof Error) {
    return err.message;
  }
  return "Live microphone error";
}

export function LiveSttCard({ token }: LiveSttCardProps) {
  const [status, setStatus] = useState<"idle" | "connecting" | "live" | "stopping">(
    "idle"
  );
  const [vadState, setVadState] = useState<"idle" | "listening" | "speaking">("idle");
  const [pastTurns, setPastTurns] = useState<TranscriptTurn[]>([]);
  const [currentPartial, setCurrentPartial] = useState("");
  const [currentPartialLang, setCurrentPartialLang] = useState<string | undefined>(
    undefined
  );
  const [actualSampleRate, setActualSampleRate] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const workletNodeRef = useRef<AudioWorkletNode | null>(null);
  const silentGainRef = useRef<GainNode | null>(null);
  const downsamplerRef = useRef<Pcm16Downsampler | null>(null);
  const stoppingRef = useRef(false);

  async function releaseResources(waitForFlush: boolean) {
    const workletNode = workletNodeRef.current;
    const sourceNode = sourceNodeRef.current;
    const silentGain = silentGainRef.current;
    const stream = streamRef.current;
    const audioCtx = audioCtxRef.current;
    const ws = wsRef.current;

    if (workletNode) {
      if (waitForFlush) {
        workletNode.port.postMessage("flush");
        await new Promise((resolve) => window.setTimeout(resolve, 50));
      }
      workletNode.port.onmessage = null;
    }

    if (ws && waitForFlush && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: "flush" }));
      await new Promise((resolve) => window.setTimeout(resolve, 200));
    }

    if (ws) {
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.close(1000, "Stopped");
      }
    }

    sourceNode?.disconnect();
    workletNode?.disconnect();
    silentGain?.disconnect();
    stream?.getTracks().forEach((track) => track.stop());

    if (audioCtx && audioCtx.state !== "closed") {
      await audioCtx.close();
    }

    wsRef.current = null;
    audioCtxRef.current = null;
    streamRef.current = null;
    sourceNodeRef.current = null;
    workletNodeRef.current = null;
    silentGainRef.current = null;
    downsamplerRef.current = null;
  }

  useEffect(() => {
    return () => {
      void releaseResources(false);
    };
  }, []);

  async function handleStop() {
    if (stoppingRef.current || status === "idle") {
      return;
    }
    stoppingRef.current = true;
    setStatus("stopping");

    try {
      await releaseResources(true);
    } finally {
      setVadState("idle");
      setCurrentPartial("");
      setCurrentPartialLang(undefined);
      setStatus("idle");
      stoppingRef.current = false;
    }
  }

  async function handleStart() {
    if (!token || status !== "idle") {
      return;
    }

    // User gesture rule: create AudioContext, resume it, and request mic immediately.
    const audioCtx = new AudioContext({ sampleRate: 16000 });
    const resumePromise = audioCtx.resume();
    const streamPromise = navigator.mediaDevices.getUserMedia({ audio: true });

    setError(null);
    setStatus("connecting");
    setVadState("listening");
    setCurrentPartial("");
    setCurrentPartialLang(undefined);
    setActualSampleRate(audioCtx.sampleRate);

    audioCtxRef.current = audioCtx;
    downsamplerRef.current = new Pcm16Downsampler(audioCtx.sampleRate);

    const ws = new WebSocket(`${WS_LIVE_STT_URL}?token=${encodeURIComponent(token)}`);
    ws.binaryType = "arraybuffer";
    wsRef.current = ws;

    ws.onopen = () => {
      if (!stoppingRef.current) {
        setStatus("live");
      }
    };

    ws.onmessage = (event: MessageEvent<string>) => {
      if (typeof event.data !== "string") {
        return;
      }

      let msg: ServerSttEvent;
      try {
        msg = JSON.parse(event.data) as ServerSttEvent;
      } catch {
        return;
      }

      if (msg.type === "vad") {
        setVadState(msg.state === "start" ? "speaking" : "listening");
      } else if (msg.type === "partial") {
        setCurrentPartial(msg.text);
        setCurrentPartialLang(msg.languageCode);
      } else if (msg.type === "final") {
        const cleaned = msg.text.trim();
        if (cleaned.length > 0) {
          setPastTurns((prev) => [
            ...prev,
            {
              text: cleaned,
              languageCode: msg.languageCode,
              confidence: msg.confidence,
            },
          ]);
        }
        setCurrentPartial("");
        setCurrentPartialLang(undefined);
      } else if (msg.type === "error") {
        setError(msg.message);
        if (msg.isFatal) {
          void handleStop();
        }
      }
    };

    ws.onerror = () => {
      if (!stoppingRef.current) {
        setError("WebSocket connection error");
      }
    };

    ws.onclose = (event) => {
      if (stoppingRef.current) {
        return;
      }
      if (event.code === 4001) {
        setError("WebSocket authentication failed. Please log in again.");
      }
      void releaseResources(false).then(() => {
        setVadState("idle");
        setCurrentPartial("");
        setCurrentPartialLang(undefined);
        setStatus("idle");
      });
    };

    try {
      const [, stream] = await Promise.all([
        resumePromise,
        streamPromise,
        audioCtx.audioWorklet.addModule("/pcm-processor.js"),
      ]);

      if (stoppingRef.current || wsRef.current !== ws) {
        stream.getTracks().forEach((track) => track.stop());
        if (audioCtx.state !== "closed") {
          await audioCtx.close();
        }
        return;
      }

      streamRef.current = stream;

      const sourceNode = audioCtx.createMediaStreamSource(stream);
      const workletNode = new AudioWorkletNode(audioCtx, "pcm-processor");
      const silentGain = audioCtx.createGain();
      silentGain.gain.value = 0;

      workletNode.port.onmessage = (event: MessageEvent<ArrayBuffer>) => {
        if (!(event.data instanceof ArrayBuffer)) {
          return;
        }
        const activeWs = wsRef.current;
        if (!activeWs || activeWs.readyState !== WebSocket.OPEN) {
          return;
        }

        const rawSamples = new Int16Array(event.data);
        const downsampler = downsamplerRef.current;
        const pcm16 = downsampler ? downsampler.process(rawSamples) : rawSamples;
        if (pcm16.length === 0) {
          return;
        }

        const payload: ArrayBuffer =
          pcm16.buffer instanceof ArrayBuffer &&
          pcm16.byteOffset === 0 &&
          pcm16.byteLength === pcm16.buffer.byteLength
            ? pcm16.buffer
            : pcm16.slice().buffer;
        activeWs.send(payload);
      };

      sourceNode.connect(workletNode);
      workletNode.connect(silentGain);
      silentGain.connect(audioCtx.destination);

      sourceNodeRef.current = sourceNode;
      workletNodeRef.current = workletNode;
      silentGainRef.current = silentGain;
    } catch (err) {
      await releaseResources(false);
      setVadState("idle");
      setStatus("idle");
      setError(`Could not start live mic: ${getErrorMessage(err)}`);
    }
  }

  const isActive = status === "connecting" || status === "live";

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-white">
          4. Live Streaming STT (saaras:v4)
        </h2>
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium transition-opacity duration-200 ${
              vadState === "speaking"
                ? "bg-emerald-500/20 text-emerald-300"
                : vadState === "listening"
                  ? "bg-sky-500/20 text-sky-300"
                  : "bg-slate-800 text-slate-400"
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full transition-transform duration-200 ${
                vadState === "speaking"
                  ? "scale-110 bg-emerald-400 animate-pulse motion-reduce:animate-none"
                  : vadState === "listening"
                    ? "bg-sky-400"
                    : "bg-slate-500"
              }`}
            />
            {vadState === "speaking"
              ? "Speaking..."
              : vadState === "listening"
                ? "Listening..."
                : "Idle"}
          </span>
        </div>
      </div>

      <p className="text-sm text-slate-400">
        Streams live 16 kHz mono PCM16 over WebSocket to Sarvam{" "}
        <span className="font-mono text-slate-200">saaras:v4</span> with automatic
        language detection.
      </p>

      {error && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-300">
          {error}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        {!isActive ? (
          <button
            type="button"
            disabled={!token || status === "stopping"}
            onClick={handleStart}
            className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            {status === "stopping" ? "Stopping..." : "Start Live Mic"}
          </button>
        ) : (
          <button
            type="button"
            onClick={handleStop}
            className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-medium text-white hover:bg-rose-500"
          >
            {status === "connecting" ? "Cancel" : "Stop Live Mic"}
          </button>
        )}

        <button
          type="button"
          disabled={isActive || (pastTurns.length === 0 && currentPartial.length === 0)}
          onClick={() => {
            setPastTurns([]);
            setCurrentPartial("");
            setCurrentPartialLang(undefined);
            setError(null);
          }}
          className="rounded-lg border border-slate-700 px-4 py-2 text-sm font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50"
        >
          Clear Transcript
        </button>

        {actualSampleRate !== null && (
          <span className="text-xs text-slate-500">
            Mic rate: <span className="font-mono text-slate-300">{actualSampleRate} Hz</span>
            {actualSampleRate !== 16000 ? " -> downsampled to 16000 Hz" : ""}
          </span>
        )}
      </div>

      <div className="min-h-32 space-y-3 rounded-xl bg-slate-950/70 p-4">
        {pastTurns.length === 0 && currentPartial.length === 0 ? (
          <p className="text-sm text-slate-500">
            {token
              ? "Click Start Live Mic and speak in English, Hindi, Kannada, or Hinglish."
              : "Sign in on Card 1 to enable live streaming STT."}
          </p>
        ) : (
          <>
            {pastTurns.map((turn, index) => (
              <div
                key={`${index}-${turn.text.slice(0, 12)}`}
                className="flex items-start justify-between gap-3 border-b border-slate-800/80 pb-2 last:border-b-0 last:pb-0"
              >
                <p className="text-sm text-slate-100">{turn.text}</p>
                {turn.languageCode && (
                  <span className="shrink-0 rounded-md bg-indigo-500/20 px-2 py-0.5 font-mono text-[11px] text-indigo-300">
                    {turn.languageCode}
                  </span>
                )}
              </div>
            ))}

            {currentPartial.length > 0 && (
              <div className="flex items-start justify-between gap-3 opacity-80 transition-opacity duration-200">
                <p className="text-sm italic text-sky-300">{currentPartial}</p>
                {currentPartialLang && (
                  <span className="shrink-0 rounded-md bg-sky-500/20 px-2 py-0.5 font-mono text-[11px] text-sky-300">
                    {currentPartialLang}
                  </span>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
