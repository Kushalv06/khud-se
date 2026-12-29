import {
  Component,
  StrictMode,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ErrorInfo,
  type ReactNode,
} from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { Pcm16Downsampler } from "./lib/resample";
import { PcmPlayer, type AiMood } from "./lib/pcmPlayer";
import { getThresholdForLevel } from "./lib/languages";
import {
  LiveCallOverlay,
  type CallChatEntry,
  type CallMemoryMatch,
  type CallPrismState,
  type CallVerdictState,
} from "./components/LiveCallOverlay";
import { KhudSeMark, MicIcon } from "./components/Icons";

interface CallAuthSuccess {
  ok: true;
  apiBase: string;
  token: string;
  defaultLang: string;
  defaultSpeaker?: string | null;
  voiceMode: "clone" | "bulbul";
}

interface CallAuthFailure {
  ok: false;
  error: string;
}

type CallAuthResponse = CallAuthSuccess | CallAuthFailure;

interface ChromeLike {
  runtime?: {
    lastError?: { message?: string };
    getURL: (path: string) => string;
    sendMessage: (
      msg: unknown,
      callback?: (response: unknown) => void
    ) => void;
  };
}

interface PermissionsPolicyLike {
  allowsFeature?: (feature: string) => boolean;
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
  | { type: "ai_audio_done"; turnId: number }
  | {
      type: "prism_update";
      turnNumber: number;
      maxTurns: number;
      convictionScore: number;
      threshold: number;
      isImpulseProbability: number;
      excuseType: string;
      breakdown?: {
        realWorldNeed: number;
        clearReasoning: number;
        consciousChoice: number;
        goalAndBudgetFit: number;
      };
      leaningToSkip?: boolean;
    }
  | { type: "memory_recall"; matches: CallMemoryMatch[] }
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

function getChrome(): ChromeLike | undefined {
  return (globalThis as unknown as { chrome?: ChromeLike }).chrome;
}

function getErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message.trim().length > 0) {
    return err.message;
  }
  return fallback;
}

function isPermissionsPolicyMicError(err: unknown): boolean {
  const doc = document as Document & {
    permissionsPolicy?: PermissionsPolicyLike;
    featurePolicy?: PermissionsPolicyLike;
  };
  const policy = doc.permissionsPolicy ?? doc.featurePolicy;
  if (policy?.allowsFeature) {
    try {
      if (policy.allowsFeature("microphone") === false) {
        return true;
      }
    } catch {
      // Ignore policy inspection errors.
    }
  }
  const message = err instanceof Error ? err.message : "";
  return /permissions policy|feature policy/i.test(message);
}

function requestCallAuth(): Promise<CallAuthResponse> {
  return new Promise((resolve) => {
    const ch = getChrome();
    if (!ch?.runtime?.sendMessage) {
      resolve({
        ok: false,
        error: "Extension runtime unavailable. Refresh this tab and try again.",
      });
      return;
    }
    try {
      ch.runtime.sendMessage({ type: "GET_CALL_AUTH" }, (raw: unknown) => {
        const lastErr = ch.runtime?.lastError?.message;
        if (lastErr) {
          resolve({
            ok: false,
            error: lastErr || "Extension was reloaded. Refresh this tab.",
          });
          return;
        }
        if (!raw || typeof raw !== "object") {
          resolve({
            ok: false,
            error: "Could not reach KhudSe background service.",
          });
          return;
        }
        const obj = raw as Record<string, unknown>;
        if (obj.ok === true && typeof obj.token === "string" && obj.token.trim()) {
          resolve({
            ok: true,
            apiBase:
              typeof obj.apiBase === "string" && obj.apiBase.trim()
                ? obj.apiBase.trim()
                : "https://khud-se.onrender.com",
            token: obj.token.trim(),
            defaultLang:
              typeof obj.defaultLang === "string" && obj.defaultLang.trim()
                ? obj.defaultLang.trim()
                : "en-IN",
            defaultSpeaker:
              typeof obj.defaultSpeaker === "string" && obj.defaultSpeaker.trim()
                ? obj.defaultSpeaker.trim()
                : null,
            voiceMode: obj.voiceMode === "clone" ? "clone" : "bulbul",
          });
          return;
        }
        resolve({
          ok: false,
          error:
            typeof obj.error === "string" && obj.error.trim()
              ? obj.error.trim()
              : "Could not connect to KhudSe server.",
        });
      });
    } catch (err) {
      resolve({
        ok: false,
        error: getErrorMessage(
          err,
          "Extension was reloaded. Refresh this tab and try again."
        ),
      });
    }
  });
}

interface PendingAudioSession {
  seq: number;
  captureCtx: AudioContext;
  playbackCtx: AudioContext;
  stream: MediaStream;
  auth: CallAuthSuccess;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class ExtCallErrorBoundary extends Component<
  { children: ReactNode; isStandalone: boolean },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, message: "" };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || "Something went wrong in the call overlay.",
    };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Error is rendered cleanly in the fallback card.
  }

  handleClose = () => {
    if (this.props.isStandalone) {
      window.close();
      return;
    }
    if (window.parent !== window) {
      window.parent.postMessage({ type: "KHUDSE_EMBED_CLOSE" }, "*");
    }
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }
    return (
      <div className="fixed inset-0 flex items-center justify-center bg-[#0B0D10]/94 p-5 text-[#FCFBF9]">
        <div className="flex w-full max-w-sm flex-col items-center gap-4 rounded-3xl border border-white/12 bg-[#141517] p-7 text-center shadow-2xl">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-rose-500/20 text-rose-200">
            <KhudSeMark className="h-5 w-5" />
          </span>
          <h1 className="font-serif text-xl">Call overlay hit an error</h1>
          <p className="text-xs leading-relaxed text-white/65">
            {this.state.message}
          </p>
          <button
            type="button"
            onClick={this.handleClose}
            className="w-full rounded-full bg-[#1B4D3E] py-3 text-sm font-semibold text-[#FCFBF9] transition-colors hover:bg-[#143B2F]"
          >
            Close
          </button>
        </div>
      </div>
    );
  }
}

function getScreenMetrics() {
  const s = window.screen as Screen & {
    availLeft?: number;
    availTop?: number;
  };
  return {
    availWidth: s.availWidth,
    availHeight: s.availHeight,
    availLeft: s.availLeft ?? 0,
    availTop: s.availTop ?? 0,
  };
}

function closeAudioContextQuietly(ctx: AudioContext | null): void {
  if (!ctx || ctx.state === "closed") return;
  void ctx.close().catch(() => {});
}

function ExtCallApp({ isStandalone }: { isStandalone: boolean }) {
  const params = new URLSearchParams(window.location.search);
  const item = params.get("item")?.trim() || "Order";
  const parsedPrice = Number(params.get("price") ?? 0);
  const price =
    Number.isFinite(parsedPrice) && parsedPrice >= 0 ? Math.round(parsedPrice) : 0;
  const parsedOriginTabId = Number(params.get("originTabId") || 0);
  const originTabId =
    Number.isInteger(parsedOriginTabId) && parsedOriginTabId > 0
      ? parsedOriginTabId
      : 0;

  const [callStatus, setCallStatus] = useState<
    "idle" | "connecting" | "live" | "stopping"
  >("connecting");
  const [activeLang, setActiveLang] = useState("en-IN");
  const [currentMood, setCurrentMood] = useState<AiMood>("CALM");
  const [isUserSpeaking, setIsUserSpeaking] = useState(false);
  const [isAiPlaying, setIsAiPlaying] = useState(false);
  const [isAiGenerating, setIsAiGenerating] = useState(false);
  const [messages, setMessages] = useState<CallChatEntry[]>([]);
  const [userPartial, setUserPartial] = useState("");
  const [prismState, setPrismState] = useState<CallPrismState | null>(null);
  const [recalledMemories, setRecalledMemories] = useState<CallMemoryMatch[]>([]);
  const [verdict, setVerdict] = useState<CallVerdictState | null>(null);
  const [callError, setCallError] = useState<string | null>(null);
  const [micMuted, setMicMuted] = useState(false);
  const [noisyRoomMode, setNoisyRoomMode] = useState(false);
  const [micPromptNeeded, setMicPromptNeeded] = useState(false);
  const [resumeNeeded, setResumeNeeded] = useState(false);
  const [showColdStartNote, setShowColdStartNote] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const captureCtxRef = useRef<AudioContext | null>(null);
  const playbackCtxRef = useRef<AudioContext | null>(null);
  const playerRef = useRef<PcmPlayer | null>(null);
  const micAnalyserRef = useRef<AnalyserNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const workletNodeRef = useRef<AudioWorkletNode | null>(null);
  const silentGainRef = useRef<GainNode | null>(null);
  const downsamplerRef = useRef<Pcm16Downsampler | null>(null);
  const pendingSessionRef = useRef<PendingAudioSession | null>(null);
  const micMutedRef = useRef(false);
  const noisyRoomModeRef = useRef(false);

  micMutedRef.current = micMuted;
  noisyRoomModeRef.current = noisyRoomMode;

  const callSeqRef = useRef(0);
  const startingRef = useRef(false);
  const stoppingRef = useRef(false);
  const callStartedRef = useRef(false);
  const unmountedRef = useRef(false);
  const endedRef = useRef(false);
  const isAiGeneratingRef = useRef(false);
  const verdictRef = useRef<CallVerdictState | null>(null);
  const verdictTimerRef = useRef<number | null>(null);
  const vaultSavedNotifiedRef = useRef(false);
  const vaultSavePromiseRef = useRef<Promise<void> | null>(null);
  const blockedThroughTurnIdRef = useRef(0);
  const highestAiTurnIdRef = useRef(0);

  isAiGeneratingRef.current = isAiGenerating;

  const clearVerdictTimer = useCallback(() => {
    if (verdictTimerRef.current !== null) {
      window.clearTimeout(verdictTimerRef.current);
      verdictTimerRef.current = null;
    }
  }, []);

  const notifyUnlockGranted = useCallback(() => {
    if (isStandalone) {
      if (originTabId > 0) {
        try {
          getChrome()?.runtime?.sendMessage({
            type: "STANDALONE_UNLOCK_GRANTED",
            tabId: originTabId,
          });
        } catch {
          // Ignore sendMessage errors while closing or disconnected.
        }
      }
      return;
    }
    if (window.parent !== window) {
      window.parent.postMessage({ type: "KHUDSE_UNLOCK_GRANTED" }, "*");
    }
  }, [isStandalone, originTabId]);

  const notifyVaultSaved = useCallback(() => {
    if (vaultSavedNotifiedRef.current) return;
    vaultSavedNotifiedRef.current = true;
    if (isStandalone) {
      if (originTabId > 0) {
        vaultSavePromiseRef.current = new Promise<void>((resolve) => {
          let settled = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            resolve();
          };
          const timer = window.setTimeout(finish, 350);
          try {
            getChrome()?.runtime?.sendMessage(
              {
                type: "STANDALONE_VERDICT",
                tabId: originTabId,
                outcome: "vaulted",
              },
              () => {
                window.clearTimeout(timer);
                finish();
              }
            );
          } catch {
            window.clearTimeout(timer);
            finish();
          }
        });
      }
      return;
    }
    if (window.parent !== window) {
      window.parent.postMessage({ type: "KHUDSE_VAULT_SAVED" }, "*");
    }
  }, [isStandalone, originTabId]);

  const notifyParentClose = useCallback(
    (outcome?: "unlocked" | "vaulted") => {
      if (endedRef.current) return;
      endedRef.current = true;
      clearVerdictTimer();
      const vaultAlreadySent =
        outcome === "vaulted" && vaultSavedNotifiedRef.current;
      if (isStandalone) {
        if (vaultAlreadySent) {
          const pendingSave = vaultSavePromiseRef.current;
          if (pendingSave) {
            void pendingSave.then(() => window.close());
          } else {
            window.close();
          }
          return;
        }
        if (outcome && originTabId > 0) {
          let closed = false;
          const finishClose = () => {
            if (closed) return;
            closed = true;
            window.close();
          };
          window.setTimeout(finishClose, 350);
          try {
            getChrome()?.runtime?.sendMessage(
              {
                type: "STANDALONE_VERDICT",
                tabId: originTabId,
                outcome,
              },
              () => finishClose()
            );
          } catch {
            finishClose();
          }
          return;
        }
        window.close();
        return;
      }
      if (window.parent !== window) {
        if (outcome && !vaultAlreadySent) {
          window.parent.postMessage({ type: "KHUDSE_VERDICT", outcome }, "*");
        } else {
          window.parent.postMessage({ type: "KHUDSE_EMBED_CLOSE" }, "*");
        }
      }
    },
    [isStandalone, originTabId, clearVerdictTimer]
  );

  const openStandaloneFallback = useCallback(() => {
    let closed = false;
    const finish = () => {
      if (closed) return;
      closed = true;
      notifyParentClose();
    };
    const fallbackTimer = window.setTimeout(finish, 350);
    try {
      const ch = getChrome();
      if (ch?.runtime?.sendMessage) {
        ch.runtime.sendMessage(
          {
            type: "OPEN_CALL_WINDOW",
            item,
            price,
            screen: getScreenMetrics(),
          },
          () => {
            window.clearTimeout(fallbackTimer);
            finish();
          }
        );
        return;
      }
    } catch {
      // Fall through to closing this overlay cleanly.
    }
    window.clearTimeout(fallbackTimer);
    finish();
  }, [item, price, notifyParentClose]);

  useEffect(() => {
    const workletNode = workletNodeRef.current;
    if (!workletNode) return;
    workletNode.port.postMessage({
      type: "config",
      gateEnabled: noisyRoomMode,
      muted: micMuted,
      mode: "noisy",
    });
  }, [micMuted, noisyRoomMode]);

  const releaseResources = useCallback(async (waitForFlush: boolean) => {
    playerRef.current?.stopImmediately();
    pendingSessionRef.current = null;

    const workletNode = workletNodeRef.current;
    const sourceNode = sourceNodeRef.current;
    const micAnalyser = micAnalyserRef.current;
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
      try {
        ws.send(JSON.stringify({ type: "flush" }));
        await new Promise((resolve) => window.setTimeout(resolve, 100));
      } catch {
        // Ignore send errors while closing.
      }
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
    micAnalyser?.disconnect();
    workletNode?.disconnect();
    silentGain?.disconnect();
    stream?.getTracks().forEach((track) => track.stop());

    if (captureCtx && captureCtx.state !== "closed") {
      await captureCtx.close().catch(() => {});
    }
    if (playbackCtx && playbackCtx.state !== "closed") {
      await playbackCtx.close().catch(() => {});
    }

    wsRef.current = null;
    captureCtxRef.current = null;
    playbackCtxRef.current = null;
    playerRef.current = null;
    micAnalyserRef.current = null;
    streamRef.current = null;
    sourceNodeRef.current = null;
    workletNodeRef.current = null;
    silentGainRef.current = null;
    downsamplerRef.current = null;
    callStartedRef.current = false;
  }, []);

  const connectAndStream = useCallback(
    (session: PendingAudioSession) => {
      if (
        unmountedRef.current ||
        stoppingRef.current ||
        session.seq !== callSeqRef.current
      ) {
        return;
      }

      const { captureCtx, playbackCtx, stream, auth, seq } = session;
      pendingSessionRef.current = null;
      setResumeNeeded(false);
      setActiveLang(auth.defaultLang);

      const wsBase = auth.apiBase.replace(/^http/i, "ws");
      const ws = new WebSocket(
        `${wsBase}/ws/debate?token=${encodeURIComponent(auth.token)}`
      );
      ws.binaryType = "arraybuffer";
      wsRef.current = ws;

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

      const sourceNode = captureCtx.createMediaStreamSource(stream);
      const micAnalyser = captureCtx.createAnalyser();
      micAnalyser.fftSize = 256;
      micAnalyser.smoothingTimeConstant = 0.65;
      const workletNode = new AudioWorkletNode(captureCtx, "pcm-processor");
      workletNode.port.postMessage({
        type: "config",
        gateEnabled: noisyRoomModeRef.current,
        muted: micMutedRef.current,
        mode: "noisy",
      });
      const silentGain = captureCtx.createGain();
      silentGain.gain.value = 0;

      workletNode.port.onmessage = (event: MessageEvent<ArrayBuffer>) => {
        if (!(event.data instanceof ArrayBuffer)) return;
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
        if (pcm16.length === 0) return;

        const audioPayload: ArrayBuffer =
          pcm16.buffer instanceof ArrayBuffer &&
          pcm16.byteOffset === 0 &&
          pcm16.byteLength === pcm16.buffer.byteLength
            ? pcm16.buffer
            : pcm16.slice().buffer;
        try {
          activeWs.send(audioPayload);
        } catch {
          // Socket closing; onclose will notify UI.
        }
      };

      // Keep micAnalyser in parallel so the worklet receives raw mic frames directly.
      sourceNode.connect(workletNode);
      sourceNode.connect(micAnalyser);
      workletNode.connect(silentGain);
      silentGain.connect(captureCtx.destination);

      sourceNodeRef.current = sourceNode;
      micAnalyserRef.current = micAnalyser;
      workletNodeRef.current = workletNode;
      silentGainRef.current = silentGain;

      ws.onopen = () => {
        if (
          unmountedRef.current ||
          stoppingRef.current ||
          wsRef.current !== ws ||
          seq !== callSeqRef.current
        ) {
          return;
        }
        ws.send(
          JSON.stringify({
            type: "start_call",
            item,
            price,
            languageCode: auth.defaultLang,
            voiceMode: auth.voiceMode,
            ...(auth.defaultSpeaker ? { bulbulSpeaker: auth.defaultSpeaker } : {}),
          })
        );
        callStartedRef.current = true;
        setCallStatus("live");
      };

      ws.onmessage = (event: MessageEvent<string>) => {
        if (seq !== callSeqRef.current || wsRef.current !== ws) return;
        if (typeof event.data !== "string") return;

        let msg: ServerDebateEvent;
        try {
          msg = JSON.parse(event.data) as ServerDebateEvent;
        } catch {
          return;
        }

        switch (msg.type) {
          case "vad":
            setIsUserSpeaking(msg.state === "start");
            if (
              msg.state === "start" &&
              (playerRef.current?.isPlaying() || isAiGeneratingRef.current)
            ) {
              const cutTurnId = highestAiTurnIdRef.current;
              blockedThroughTurnIdRef.current = cutTurnId;
              isAiGeneratingRef.current = false;
              setIsAiGenerating(false);
              playerRef.current?.stopImmediately();
              if (cutTurnId > 0) {
                setMessages((prev) =>
                  prev.map((entry) =>
                    entry.role === "assistant" && entry.turnId === cutTurnId
                      ? { ...entry, interrupted: true }
                      : entry
                  )
                );
              }
            }
            break;
          case "ai_mood":
            if (msg.turnId <= blockedThroughTurnIdRef.current) break;
            if (msg.turnId > highestAiTurnIdRef.current) {
              highestAiTurnIdRef.current = msg.turnId;
            }
            setCurrentMood(msg.mood);
            playerRef.current?.setMood(msg.mood);
            setMessages((prev) => {
              const idx = prev.findIndex(
                (entry) =>
                  entry.role === "assistant" && entry.turnId === msg.turnId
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
            if (msg.languageCode) {
              setActiveLang(msg.languageCode);
            }
            break;
          case "user_final": {
            const cleaned = msg.text.trim();
            setUserPartial("");
            if (msg.languageCode) setActiveLang(msg.languageCode);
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
            if (msg.turnId <= blockedThroughTurnIdRef.current) break;
            if (msg.turnId > highestAiTurnIdRef.current) {
              highestAiTurnIdRef.current = msg.turnId;
            }
            isAiGeneratingRef.current = true;
            setIsAiGenerating(true);
            setMessages((prev) => {
              const idx = prev.findIndex(
                (entry) =>
                  entry.role === "assistant" && entry.turnId === msg.turnId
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
            if (msg.turnId <= blockedThroughTurnIdRef.current) break;
            isAiGeneratingRef.current = false;
            setIsAiGenerating(false);
            setActiveLang(msg.languageCode);
            playerRef.current?.flushPreRoll();
            setMessages((prev) =>
              prev.map((entry) =>
                entry.role === "assistant" && entry.turnId === msg.turnId
                  ? { ...entry, languageCode: msg.languageCode, textDone: true }
                  : entry
              )
            );
            break;
          case "ai_audio_done":
            if (msg.turnId <= blockedThroughTurnIdRef.current) break;
            setMessages((prev) =>
              prev.map((entry) =>
                entry.role === "assistant" && entry.turnId === msg.turnId
                  ? { ...entry, audioDone: true }
                  : entry
              )
            );
            break;
          case "ai_audio":
            if (msg.turnId <= blockedThroughTurnIdRef.current) break;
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
            isAiGeneratingRef.current = false;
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
              leaningToSkip: msg.leaningToSkip,
            });
            break;
          case "memory_recall":
            setRecalledMemories(msg.matches);
            break;
          case "verdict": {
            const v: CallVerdictState = {
              outcome: msg.outcome,
              convictionScore: msg.convictionScore,
              threshold: msg.threshold,
              savedAmount: msg.savedAmount,
              vaultUntil: msg.vaultUntil,
              reason: msg.reason,
            };
            verdictRef.current = v;
            setVerdict(v);
            if (v.outcome === "unlocked") {
              notifyUnlockGranted();
            } else if (v.outcome === "vaulted") {
              notifyVaultSaved();
            }
            break;
          }
          case "error":
            setCallError(msg.message);
            break;
          default:
            break;
        }
      };

      ws.onerror = () => {
        if (!stoppingRef.current && seq === callSeqRef.current) {
          setCallError("Could not reach KhudSe call server.");
        }
      };

      ws.onclose = (event) => {
        if (stoppingRef.current || seq !== callSeqRef.current) return;
        if (verdictRef.current) {
          void releaseResources(false).then(() => {
            if (seq !== callSeqRef.current) return;
            setIsUserSpeaking(false);
            setIsAiPlaying(false);
            setIsAiGenerating(false);
            setUserPartial("");
            setCallStatus("idle");
          });
          return;
        }
        if (event.code === 4001) {
          setCallError("Authentication expired. Sign in on KhudSe and retry.");
        } else if (event.code === 4029) {
          setCallError((prev) =>
            prev && prev.trim().length > 0
              ? prev
              : event.reason || "Call limit reached. Please try again later."
          );
        } else if (event.code === 1005 || event.code === 1006) {
          setCallError("Connection dropped. Tap Restart Call to reconnect.");
        } else if (event.code !== 1000) {
          setCallError(
            `Call connection closed (${event.code}${event.reason ? `: ${event.reason}` : ""}).`
          );
        }
        void releaseResources(false).then(() => {
          if (seq !== callSeqRef.current) return;
          setIsUserSpeaking(false);
          setIsAiPlaying(false);
          setIsAiGenerating(false);
          setUserPartial("");
          setCallStatus("idle");
        });
      };
    },
    [item, price, releaseResources, notifyUnlockGranted, notifyVaultSaved]
  );

  const startLiveCall = useCallback(
    async (preUnlocked?: {
      captureCtx: AudioContext;
      playbackCtx: AudioContext;
    }) => {
      const cleanupPreUnlocked = () => {
        if (!preUnlocked) return;
        closeAudioContextQuietly(preUnlocked.captureCtx);
        closeAudioContextQuietly(preUnlocked.playbackCtx);
      };

      if (startingRef.current || unmountedRef.current || endedRef.current) {
        cleanupPreUnlocked();
        return;
      }
      startingRef.current = true;
      const mySeq = ++callSeqRef.current;

      clearVerdictTimer();
      stoppingRef.current = false;
      blockedThroughTurnIdRef.current = 0;
      highestAiTurnIdRef.current = 0;
      verdictRef.current = null;
      vaultSavedNotifiedRef.current = false;
      vaultSavePromiseRef.current = null;
      isAiGeneratingRef.current = false;

      setCallError(null);
      setMicPromptNeeded(false);
      setResumeNeeded(false);
      setShowColdStartNote(false);
      setMessages([]);
      setUserPartial("");
      setPrismState(null);
      setRecalledMemories([]);
      setVerdict(null);
      setCurrentMood("CALM");
      setIsUserSpeaking(false);
      setIsAiPlaying(false);
      setIsAiGenerating(false);
      setMicMuted(false);
      micMutedRef.current = false;
      setCallStatus("connecting");

      // Instant Permissions-Policy pre-check avoids any wasted flash on strict sites (e.g. Meesho).
      if (!isStandalone && isPermissionsPolicyMicError(null)) {
        cleanupPreUnlocked();
        startingRef.current = false;
        openStandaloneFallback();
        return;
      }

      let mediaStream: MediaStream;
      try {
        mediaStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
      } catch (err) {
        cleanupPreUnlocked();
        startingRef.current = false;
        if (unmountedRef.current || mySeq !== callSeqRef.current) return;

        const errName = err instanceof Error ? err.name : "";
        if (
          (errName === "NotAllowedError" || errName === "SecurityError") &&
          !isStandalone &&
          isPermissionsPolicyMicError(err)
        ) {
          openStandaloneFallback();
          return;
        }

        setMicPromptNeeded(true);
        setCallStatus("idle");
        if (
          errName === "NotAllowedError" ||
          errName === "PermissionDeniedError" ||
          errName === "SecurityError"
        ) {
          setCallError(
            "Microphone access is blocked. Allow microphone permission in Chrome's address bar or Site Settings, then tap below to retry."
          );
        } else {
          setCallError(getErrorMessage(err, "Microphone unavailable."));
        }
        return;
      }

      if (unmountedRef.current || mySeq !== callSeqRef.current) {
        mediaStream.getTracks().forEach((track) => track.stop());
        cleanupPreUnlocked();
        startingRef.current = false;
        return;
      }

      // Request call auth only after mic access succeeds so blocked mics never burn guest quota.
      const auth = await requestCallAuth();
      if (unmountedRef.current || mySeq !== callSeqRef.current) {
        mediaStream.getTracks().forEach((track) => track.stop());
        cleanupPreUnlocked();
        startingRef.current = false;
        return;
      }

      if (!auth.ok) {
        mediaStream.getTracks().forEach((track) => track.stop());
        cleanupPreUnlocked();
        startingRef.current = false;
        setCallStatus("idle");
        setCallError(auth.error);
        return;
      }

      const ch = getChrome();
      if (!ch?.runtime?.getURL) {
        mediaStream.getTracks().forEach((track) => track.stop());
        cleanupPreUnlocked();
        startingRef.current = false;
        setCallStatus("idle");
        setCallError(
          "Extension runtime unavailable. Refresh this tab and try again."
        );
        return;
      }

      let captureCtx: AudioContext | null = null;
      let playbackCtx: AudioContext | null = null;

      try {
        captureCtx =
          preUnlocked?.captureCtx ?? new AudioContext({ sampleRate: 16000 });
        playbackCtx =
          preUnlocked?.playbackCtx ?? new AudioContext({ sampleRate: 24000 });
        captureCtxRef.current = captureCtx;
        playbackCtxRef.current = playbackCtx;
        streamRef.current = mediaStream;

        await Promise.all([
          captureCtx.resume().catch(() => {}),
          playbackCtx.resume().catch(() => {}),
          captureCtx.audioWorklet.addModule(
            ch.runtime.getURL("pcm-processor.js")
          ),
        ]);

        if (unmountedRef.current || mySeq !== callSeqRef.current) {
          mediaStream.getTracks().forEach((track) => track.stop());
          closeAudioContextQuietly(captureCtx);
          closeAudioContextQuietly(playbackCtx);
          startingRef.current = false;
          return;
        }

        const pendingSession: PendingAudioSession = {
          seq: mySeq,
          captureCtx,
          playbackCtx,
          stream: mediaStream,
          auth,
        };

        if (
          captureCtx.state === "suspended" ||
          playbackCtx.state === "suspended"
        ) {
          pendingSessionRef.current = pendingSession;
          startingRef.current = false;
          setResumeNeeded(true);
          setCallStatus("idle");
          return;
        }

        connectAndStream(pendingSession);
        startingRef.current = false;
      } catch (err) {
        startingRef.current = false;
        if (mySeq !== callSeqRef.current) {
          mediaStream.getTracks().forEach((track) => track.stop());
          closeAudioContextQuietly(captureCtx);
          closeAudioContextQuietly(playbackCtx);
          return;
        }
        await releaseResources(false);
        setCallStatus("idle");
        setCallError(getErrorMessage(err, "Could not start live call audio."));
      }
    },
    [
      clearVerdictTimer,
      isStandalone,
      openStandaloneFallback,
      connectAndStream,
      releaseResources,
    ]
  );

  const handleMicRetryClick = useCallback(() => {
    const captureCtx = new AudioContext({ sampleRate: 16000 });
    const playbackCtx = new AudioContext({ sampleRate: 24000 });
    void captureCtx.resume().catch(() => {});
    void playbackCtx.resume().catch(() => {});
    void startLiveCall({ captureCtx, playbackCtx });
  }, [startLiveCall]);

  const handleResumeAfterTap = useCallback(async () => {
    const pending = pendingSessionRef.current;
    if (!pending) {
      void startLiveCall();
      return;
    }
    setCallStatus("connecting");
    setResumeNeeded(false);
    try {
      await Promise.all([
        pending.captureCtx.resume(),
        pending.playbackCtx.resume(),
      ]);
      connectAndStream(pending);
    } catch (err) {
      setCallError(getErrorMessage(err, "Could not start audio playback."));
      setCallStatus("idle");
    }
  }, [connectAndStream, startLiveCall]);

  const handleEndCall = useCallback(async () => {
    clearVerdictTimer();
    if (stoppingRef.current) {
      notifyParentClose(verdictRef.current?.outcome);
      return;
    }
    stoppingRef.current = true;
    callSeqRef.current += 1;
    setCallStatus("stopping");
    try {
      await releaseResources(true);
    } finally {
      stoppingRef.current = false;
      setIsUserSpeaking(false);
      setIsAiPlaying(false);
      setIsAiGenerating(false);
      setUserPartial("");
      setCallStatus("idle");
      notifyParentClose(verdictRef.current?.outcome);
    }
  }, [clearVerdictTimer, releaseResources, notifyParentClose]);

  const handleManualVault = useCallback(() => {
    const activeWs = wsRef.current;
    if (
      !activeWs ||
      activeWs.readyState !== WebSocket.OPEN ||
      verdictRef.current !== null
    ) {
      return;
    }
    activeWs.send(JSON.stringify({ type: "manual_vault" }));
  }, []);

  useEffect(() => {
    if (!isStandalone && window.parent !== window) {
      window.parent.postMessage({ type: "KHUDSE_FRAME_READY" }, "*");
    }
  }, [isStandalone]);

  useEffect(() => {
    if (callStatus !== "connecting" || callError) {
      setShowColdStartNote(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setShowColdStartNote(true);
    }, 5000);
    return () => {
      window.clearTimeout(timer);
    };
  }, [callStatus, callError]);

  useEffect(() => {
    unmountedRef.current = false;
    void startLiveCall();

    return () => {
      unmountedRef.current = true;
      startingRef.current = false;
      callSeqRef.current += 1;
      clearVerdictTimer();
      void releaseResources(false);
    };
  }, [startLiveCall, clearVerdictTimer, releaseResources]);

  if (micPromptNeeded) {
    return (
      <div className="fixed inset-0 flex items-center justify-center bg-[#0B0D10]/90 p-5 text-[#FCFBF9] backdrop-blur-2xl">
        <div className="flex w-full max-w-sm flex-col items-center gap-4 rounded-3xl border border-white/12 bg-[#141517] p-7 text-center shadow-2xl">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#1B4D3E] text-[#FCFBF9]">
            <KhudSeMark className="h-5 w-5" />
          </span>
          <h1 className="font-serif text-2xl leading-snug">
            Allow Microphone &amp; Start Call
          </h1>
          <p className="text-xs leading-relaxed text-white/65">
            Tap below to turn on your mic right here for this quick inner-voice
            check-in.
          </p>
          {callError && (
            <p className="w-full rounded-xl border border-rose-400/30 bg-rose-500/15 px-3.5 py-2 text-xs text-rose-100">
              {callError}
            </p>
          )}
          <button
            type="button"
            onClick={handleMicRetryClick}
            className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#1B4D3E] py-3 text-sm font-semibold text-[#FCFBF9] transition-colors hover:bg-[#143B2F]"
          >
            <MicIcon className="h-4 w-4" />
            <span>Allow Microphone &amp; Start Call</span>
          </button>
          <button
            type="button"
            onClick={() => notifyParentClose()}
            className="text-xs text-white/50 underline underline-offset-4 hover:text-white/85"
          >
            Cancel
          </button>
        </div>
      </div>
    );
  }

  if (resumeNeeded) {
    return (
      <div className="fixed inset-0 flex items-center justify-center bg-[#0B0D10]/90 p-5 text-[#FCFBF9] backdrop-blur-2xl">
        <div className="flex w-full max-w-sm flex-col items-center gap-4 rounded-3xl border border-white/12 bg-[#141517] p-7 text-center shadow-2xl">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#1B4D3E] text-[#FCFBF9]">
            <KhudSeMark className="h-5 w-5" />
          </span>
          <h1 className="font-serif text-2xl leading-snug">
            Tap to Start Call
          </h1>
          <p className="text-xs leading-relaxed text-white/65">
            Your browser needs one quick tap to enable live audio playback for
            this call.
          </p>
          <button
            type="button"
            onClick={() => void handleResumeAfterTap()}
            className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#1B4D3E] py-3 text-sm font-semibold text-[#FCFBF9] transition-colors hover:bg-[#143B2F]"
          >
            <MicIcon className="h-4 w-4" />
            <span>Tap to Start Call</span>
          </button>
          <button
            type="button"
            onClick={() => notifyParentClose()}
            className="text-xs text-white/50 underline underline-offset-4 hover:text-white/85"
          >
            Cancel
          </button>
        </div>
      </div>
    );
  }

  return (
    <>
      <LiveCallOverlay
        isOpen={true}
        callStatus={callStatus}
        item={item}
        price={price}
        activeLang={activeLang}
        currentMood={currentMood}
        isUserSpeaking={isUserSpeaking}
        isAiPlaying={isAiPlaying}
        isAiGenerating={isAiGenerating}
        messages={messages}
        userPartial={userPartial}
        prismState={prismState}
        threshold={getThresholdForLevel(3)}
        recalledMemories={recalledMemories}
        verdict={verdict}
        error={callError}
        playerRef={playerRef}
        micAnalyserRef={micAnalyserRef}
        onManualVault={handleManualVault}
        onEndCall={() => void handleEndCall()}
        onDismissVerdict={() => void handleEndCall()}
        onRetryCall={handleMicRetryClick}
        micMuted={micMuted}
        noisyRoomMode={noisyRoomMode}
        onToggleMute={() => setMicMuted((prev) => !prev)}
        onToggleNoisyRoom={() => setNoisyRoomMode((prev) => !prev)}
      />
      {showColdStartNote && callStatus === "connecting" && !callError && (
        <div className="pointer-events-none fixed inset-x-0 top-14 z-[60] flex justify-center px-4">
          <span className="rounded-full border border-white/10 bg-[#141517]/85 px-3.5 py-1 text-[11px] font-medium text-white/70 backdrop-blur-md">
            Waking up server... first call can take ~20s
          </span>
        </div>
      )}
    </>
  );
}

const rootIsStandalone =
  new URLSearchParams(window.location.search).get("standalone") === "1";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ExtCallErrorBoundary isStandalone={rootIsStandalone}>
      <ExtCallApp isStandalone={rootIsStandalone} />
    </ExtCallErrorBoundary>
  </StrictMode>
);
