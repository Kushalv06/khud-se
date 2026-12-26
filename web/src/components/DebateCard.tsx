import { useEffect, useRef, useState } from "react";
import { Pcm16Downsampler } from "../lib/resample";
import { PcmPlayer, type AiMood } from "../lib/pcmPlayer";
import {
  VOICE_LANGUAGE_OPTIONS,
  getThresholdForLevel,
} from "../lib/languages";
import {
  WS_BASE,
  fetchSessions,
  type DebateSessionItem,
} from "../lib/api";

const WS_DEBATE_URL = `${WS_BASE}/ws/debate`;

type VoiceMode = "clone" | "bulbul";

interface ChatEntry {
  id: string;
  role: "user" | "assistant";
  turnId?: number;
  text: string;
  languageCode?: string;
  mood?: AiMood;
  interrupted?: boolean;
}

type ServerDebateEvent =
  | { type: "vad"; state: "start" | "end" }
  | { type: "ai_mood"; turnId: number; mood: AiMood }
  | { type: "user_partial"; text: string; languageCode?: string }
  | {
      type: "user_final";
      text: string;
      languageCode?: string;
      confidence?: number;
      timestamp?: number;
    }
  | { type: "ai_text_delta"; turnId: number; text: string }
  | {
      type: "ai_text_done";
      turnId: number;
      languageCode: string;
      timestamp?: number;
    }
  | {
      type: "ai_audio";
      turnId: number;
      audioBase64: string;
      sampleRate: number;
    }
  | {
      type: "prism_update";
      turnNumber: number;
      maxTurns: number;
      convictionScore: number;
      threshold: number;
      isImpulseProbability: number;
      excuseType: string;
      breakdown?: {
        goalAware: number;
        thoughtfulPause: number;
        clearReasoning: number;
        notDismissive: number;
      };
    }
  | {
      type: "memory_recall";
      matches: MemoryMatch[];
    }
  | {
      type: "verdict";
      outcome: "unlocked" | "vaulted";
      convictionScore: number;
      threshold: number;
      savedAmount: number;
      vaultUntil?: string;
      reason?: "mindful_unlock" | "decided_to_skip" | "manual_vault" | "max_turns";
    }
  | { type: "interrupt" }
  | { type: "error"; message: string };

interface PrismState {
  turnNumber: number;
  maxTurns: number;
  convictionScore: number;
  threshold: number;
  isImpulseProbability: number;
  excuseType: string;
  breakdown?: {
    goalAware: number;
    thoughtfulPause: number;
    clearReasoning: number;
    notDismissive: number;
  };
}

interface MemoryMatch {
  item: string;
  price: number;
  verdict: string;
  summary: string;
  similarity: number;
  daysAgo: number;
}

interface VerdictState {
  outcome: "unlocked" | "vaulted";
  convictionScore: number;
  threshold: number;
  savedAmount: number;
  vaultUntil?: string;
  reason?: "mindful_unlock" | "decided_to_skip" | "manual_vault" | "max_turns";
}

interface DebateCardProps {
  token: string | null;
  hasClonedVoice: boolean;
  defaultLang?: string;
  strictnessLevel?: number;
  onVerdict?: () => void;
}

function formatExcuseLabel(raw: string): string {
  return raw.replace(/_/g, " ");
}

function formatRemainingTime(isoDate: string | null): string {
  if (!isoDate) return "";
  const ms = new Date(isoDate).getTime() - Date.now();
  if (ms <= 0) return "Expired";
  const hours = Math.floor(ms / (1000 * 60 * 60));
  const mins = Math.floor((ms % (1000 * 60 * 60)) / (1000 * 60));
  return `${hours}h ${mins}m left`;
}

function getErrorMessage(err: unknown): string {
  if (err instanceof Error) {
    return err.message;
  }
  return "Live voice call error";
}

export function DebateCard({
  token,
  hasClonedVoice,
  defaultLang,
  strictnessLevel = 3,
  onVerdict,
}: DebateCardProps) {
  const [item, setItem] = useState("");
  const [price, setPrice] = useState("");
  const [startLang, setStartLang] = useState(defaultLang ?? "en-IN");
  const [voiceMode, setVoiceMode] = useState<VoiceMode>(
    hasClonedVoice ? "clone" : "bulbul"
  );

  const [callStatus, setCallStatus] = useState<
    "idle" | "connecting" | "live" | "stopping"
  >("idle");
  const [isUserSpeaking, setIsUserSpeaking] = useState(false);
  const [isAiPlaying, setIsAiPlaying] = useState(false);
  const [isAiGenerating, setIsAiGenerating] = useState(false);
  const [activeLang, setActiveLang] = useState(defaultLang ?? "en-IN");
  const [messages, setMessages] = useState<ChatEntry[]>([]);
  const [userPartial, setUserPartial] = useState("");
  const [prismState, setPrismState] = useState<PrismState | null>(null);
  const [recalledMemories, setRecalledMemories] = useState<MemoryMatch[]>([]);
  const [verdict, setVerdict] = useState<VerdictState | null>(null);
  const [recentSessions, setRecentSessions] = useState<DebateSessionItem[]>([]);
  const [vaultItems, setVaultItems] = useState<DebateSessionItem[]>([]);
  const [sessionsRefreshKey, setSessionsRefreshKey] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const currentThreshold = prismState?.threshold ?? getThresholdForLevel(strictnessLevel);

  const wsRef = useRef<WebSocket | null>(null);
  const captureCtxRef = useRef<AudioContext | null>(null);
  const playbackCtxRef = useRef<AudioContext | null>(null);
  const playerRef = useRef<PcmPlayer | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const workletNodeRef = useRef<AudioWorkletNode | null>(null);
  const silentGainRef = useRef<GainNode | null>(null);
  const downsamplerRef = useRef<Pcm16Downsampler | null>(null);
  const stoppingRef = useRef(false);
  const callStartedRef = useRef(false);
  const blockedThroughTurnIdRef = useRef(0);
  const highestAiTurnIdRef = useRef(0);
  const userPickedVoiceRef = useRef(false);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (defaultLang && callStatus === "idle") {
      setStartLang(defaultLang);
      setActiveLang(defaultLang);
    }
  }, [defaultLang, callStatus]);

  useEffect(() => {
    if (callStatus !== "idle") {
      return;
    }
    if (!hasClonedVoice) {
      userPickedVoiceRef.current = false;
      setVoiceMode("bulbul");
    } else if (!userPickedVoiceRef.current) {
      setVoiceMode("clone");
    }
  }, [hasClonedVoice, callStatus]);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, userPartial]);

  useEffect(() => {
    if (!token) {
      setRecentSessions([]);
      setVaultItems([]);
      return;
    }

    let cancelled = false;
    fetchSessions(token)
      .then((res) => {
        if (cancelled) return;
        setRecentSessions(res.sessions);
        setVaultItems(res.vaultItems);
      })
      .catch(() => {
        // Keep UI usable if session history fails temporarily.
      });

    return () => {
      cancelled = true;
    };
  }, [token, sessionsRefreshKey]);

  async function releaseResources(waitForFlush: boolean) {
    playerRef.current?.stopImmediately();

    const workletNode = workletNodeRef.current;
    const sourceNode = sourceNodeRef.current;
    const silentGain = silentGainRef.current;
    const stream = streamRef.current;
    const captureCtx = captureCtxRef.current;
    const playbackCtx = playbackCtxRef.current;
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
      await new Promise((resolve) => window.setTimeout(resolve, 100));
    }

    if (ws) {
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      if (
        ws.readyState === WebSocket.OPEN ||
        ws.readyState === WebSocket.CONNECTING
      ) {
        ws.close(1000, "Call ended");
      }
    }

    sourceNode?.disconnect();
    workletNode?.disconnect();
    silentGain?.disconnect();
    stream?.getTracks().forEach((track) => track.stop());

    if (captureCtx && captureCtx.state !== "closed") {
      await captureCtx.close();
    }
    if (playbackCtx && playbackCtx.state !== "closed") {
      await playbackCtx.close();
    }

    wsRef.current = null;
    captureCtxRef.current = null;
    playbackCtxRef.current = null;
    playerRef.current = null;
    streamRef.current = null;
    sourceNodeRef.current = null;
    workletNodeRef.current = null;
    silentGainRef.current = null;
    downsamplerRef.current = null;
    callStartedRef.current = false;
  }

  useEffect(() => {
    return () => {
      void releaseResources(false);
    };
  }, []);

  async function handleEndCall() {
    if (stoppingRef.current || callStatus === "idle") {
      return;
    }
    stoppingRef.current = true;
    setCallStatus("stopping");

    try {
      await releaseResources(true);
    } finally {
      setIsUserSpeaking(false);
      setIsAiPlaying(false);
      setIsAiGenerating(false);
      setUserPartial("");
      setCallStatus("idle");
      stoppingRef.current = false;
    }
  }

  async function handleStartCall() {
    if (!token || callStatus !== "idle") {
      return;
    }

    const trimmedItem = item.trim();
    if (trimmedItem.length === 0) {
      setError("Enter an item name before starting the call.");
      return;
    }

    // User gesture rule: create/resume AudioContexts and request mic on line 1.
    const captureCtx = new AudioContext({ sampleRate: 16000 });
    const playbackCtx = new AudioContext({ sampleRate: 24000 });
    const captureResumePromise = captureCtx.resume();
    const playbackResumePromise = playbackCtx.resume();
    const streamPromise = navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });

    const parsedPrice = Number(price);
    const safePrice = Number.isFinite(parsedPrice) && parsedPrice >= 0 ? parsedPrice : 0;
    const effectiveVoiceMode: VoiceMode =
      voiceMode === "clone" && hasClonedVoice ? "clone" : "bulbul";

    setError(null);
    setMessages([]);
    setUserPartial("");
    setPrismState(null);
    setRecalledMemories([]);
    setVerdict(null);
    setIsUserSpeaking(false);
    setIsAiPlaying(false);
    setIsAiGenerating(false);
    setActiveLang(startLang);
    setCallStatus("connecting");

    blockedThroughTurnIdRef.current = 0;
    highestAiTurnIdRef.current = 0;
    captureCtxRef.current = captureCtx;
    playbackCtxRef.current = playbackCtx;
    playerRef.current = new PcmPlayer(playbackCtx, (playing) => {
      setIsAiPlaying(playing);
      const activeWs = wsRef.current;
      if (activeWs && activeWs.readyState === WebSocket.OPEN) {
        activeWs.send(
          JSON.stringify({ type: "playback_state", isPlaying: playing })
        );
      }
    });
    downsamplerRef.current = new Pcm16Downsampler(captureCtx.sampleRate);

    const ws = new WebSocket(`${WS_DEBATE_URL}?token=${encodeURIComponent(token)}`);
    ws.binaryType = "arraybuffer";
    wsRef.current = ws;

    ws.onopen = () => {
      if (stoppingRef.current || wsRef.current !== ws) {
        return;
      }
      ws.send(
        JSON.stringify({
          type: "start_call",
          item: trimmedItem,
          price: safePrice,
          languageCode: startLang,
          voiceMode: effectiveVoiceMode,
        })
      );
      callStartedRef.current = true;
      setCallStatus("live");
    };

    ws.onmessage = (event: MessageEvent<string>) => {
      if (typeof event.data !== "string") {
        return;
      }

      let msg: ServerDebateEvent;
      try {
        msg = JSON.parse(event.data) as ServerDebateEvent;
      } catch {
        return;
      }

      switch (msg.type) {
        case "vad":
          setIsUserSpeaking(msg.state === "start");
          if (msg.state === "start" && playerRef.current?.isPlaying()) {
            // Block any in-flight chunks from the same turn immediately so the
            // player never restarts a tiny tail blip before server interrupt arrives.
            blockedThroughTurnIdRef.current = highestAiTurnIdRef.current;
            playerRef.current.stopImmediately();
          }
          break;
        case "ai_mood":
          if (msg.turnId <= blockedThroughTurnIdRef.current) {
            break;
          }
          if (msg.turnId > highestAiTurnIdRef.current) {
            highestAiTurnIdRef.current = msg.turnId;
          }
          playerRef.current?.setMood(msg.mood);
          setMessages((prev) => {
            const idx = prev.findIndex(
              (entry) => entry.role === "assistant" && entry.turnId === msg.turnId
            );
            if (idx === -1) {
              return [
                ...prev,
                {
                  id: `ai-${msg.turnId}`,
                  role: "assistant",
                  turnId: msg.turnId,
                  text: "",
                  mood: msg.mood,
                },
              ];
            }
            const next = [...prev];
            next[idx] = { ...next[idx], mood: msg.mood };
            return next;
          });
          break;
        case "user_partial":
          setUserPartial(msg.text);
          break;
        case "user_final": {
          const cleaned = msg.text.trim();
          setUserPartial("");
          if (msg.languageCode) {
            setActiveLang(msg.languageCode);
          }
          if (cleaned.length > 0) {
            setMessages((prev) => [
              ...prev,
              {
                id: `user-${Date.now()}-${prev.length}`,
                role: "user",
                text: cleaned,
                languageCode: msg.languageCode,
              },
            ]);
          }
          break;
        }
        case "ai_text_delta":
          if (msg.turnId <= blockedThroughTurnIdRef.current) {
            break;
          }
          if (msg.turnId > highestAiTurnIdRef.current) {
            highestAiTurnIdRef.current = msg.turnId;
          }
          setIsAiGenerating(true);
          setMessages((prev) => {
            const idx = prev.findIndex(
              (entry) => entry.role === "assistant" && entry.turnId === msg.turnId
            );
            if (idx === -1) {
              return [
                ...prev,
                {
                  id: `ai-${msg.turnId}`,
                  role: "assistant",
                  turnId: msg.turnId,
                  text: msg.text,
                },
              ];
            }
            const next = [...prev];
            next[idx] = { ...next[idx], text: next[idx].text + msg.text };
            return next;
          });
          break;
        case "ai_text_done":
          if (msg.turnId <= blockedThroughTurnIdRef.current) {
            break;
          }
          setIsAiGenerating(false);
          setActiveLang(msg.languageCode);
          playerRef.current?.flushPreRoll();
          setMessages((prev) =>
            prev.map((entry) =>
              entry.role === "assistant" && entry.turnId === msg.turnId
                ? { ...entry, languageCode: msg.languageCode }
                : entry
            )
          );
          break;
        case "ai_audio":
          if (msg.turnId <= blockedThroughTurnIdRef.current) {
            break;
          }
          if (msg.turnId > highestAiTurnIdRef.current) {
            highestAiTurnIdRef.current = msg.turnId;
          }
          playerRef.current?.startTurn(msg.turnId);
          playerRef.current?.enqueueBase64Pcm16(
            msg.audioBase64,
            msg.sampleRate || 24000
          );
          break;
        case "interrupt":
          blockedThroughTurnIdRef.current = highestAiTurnIdRef.current;
          setIsAiGenerating(false);
          playerRef.current?.stopImmediately();
          setMessages((prev) =>
            prev.map((entry) =>
              entry.role === "assistant" &&
              entry.turnId === highestAiTurnIdRef.current
                ? { ...entry, interrupted: true }
                : entry
            )
          );
          break;
        case "prism_update":
          setPrismState({
            turnNumber: msg.turnNumber,
            maxTurns: msg.maxTurns,
            convictionScore: msg.convictionScore,
            threshold: msg.threshold,
            isImpulseProbability: msg.isImpulseProbability,
            excuseType: msg.excuseType,
            breakdown: msg.breakdown,
          });
          break;
        case "memory_recall":
          setRecalledMemories(msg.matches);
          break;
        case "verdict":
          setVerdict({
            outcome: msg.outcome,
            convictionScore: msg.convictionScore,
            threshold: msg.threshold,
            savedAmount: msg.savedAmount,
            vaultUntil: msg.vaultUntil,
            reason: msg.reason,
          });
          setSessionsRefreshKey((k) => k + 1);
          onVerdict?.();
          break;
        case "error":
          setError(msg.message);
          break;
        default:
          break;
      }
    };

    ws.onerror = () => {
      if (!stoppingRef.current) {
        setError("WebSocket connection error on /ws/debate");
      }
    };

    ws.onclose = (event) => {
      if (stoppingRef.current) {
        return;
      }
      if (event.code === 4001) {
        setError("WebSocket authentication failed. Please log in again.");
      } else if (event.code === 4029) {
        setError((prev) =>
          prev && prev.trim().length > 0
            ? prev
            : event.reason || "Call limit reached. Please try again later."
        );
      }
      void releaseResources(false).then(() => {
        setIsUserSpeaking(false);
        setIsAiPlaying(false);
        setIsAiGenerating(false);
        setUserPartial("");
        setCallStatus("idle");
        setSessionsRefreshKey((k) => k + 1);
      });
    };

    try {
      const [, , stream] = await Promise.all([
        captureResumePromise,
        playbackResumePromise,
        streamPromise,
        captureCtx.audioWorklet.addModule("/pcm-processor.js"),
      ]);

      if (stoppingRef.current || wsRef.current !== ws) {
        stream.getTracks().forEach((track) => track.stop());
        if (captureCtx.state !== "closed") {
          await captureCtx.close();
        }
        if (playbackCtx.state !== "closed") {
          await playbackCtx.close();
        }
        return;
      }

      streamRef.current = stream;

      const sourceNode = captureCtx.createMediaStreamSource(stream);
      const workletNode = new AudioWorkletNode(captureCtx, "pcm-processor");
      const silentGain = captureCtx.createGain();
      silentGain.gain.value = 0;

      workletNode.port.onmessage = (event: MessageEvent<ArrayBuffer>) => {
        if (!(event.data instanceof ArrayBuffer)) {
          return;
        }
        const activeWs = wsRef.current;
        if (
          !activeWs ||
          !callStartedRef.current ||
          activeWs.readyState !== WebSocket.OPEN
        ) {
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
      silentGain.connect(captureCtx.destination);

      sourceNodeRef.current = sourceNode;
      workletNodeRef.current = workletNode;
      silentGainRef.current = silentGain;
    } catch (err) {
      await releaseResources(false);
      setIsUserSpeaking(false);
      setIsAiPlaying(false);
      setIsAiGenerating(false);
      setCallStatus("idle");
      setError(`Could not start Convince Yourself call: ${getErrorMessage(err)}`);
    }
  }

  function handleManualVault() {
    const activeWs = wsRef.current;
    if (!activeWs || activeWs.readyState !== WebSocket.OPEN || verdict !== null) {
      return;
    }
    activeWs.send(JSON.stringify({ type: "manual_vault" }));
  }

  const isActive = callStatus === "connecting" || callStatus === "live";
  const isAiSpeaking = isAiPlaying || isAiGenerating;
  const parsedDisplayPrice = Number(price);
  const saveButtonPrice =
    Number.isFinite(parsedDisplayPrice) && parsedDisplayPrice > 0
      ? Math.round(parsedDisplayPrice)
      : 0;

  const statusLabel = !isActive
    ? "Call idle"
    : isAiSpeaking
      ? "Future You is speaking"
      : isUserSpeaking
        ? "You are speaking"
        : "Listening";

  const statusBadgeClass = !isActive
    ? "bg-slate-800 text-slate-400"
    : isAiSpeaking
      ? "bg-indigo-500/20 text-indigo-300"
      : isUserSpeaking
        ? "bg-emerald-500/20 text-emerald-300"
        : "bg-sky-500/20 text-sky-300";

  const statusDotClass = !isActive
    ? "bg-slate-500"
    : isAiSpeaking
      ? "scale-110 bg-indigo-400 animate-pulse motion-reduce:animate-none"
      : isUserSpeaking
        ? "scale-110 bg-emerald-400 animate-pulse motion-reduce:animate-none"
        : "bg-sky-400";

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-white">
          5. Convince Yourself (Full-Duplex Voice Call)
        </h2>
        <div className="flex items-center gap-2">
          <span className="rounded-md bg-slate-800 px-2 py-1 font-mono text-[11px] text-slate-200">
            {activeLang}
          </span>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium transition-opacity duration-200 ${statusBadgeClass}`}
          >
            <span
              className={`h-2 w-2 rounded-full transition-transform duration-200 ${statusDotClass}`}
            />
            {statusLabel}
          </span>
        </div>
      </div>

      <p className="text-sm text-slate-400">
        Full-duplex call: <span className="font-mono text-slate-200">saaras:v4</span>{" "}
        codemix STT into{" "}
        <span className="font-mono text-slate-200">sarvam-105b-conversations</span>{" "}
        and gapless 24000 Hz streaming TTS with synced barge-in and mid-call
        language switching. Use headphones for the cleanest barge-in.
      </p>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block space-y-1 text-sm">
          <span className="text-slate-300">Item You Are About To Buy</span>
          <input
            type="text"
            disabled={isActive}
            value={item}
            onChange={(e) => setItem(e.target.value)}
            placeholder="e.g. Late-night food order, New sneakers"
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white outline-none focus:border-indigo-500 disabled:opacity-60"
          />
        </label>

        <label className="block space-y-1 text-sm">
          <span className="text-slate-300">Price (₹)</span>
          <input
            type="number"
            min={0}
            disabled={isActive}
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            placeholder="480"
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white outline-none focus:border-indigo-500 disabled:opacity-60"
          />
        </label>

        <label className="block space-y-1 text-sm">
          <span className="text-slate-300">Starting Language</span>
          <select
            disabled={isActive}
            value={startLang}
            onChange={(e) => {
              setStartLang(e.target.value);
              setActiveLang(e.target.value);
            }}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white outline-none focus:border-indigo-500 disabled:opacity-60"
          >
            {VOICE_LANGUAGE_OPTIONS.map((opt) => (
              <option key={opt.code} value={opt.code}>
                {opt.label} ({opt.code})
              </option>
            ))}
          </select>
        </label>

        <div className="space-y-1 text-sm">
          <span className="block text-slate-300">Voice</span>
          <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-950 p-1 text-xs font-medium">
            <button
              type="button"
              disabled={isActive}
              onClick={() => {
                userPickedVoiceRef.current = true;
                setVoiceMode("clone");
              }}
              className={`rounded-md px-2 py-2 transition-opacity duration-200 disabled:opacity-60 ${
                voiceMode === "clone"
                  ? "bg-indigo-600 text-white"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              My Cloned Voice
            </button>
            <button
              type="button"
              disabled={isActive}
              onClick={() => {
                userPickedVoiceRef.current = true;
                setVoiceMode("bulbul");
              }}
              className={`rounded-md px-2 py-2 transition-opacity duration-200 disabled:opacity-60 ${
                voiceMode === "bulbul"
                  ? "bg-indigo-600 text-white"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              Sarvam Bulbul v4 Flash
            </button>
          </div>
        </div>
      </div>

      {voiceMode === "clone" && !hasClonedVoice && (
        <p className="text-xs text-amber-300/90">
          No cloned voice saved yet. The server will automatically fall back to
          Sarvam Bulbul v4 Flash.
        </p>
      )}

      {error && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-300">
          {error}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        {!isActive ? (
          <button
            type="button"
            disabled={!token || callStatus === "stopping"}
            onClick={handleStartCall}
            className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            {callStatus === "stopping" ? "Ending..." : "Start Live Call"}
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={handleEndCall}
              className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-medium text-white hover:bg-rose-500"
            >
              {callStatus === "connecting" ? "Cancel Call" : "End Call"}
            </button>
            {callStatus === "live" && verdict === null && (
              <button
                type="button"
                onClick={handleManualVault}
                className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-500"
              >
                {saveButtonPrice > 0
                  ? `You're Right, Save ₹${saveButtonPrice}`
                  : "You're Right, Skip It"}
              </button>
            )}
          </>
        )}

        <button
          type="button"
          disabled={isActive || (messages.length === 0 && userPartial.length === 0)}
          onClick={() => {
            setMessages([]);
            setUserPartial("");
            setError(null);
          }}
          className="rounded-lg border border-slate-700 px-4 py-2 text-sm font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50"
        >
          Clear Call Log
        </button>
      </div>

      {/* Live Prism Mindful Awareness Meter */}
      <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/70 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <span className="font-semibold uppercase tracking-wide text-slate-300">
              Awareness Meter (Sarvam Prism)
            </span>
            <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-slate-200">
              Turn {prismState?.turnNumber ?? 0}/{prismState?.maxTurns ?? 5}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {prismState && (
              <span className="rounded bg-indigo-500/20 px-2 py-0.5 font-mono text-indigo-300">
                {formatExcuseLabel(prismState.excuseType)}
              </span>
            )}
            <span className="font-mono font-semibold text-white">
              {prismState?.convictionScore ?? 0}% / {currentThreshold}%
            </span>
          </div>
        </div>

        <div className="relative h-3 w-full overflow-hidden rounded-full bg-slate-800">
          <div
            className={`h-full origin-left rounded-full transition-transform duration-300 ${
              (prismState?.convictionScore ?? 0) >= currentThreshold
                ? "bg-emerald-500"
                : (prismState?.convictionScore ?? 0) >= currentThreshold - 15
                  ? "bg-amber-500"
                  : "bg-indigo-500"
            }`}
            style={{
              transform: `scaleX(${Math.max(
                0,
                Math.min(1, (prismState?.convictionScore ?? 0) / 100)
              )})`,
            }}
          />
          <div
            aria-label={`Target awareness ${currentThreshold}%`}
            className="absolute top-0 h-full w-0.5 bg-white/90"
            style={{ left: `${currentThreshold}%` }}
          />
        </div>

        {prismState?.breakdown && (
          <div className="grid grid-cols-2 gap-2 pt-1 sm:grid-cols-4">
            {[
              { label: "Goal Aware (30%)", value: prismState.breakdown.goalAware },
              { label: "Thoughtful (30%)", value: prismState.breakdown.thoughtfulPause },
              { label: "Clear Reason (25%)", value: prismState.breakdown.clearReasoning },
              { label: "Engaged (15%)", value: prismState.breakdown.notDismissive },
            ].map((metric) => (
              <div key={metric.label} className="space-y-1">
                <div className="flex items-center justify-between text-[10px] text-slate-400">
                  <span>{metric.label}</span>
                  <span className="font-mono text-slate-200">{metric.value}%</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className={`h-full origin-left rounded-full transition-transform duration-300 ${
                      metric.value >= 70
                        ? "bg-emerald-400"
                        : metric.value >= 45
                          ? "bg-amber-400"
                          : "bg-slate-500"
                    }`}
                    style={{ transform: `scaleX(${metric.value / 100})` }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Semantic Memory Recall Pill */}
      {recalledMemories.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {recalledMemories.map((match, index) => (
            <span
              key={`${match.item}-${match.price}-${index}`}
              className="inline-flex items-center gap-1.5 rounded-full border border-violet-500/35 bg-violet-500/10 px-3 py-1 text-violet-200"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-violet-400" />
              <span>
                Memory Recall: matched &ldquo;{match.item} (₹{match.price})&rdquo;
                &middot;{" "}
                <span className="font-mono font-medium">
                  {Math.round(match.similarity * 100)}%
                </span>{" "}
                similar
              </span>
            </span>
          ))}
        </div>
      )}

      {/* Verdict Banner */}
      {verdict && (
        <div
          className={`rounded-xl border px-4 py-3 text-sm ${
            verdict.outcome === "unlocked"
              ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-100"
              : "border-amber-500/40 bg-amber-500/15 text-amber-100"
          }`}
        >
          {verdict.outcome === "unlocked" ? (
            <p>
              <strong>Unlocked!</strong> Your conviction reached{" "}
              <span className="font-mono">{verdict.convictionScore}%</span>{" "}
              (needed <span className="font-mono">{verdict.threshold}%</span>).
              Make it intentional.
            </p>
          ) : verdict.reason === "decided_to_skip" ||
            verdict.reason === "manual_vault" ? (
            <p>
              <strong>
                Nice call. Skipped &amp; vaulted (+₹{verdict.savedAmount} Saved)
              </strong>{" "}
              Added to your 24-hour cool-off vault and credited to your active
              goal.
            </p>
          ) : (
            <p>
              <strong>Moved to 24-Hour Cool-Off Vault (+₹{verdict.savedAmount} Saved)</strong>{" "}
              Final conviction:{" "}
              <span className="font-mono">{verdict.convictionScore}%</span> /{" "}
              <span className="font-mono">{verdict.threshold}%</span>. Revisit
              tomorrow if you still want it.
            </p>
          )}
        </div>
      )}

      <div className="max-h-72 min-h-40 space-y-3 overflow-y-auto rounded-xl bg-slate-950/70 p-4">
        {messages.length === 0 && userPartial.length === 0 ? (
          <p className="text-sm text-slate-500">
            {token
              ? "Click Start Live Call. Future You will speak first and challenge your purchase."
              : "Sign in on Card 1 to start a Convince Yourself call."}
          </p>
        ) : (
          <>
            {messages.map((entry) => (
              <div
                key={entry.id}
                className={`flex ${
                  entry.role === "user" ? "justify-end" : "justify-start"
                }`}
              >
                <div
                  className={`max-w-[85%] rounded-xl px-3.5 py-2 text-sm ${
                    entry.role === "user"
                      ? "bg-emerald-600/20 text-emerald-100"
                      : "bg-indigo-600/20 text-indigo-100"
                  }`}
                >
                  <div className="mb-1 flex items-center gap-2 text-[10px] uppercase tracking-wide opacity-75">
                    <span>
                      {entry.role === "user" ? "You" : "Future You"}
                    </span>
                    {entry.mood && (
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                          entry.mood === "URGENT"
                            ? "bg-rose-500/25 text-rose-200"
                            : entry.mood === "SKEPTICAL"
                              ? "bg-amber-500/25 text-amber-200"
                              : "bg-slate-700/70 text-slate-200"
                        }`}
                      >
                        {entry.mood}
                      </span>
                    )}
                    {entry.languageCode && (
                      <span className="font-mono">{entry.languageCode}</span>
                    )}
                    {entry.interrupted && (
                      <span className="text-amber-300">(interrupted)</span>
                    )}
                  </div>
                  <p>{entry.text}</p>
                </div>
              </div>
            ))}

            {userPartial.length > 0 && (
              <div className="flex justify-end opacity-80 transition-opacity duration-200">
                <div className="max-w-[85%] rounded-xl bg-sky-500/15 px-3.5 py-2 text-sm italic text-sky-200">
                  {userPartial}
                </div>
              </div>
            )}
            <div ref={transcriptEndRef} />
          </>
        )}
      </div>

      {/* Cool-Off Vault & Recent Calls */}
      {token && (vaultItems.length > 0 || recentSessions.length > 0) && (
        <div className="grid gap-4 border-t border-slate-800 pt-4 sm:grid-cols-2">
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-amber-300">
              24h Cool-Off Vault ({vaultItems.length})
            </h3>
            {vaultItems.length === 0 ? (
              <p className="text-xs text-slate-500">No items vaulted right now.</p>
            ) : (
              <div className="space-y-2">
                {vaultItems.slice(0, 5).map((entry) => (
                  <div
                    key={entry.id}
                    className="flex items-center justify-between gap-2 rounded-lg bg-slate-950/70 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-slate-100">
                        {entry.item}
                      </p>
                      <p className="text-slate-400">
                        ₹{entry.price} / {formatExcuseLabel(entry.excuseCategory)}
                      </p>
                    </div>
                    <span className="shrink-0 font-mono text-[11px] text-amber-300">
                      {formatRemainingTime(entry.vaultUntil)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-300">
              Recent Calls ({recentSessions.length})
            </h3>
            <div className="space-y-2">
              {recentSessions.slice(0, 5).map((entry) => (
                <div
                  key={entry.id}
                  className="flex items-center justify-between gap-2 rounded-lg bg-slate-950/70 px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-slate-100">
                      {entry.item} (₹{entry.price})
                    </p>
                    <p className="font-mono text-[11px] text-slate-400">
                      {entry.convictionScore}% /{" "}
                      {formatExcuseLabel(entry.excuseCategory)}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 rounded px-2 py-0.5 font-mono text-[10px] uppercase ${
                      entry.verdict === "vaulted"
                        ? "bg-amber-500/20 text-amber-300"
                        : entry.verdict === "unlocked"
                          ? "bg-emerald-500/20 text-emerald-300"
                          : "bg-slate-800 text-slate-400"
                    }`}
                  >
                    {entry.verdict}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

