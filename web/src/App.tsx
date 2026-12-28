import { useCallback, useEffect, useRef, useState } from "react";
import {
  ApiError,
  TOKEN_STORAGE_KEY,
  WS_BASE,
  fetchGoals,
  fetchMe,
  fetchSessions,
  loginAsGuest,
  loginUser,
  registerUser,
  type DebateSessionItem,
  type GoalItem,
  type GoalStats,
  type UserProfile,
} from "./lib/api";
import { Pcm16Downsampler } from "./lib/resample";
import { PcmPlayer, type AiMood } from "./lib/pcmPlayer";
import { getThresholdForLevel } from "./lib/languages";
import { Navbar } from "./components/Navbar";
import { AuthModal } from "./components/AuthModal";
import { HeroDemoStage } from "./components/HeroDemoStage";
import { Reveal } from "./components/MotionPrimitives";
import { VoiceOrbCanvas } from "./components/VoiceOrbCanvas";
import { useI18n } from "./i18n/I18nContext";
import {
  CheckoutPlayground,
  type VerdictBannerState,
  type VoiceMode,
} from "./components/CheckoutPlayground";
import {
  LiveCallOverlay,
  type CallChatEntry,
  type CallMemoryMatch,
  type CallPrismState,
  type CallVerdictState,
} from "./components/LiveCallOverlay";
import { VoiceStudioSection } from "./components/VoiceStudioSection";
import { VaultBentoSection } from "./components/VaultBentoSection";
import { ExtensionBanner } from "./components/ExtensionBanner";
import { ArrowRightIcon, CloseIcon, KhudSeMark, PhoneCallIcon } from "./components/Icons";

const WS_DEBATE_URL = `${WS_BASE}/ws/debate`;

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
      type: "ai_audio_done";
      turnId: number;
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
        realWorldNeed: number;
        clearReasoning: number;
        consciousChoice: number;
        goalAndBudgetFit: number;
      };
      leaningToSkip?: boolean;
    }
  | {
      type: "memory_recall";
      matches: CallMemoryMatch[];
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

function getErrorMessage(err: unknown): string {
  if (err instanceof ApiError || err instanceof Error) {
    return err.message;
  }
  return "Something went wrong";
}

export default function App() {
  const { t } = useI18n();
  // Auth state
  const [token, setToken] = useState<string | null>(() =>
    localStorage.getItem(TOKEN_STORAGE_KEY)
  );
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<"login" | "register">(
    "login"
  );

  // Goals, Vault & History state
  const [goals, setGoals] = useState<GoalItem[]>([]);
  const [activeGoal, setActiveGoal] = useState<GoalItem | null>(null);
  const [stats, setStats] = useState<GoalStats>({
    totalSaved: 0,
    totalCalls: 0,
    vaultedCount: 0,
    unlockedCount: 0,
  });
  const [vaultItems, setVaultItems] = useState<DebateSessionItem[]>([]);
  const [recentSessions, setRecentSessions] = useState<DebateSessionItem[]>([]);

  // Playground setup state
  const [startLang, setStartLang] = useState("en-IN");
  const [voiceMode, setVoiceMode] = useState<VoiceMode>("bulbul");
  const [initialCustomItem, setInitialCustomItem] = useState<{
    item: string;
    price: number;
  } | null>(null);
  const [extensionCall, setExtensionCall] = useState<{
    item: string;
    price: number;
  } | null>(null);
  const [isEmbedMode] = useState(
    () => new URLSearchParams(window.location.search).get("embed") === "1"
  );
  const [embedPayload] = useState<{ item: string; price: number }>(() => {
    const params = new URLSearchParams(window.location.search);
    const rawItem = params.get("item")?.trim() || "Order";
    const parsed = Number(params.get("price") ?? 0);
    const safePrice =
      Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed) : 0;
    return { item: rawItem, price: safePrice };
  });
  const lastVerdictOutcomeRef = useRef<"unlocked" | "vaulted" | null>(null);
  const [lastVerdictBanner, setLastVerdictBanner] =
    useState<VerdictBannerState | null>(null);

  // Live call state
  const [callStatus, setCallStatus] = useState<
    "idle" | "connecting" | "live" | "stopping"
  >("idle");
  const [overlayOpen, setOverlayOpen] = useState(false);
  const [callItem, setCallItem] = useState("");
  const [callPrice, setCallPrice] = useState(0);
  const [activeLang, setActiveLang] = useState("en-IN");
  const [currentMood, setCurrentMood] = useState<AiMood>("CALM");
  const [isUserSpeaking, setIsUserSpeaking] = useState(false);
  const [isAiPlaying, setIsAiPlaying] = useState(false);
  const [isAiGenerating, setIsAiGenerating] = useState(false);
  const [messages, setMessages] = useState<CallChatEntry[]>([]);
  const [userPartial, setUserPartial] = useState("");
  const [prismState, setPrismState] = useState<CallPrismState | null>(null);
  const [recalledMemories, setRecalledMemories] = useState<CallMemoryMatch[]>(
    []
  );
  const [verdict, setVerdict] = useState<CallVerdictState | null>(null);
  const [callError, setCallError] = useState<string | null>(null);
  const [micMuted, setMicMuted] = useState(false);
  const [noisyRoomMode, setNoisyRoomMode] = useState(false);

  // Audio / WS refs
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
  const stoppingRef = useRef(false);
  const callStartedRef = useRef(false);
  const blockedThroughTurnIdRef = useRef(0);
  const highestAiTurnIdRef = useRef(0);
  const userPickedVoiceRef = useRef(false);
  const verdictTimerRef = useRef<number | null>(null);
  const callItemRef = useRef("");
  const callStatusRef = useRef<"idle" | "connecting" | "live" | "stopping">("idle");
  const isAiGeneratingRef = useRef(false);
  const tokenRef = useRef<string | null>(token);
  const micMutedRef = useRef(false);
  const noisyRoomModeRef = useRef(false);

  callStatusRef.current = callStatus;
  isAiGeneratingRef.current = isAiGenerating;
  tokenRef.current = token;
  micMutedRef.current = micMuted;
  noisyRoomModeRef.current = noisyRoomMode;

  const hasClonedVoice = Boolean(user?.voiceId);
  const threshold = getThresholdForLevel(user?.strictnessLevel ?? 3);

  const refreshAccountData = useCallback(async (activeToken: string) => {
    try {
      const [goalsRes, sessionsRes] = await Promise.all([
        fetchGoals(activeToken),
        fetchSessions(activeToken),
      ]);
      setGoals(goalsRes.goals);
      setActiveGoal(goalsRes.activeGoal);
      setStats(goalsRes.stats);
      setVaultItems(sessionsRes.vaultItems);
      setRecentSessions(sessionsRes.sessions);
    } catch {
      // Keep page calm if a background refresh fails temporarily.
    }
  }, []);

  // Restore session on initial load
  useEffect(() => {
    if (!token) {
      setUser(null);
      setGoals([]);
      setActiveGoal(null);
      setStats({ totalSaved: 0, totalCalls: 0, vaultedCount: 0, unlockedCount: 0 });
      setVaultItems([]);
      setRecentSessions([]);
      return;
    }

    let cancelled = false;
    fetchMe(token)
      .then(({ user: currentUser }) => {
        if (cancelled) return;
        setUser(currentUser);
        void refreshAccountData(token);
      })
      .catch((err) => {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 401) {
          localStorage.removeItem(TOKEN_STORAGE_KEY);
          setToken(null);
          setUser(null);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [token, refreshAccountData]);

  // Sync KhudSe JWT to the MV3 extension (top-level tabs only)
  useEffect(() => {
    if (isEmbedMode || window.top !== window.self) return;
    window.postMessage(
      { type: "KHUDSE_SYNC_TOKEN", token: token ?? null },
      window.location.origin
    );
  }, [token, isEmbedMode]);

  // Embedded iframe handshake when launched directly over a checkout page
  useEffect(() => {
    if (!isEmbedMode || window.parent === window) return;

    const onMessage = (event: MessageEvent<unknown>) => {
      const data = event.data;
      if (
        !data ||
        typeof data !== "object" ||
        (data as { type?: unknown }).type !== "KHUDSE_AUTH_TOKEN"
      ) {
        return;
      }
      const receivedToken = (data as { token?: unknown }).token;
      if (typeof receivedToken === "string" && receivedToken.trim().length > 0) {
        const cleaned = receivedToken.trim();
        localStorage.setItem(TOKEN_STORAGE_KEY, cleaned);
        setToken(cleaned);
      }
    };

    window.addEventListener("message", onMessage);
    window.parent.postMessage({ type: "KHUDSE_EMBED_READY" }, "*");

    return () => {
      window.removeEventListener("message", onMessage);
    };
  }, [isEmbedMode]);

  // URL param support for Piece 8 Chrome Extension (?item=...&price=...&source=extension)
  useEffect(() => {
    if (isEmbedMode) return;
    const params = new URLSearchParams(window.location.search);
    const paramItem = params.get("item")?.trim();
    const paramPriceRaw = params.get("price");
    const fromExtension = params.get("source") === "extension";
    if (paramItem) {
      const parsed = Number(paramPriceRaw ?? 0);
      const safePrice =
        Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed) : 0;
      setInitialCustomItem({ item: paramItem, price: safePrice });
      if (fromExtension) {
        setExtensionCall({ item: paramItem, price: safePrice });
      } else {
        window.setTimeout(() => {
          document
            .getElementById("playground")
            ?.scrollIntoView({ behavior: "smooth" });
        }, 220);
      }
    }
  }, []);

  const clearExtensionQueryParams = useCallback(() => {
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete("item");
      url.searchParams.delete("price");
      url.searchParams.delete("source");
      window.history.replaceState({}, "", url.pathname + url.search + url.hash);
    } catch {
      // Ignore URL rewrite errors.
    }
  }, []);

  // Keep starting language & voice mode synced while idle
  useEffect(() => {
    if (user?.defaultLang && callStatus === "idle") {
      setStartLang(user.defaultLang);
      setActiveLang(user.defaultLang);
    }
  }, [user?.defaultLang, callStatus]);

  useEffect(() => {
    if (callStatus !== "idle") return;
    if (!hasClonedVoice) {
      userPickedVoiceRef.current = false;
      setVoiceMode("bulbul");
    } else if (!userPickedVoiceRef.current) {
      setVoiceMode("clone");
    }
  }, [hasClonedVoice, callStatus]);

  const clearVerdictTimer = useCallback(() => {
    if (verdictTimerRef.current !== null) {
      window.clearTimeout(verdictTimerRef.current);
      verdictTimerRef.current = null;
    }
  }, []);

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

  const releaseCallResources = useCallback(async (waitForFlush: boolean) => {
    playerRef.current?.stopImmediately();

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
      ws.send(JSON.stringify({ type: "flush" }));
      await new Promise((resolve) => window.setTimeout(resolve, 100));
    }

    if (ws) {
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.close(1000, "Call ended");
      }
    }

    sourceNode?.disconnect();
    micAnalyser?.disconnect();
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
    micAnalyserRef.current = null;
    streamRef.current = null;
    sourceNodeRef.current = null;
    workletNodeRef.current = null;
    silentGainRef.current = null;
    downsamplerRef.current = null;
    callStartedRef.current = false;
  }, []);

  useEffect(() => {
    return () => {
      clearVerdictTimer();
      void releaseCallResources(false);
    };
  }, [clearVerdictTimer, releaseCallResources]);

  const handleEndCall = useCallback(async () => {
    clearVerdictTimer();
    const hasLiveResources = Boolean(
      wsRef.current ||
        captureCtxRef.current ||
        playbackCtxRef.current ||
        streamRef.current
    );
    if (
      stoppingRef.current ||
      (callStatusRef.current === "idle" && !hasLiveResources)
    ) {
      setOverlayOpen(false);
      return;
    }
    stoppingRef.current = true;
    callStatusRef.current = "stopping";
    setCallStatus("stopping");

    try {
      await releaseCallResources(true);
    } finally {
      setIsUserSpeaking(false);
      setIsAiPlaying(false);
      setIsAiGenerating(false);
      setUserPartial("");
      callStatusRef.current = "idle";
      setCallStatus("idle");
      setOverlayOpen(false);
      stoppingRef.current = false;
      const activeTok = tokenRef.current;
      if (activeTok) {
        void refreshAccountData(activeTok);
      }
      if (isEmbedMode && window.parent !== window) {
        const outcome = lastVerdictOutcomeRef.current;
        lastVerdictOutcomeRef.current = null;
        if (outcome) {
          window.parent.postMessage({ type: "KHUDSE_VERDICT", outcome }, "*");
        } else {
          window.parent.postMessage({ type: "KHUDSE_EMBED_CLOSE" }, "*");
        }
      }
    }
  }, [clearVerdictTimer, releaseCallResources, refreshAccountData, isEmbedMode]);

  const handleDismissVerdict = useCallback(() => {
    void handleEndCall();
  }, [handleEndCall]);

  async function ensureGuestSession(): Promise<string> {
    const existingToken = token ?? localStorage.getItem(TOKEN_STORAGE_KEY);
    if (existingToken) {
      try {
        const { user: existingUser } = await fetchMe(existingToken);
        setToken(existingToken);
        setUser(existingUser);
        return existingToken;
      } catch {
        localStorage.removeItem(TOKEN_STORAGE_KEY);
        setToken(null);
        setUser(null);
      }
    }
    const response = await loginAsGuest();
    localStorage.setItem(TOKEN_STORAGE_KEY, response.token);
    setToken(response.token);
    setUser(response.user);
    void refreshAccountData(response.token);
    return response.token;
  }

  async function handleTryLiveDemo() {
    setAuthLoading(true);
    setAuthError(null);
    try {
      await ensureGuestSession();
    } catch (err) {
      setCallError(getErrorMessage(err));
    } finally {
      setAuthLoading(false);
      document
        .getElementById("playground")
        ?.scrollIntoView({ behavior: "smooth" });
    }
  }

  async function handleAuthSubmit(payload: {
    mode: "login" | "register";
    name: string;
    email: string;
    password: string;
  }) {
    setAuthLoading(true);
    setAuthError(null);
    try {
      const response =
        payload.mode === "register"
          ? await registerUser({
              name: payload.name,
              email: payload.email,
              password: payload.password,
            })
          : await loginUser({
              email: payload.email,
              password: payload.password,
            });
      localStorage.setItem(TOKEN_STORAGE_KEY, response.token);
      setToken(response.token);
      setUser(response.user);
      setAuthModalOpen(false);
      void refreshAccountData(response.token);
    } catch (err) {
      setAuthError(getErrorMessage(err));
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleGuestContinue() {
    setAuthLoading(true);
    setAuthError(null);
    try {
      await ensureGuestSession();
      setAuthModalOpen(false);
    } catch (err) {
      setAuthError(getErrorMessage(err));
    } finally {
      setAuthLoading(false);
    }
  }

  function handleLogout() {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    setToken(null);
    setUser(null);
    setAuthError(null);
    setLastVerdictBanner(null);
  }

  async function handlePlaceOrder(payload: { item: string; price: number }) {
    if (callStatus !== "idle") return;

    // USER GESTURE RULE: create/resume AudioContexts and request mic
    // synchronously inside the click handler BEFORE any async loginAsGuest() await.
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

    const trimmedItem = payload.item.trim();
    const safePrice =
      Number.isFinite(payload.price) && payload.price >= 0 ? payload.price : 0;
    const effectiveVoiceMode: VoiceMode =
      voiceMode === "clone" && hasClonedVoice ? "clone" : "bulbul";

    clearVerdictTimer();
    lastVerdictOutcomeRef.current = null;
    callItemRef.current = trimmedItem;
    setCallError(null);
    setLastVerdictBanner(null);
    setCallItem(trimmedItem);
    setCallPrice(safePrice);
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
    setActiveLang(startLang);
    setCallStatus("connecting");
    setOverlayOpen(true);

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

    let activeToken: string;
    try {
      activeToken = await ensureGuestSession();
    } catch (err) {
      await releaseCallResources(false);
      setCallStatus("idle");
      setOverlayOpen(false);
      setCallError(`Could not start demo session: ${getErrorMessage(err)}`);
      return;
    }

    const ws = new WebSocket(
      `${WS_DEBATE_URL}?token=${encodeURIComponent(activeToken)}`
    );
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
          if (msg.turnId <= blockedThroughTurnIdRef.current) break;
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
          setVerdict(v);
          lastVerdictOutcomeRef.current = v.outcome;
          setLastVerdictBanner({ ...v, item: callItemRef.current });
          void refreshAccountData(activeToken);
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
      if (!stoppingRef.current) {
        setCallError("Connection error on live call.");
      }
    };

    ws.onclose = (event) => {
      if (stoppingRef.current) return;
      if (event.code === 4001) {
        setCallError("Authentication expired. Please sign in again.");
      } else if (event.code === 4029) {
        setCallError((prev) =>
          prev && prev.trim().length > 0
            ? prev
            : event.reason || "Call limit reached. Please try again later."
        );
      }
      void releaseCallResources(false).then(() => {
        setIsUserSpeaking(false);
        setIsAiPlaying(false);
        setIsAiGenerating(false);
        setUserPartial("");
        setCallStatus("idle");
        void refreshAccountData(activeToken);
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
        stream.getTracks().forEach((t) => t.stop());
        if (captureCtx.state !== "closed") await captureCtx.close();
        if (playbackCtx.state !== "closed") await playbackCtx.close();
        return;
      }

      streamRef.current = stream;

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
        activeWs.send(audioPayload);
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
    } catch (err) {
      await releaseCallResources(false);
      setIsUserSpeaking(false);
      setIsAiPlaying(false);
      setIsAiGenerating(false);
      setCallStatus("idle");
      setOverlayOpen(false);
      setCallError(`Could not start live call: ${getErrorMessage(err)}`);
    }
  }

  function handleManualVault() {
    const activeWs = wsRef.current;
    if (!activeWs || activeWs.readyState !== WebSocket.OPEN || verdict !== null) {
      return;
    }
    activeWs.send(JSON.stringify({ type: "manual_vault" }));
  }

  const isCallActive = callStatus === "connecting" || callStatus === "live";

  if (isEmbedMode) {
    return (
      <div className="fixed inset-0 flex flex-col items-center justify-center bg-[#0B0D10]/92 px-6 text-center text-[#FCFBF9] backdrop-blur-2xl">
        {!overlayOpen ? (
          <div className="flex w-full max-w-sm flex-col items-center gap-4">
            <VoiceOrbCanvas
              mode="hero"
              mood="CALM"
              aiLevel={0}
              micLevel={0}
              isAiSpeaking={false}
              isUserSpeaking={false}
              size={148}
            />
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-[#34D399]">
                KhudSe · Inner Voice
              </p>
              <h1 className="text-balance font-serif text-2xl leading-snug text-[#FCFBF9]">
                {embedPayload.item}
              </h1>
              {embedPayload.price > 0 && (
                <p className="font-mono text-lg font-semibold tabular-nums text-[#A7F3D0]">
                  ₹{embedPayload.price.toLocaleString("en-IN")}
                </p>
              )}
            </div>

            {callError && (
              <p className="rounded-xl border border-rose-400/30 bg-rose-500/15 px-3.5 py-2 text-xs text-rose-100">
                {callError}
              </p>
            )}

            <button
              type="button"
              disabled={isCallActive}
              onClick={() => void handlePlaceOrder(embedPayload)}
              className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#1B4D3E] py-3.5 text-sm font-semibold text-[#FCFBF9] shadow-[0_10px_28px_-10px_rgba(27,77,62,0.75)] transition-colors hover:bg-[#143B2F] disabled:opacity-60"
            >
              <PhoneCallIcon className="h-4 w-4" />
              <span>Tap to Speak</span>
            </button>

            <button
              type="button"
              onClick={() =>
                window.parent.postMessage({ type: "KHUDSE_EMBED_CLOSE" }, "*")
              }
              className="text-xs text-white/50 underline underline-offset-4 transition-colors hover:text-white/85"
            >
              Cancel
            </button>
          </div>
        ) : null}

        <LiveCallOverlay
          isOpen={overlayOpen}
          callStatus={callStatus}
          item={callItem}
          price={callPrice}
          activeLang={activeLang}
          currentMood={currentMood}
          isUserSpeaking={isUserSpeaking}
          isAiPlaying={isAiPlaying}
          isAiGenerating={isAiGenerating}
          messages={messages}
          userPartial={userPartial}
          prismState={prismState}
          threshold={threshold}
          recalledMemories={recalledMemories}
          verdict={verdict}
          error={callError}
          playerRef={playerRef}
          micAnalyserRef={micAnalyserRef}
          onManualVault={handleManualVault}
          onEndCall={() => void handleEndCall()}
          onDismissVerdict={handleDismissVerdict}
          micMuted={micMuted}
          noisyRoomMode={noisyRoomMode}
          onToggleMute={() => setMicMuted((prev) => !prev)}
          onToggleNoisyRoom={() => setNoisyRoomMode((prev) => !prev)}
        />
      </div>
    );
  }

  return (
    <div className="relative min-h-screen bg-[#F6F5F1] text-[#141517]">
      {/* Subtle global paper grain */}
      <div
        className="paper-grain pointer-events-none fixed inset-0 z-0"
        aria-hidden="true"
      />

      <Navbar
        user={user}
        authLoading={authLoading}
        onOpenAuth={(mode) => {
          setAuthError(null);
          setAuthModalMode(mode);
          setAuthModalOpen(true);
        }}
        onTryDemo={() => void handleTryLiveDemo()}
        onLogout={handleLogout}
      />

      {/* One-click Incoming Inner Voice Call handoff card when launched from the Chrome extension */}
      {extensionCall && !overlayOpen && (
        <div
          className="fixed inset-x-3 top-20 z-50 mx-auto max-w-md animate-caption-rise sm:inset-x-4"
          role="dialog"
          aria-label="Incoming Inner Voice Call"
        >
          <div className="rounded-3xl border border-white/12 bg-[#141517]/96 p-5 text-[#FCFBF9] shadow-[0_24px_60px_-18px_rgba(0,0,0,0.55)] backdrop-blur-xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#1B4D3E] text-[#FCFBF9]">
                  <KhudSeMark className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-[#34D399]">
                    Incoming Inner Voice Call
                  </p>
                  <p className="truncate font-serif text-lg leading-snug text-[#FCFBF9]">
                    {extensionCall.item}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Dismiss incoming call"
                onClick={() => {
                  setExtensionCall(null);
                  clearExtensionQueryParams();
                }}
                className="rounded-full p-1 text-white/55 transition-colors hover:bg-white/10 hover:text-white"
              >
                <CloseIcon className="h-4 w-4" />
              </button>
            </div>

            {extensionCall.price > 0 && (
              <p className="mt-2 font-mono text-base font-semibold tabular-nums text-[#A7F3D0]">
                ₹{extensionCall.price.toLocaleString("en-IN")}
              </p>
            )}

            <button
              type="button"
              disabled={isCallActive}
              onClick={() => {
                const payload = extensionCall;
                setExtensionCall(null);
                clearExtensionQueryParams();
                void handlePlaceOrder(payload);
              }}
              className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#1B4D3E] py-3 text-sm font-semibold text-[#FCFBF9] shadow-[0_10px_24px_-10px_rgba(27,77,62,0.65)] transition-colors hover:bg-[#143B2F] disabled:opacity-60"
            >
              <PhoneCallIcon className="h-4 w-4" />
              <span>Answer Call Now</span>
            </button>
          </div>
        </div>
      )}

      <main className="relative z-10">
        {/* Section 1: Hero */}
        <section
          id="top"
          className="relative px-5 pb-16 pt-28 text-center sm:px-8 sm:pb-24 sm:pt-32"
        >
          <div className="mx-auto max-w-5xl">
            <Reveal y={14}>
              <h1 className="mx-auto max-w-3xl font-serif text-[2.75rem] font-normal leading-[1.04] tracking-[-0.03em] text-[#141517] sm:text-[4.25rem]">
                {t.hero.titleLine1}
                <br />
                <span className="text-[#57534E]">{t.hero.titlePrefix2} </span>
                <em className="font-serif italic text-[#1B4D3E]">
                  {t.hero.titleAccent}
                </em>
              </h1>

              <p className="mx-auto mt-4 max-w-xl text-sm leading-relaxed text-[#57534E] sm:text-base">
                {t.hero.subtitle}
              </p>

              <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  disabled={authLoading}
                  onClick={() => void handleTryLiveDemo()}
                  className="inline-flex items-center gap-2 rounded-full bg-[#141517] px-6 py-3 text-sm font-medium text-[#FCFBF9] khudse-pill-shadow transition-all hover:bg-[#1B4D3E] disabled:opacity-60"
                >
                  <span>
                    {authLoading ? t.nav.starting : t.hero.ctaPrimary}
                  </span>
                  <ArrowRightIcon className="h-4 w-4" />
                </button>

                <a
                  href="#voice-studio"
                  className="inline-flex items-center rounded-full border border-[#E6E3DC] bg-[#FCFBF9] px-6 py-3 text-sm font-medium text-[#141517] khudse-pill-shadow transition-colors hover:bg-[#EFECE5]"
                >
                  {t.hero.ctaSecondary}
                </a>
              </div>

              <p className="mt-4 text-xs text-[#78716C]">{t.hero.metaNote}</p>
            </Reveal>

            <Reveal delay={0.12}>
              <HeroDemoStage />
            </Reveal>
          </div>
        </section>

        {/* Section 2: Embedded Checkout Playground */}
        <CheckoutPlayground
          activeGoal={activeGoal}
          hasClonedVoice={hasClonedVoice}
          startLang={startLang}
          voiceMode={voiceMode}
          isCallActive={isCallActive}
          error={overlayOpen ? null : callError}
          lastVerdict={lastVerdictBanner}
          initialCustomItem={initialCustomItem}
          onStartLangChange={(lang) => {
            setStartLang(lang);
            setActiveLang(lang);
          }}
          onVoiceModeChange={(mode) => {
            userPickedVoiceRef.current = true;
            setVoiceMode(mode);
          }}
          onPlaceOrder={(payload) => void handlePlaceOrder(payload)}
          onClearVerdict={() => setLastVerdictBanner(null)}
        />

        {/* Section 3: Voice Studio & Tone */}
        <VoiceStudioSection
          token={token}
          user={user}
          onUserUpdate={(updated) => setUser(updated)}
          onRequireAuth={() => {
            setAuthError(null);
            setAuthModalMode("login");
            setAuthModalOpen(true);
          }}
        />

        {/* Section 4: Goals, Vault & Receipt Scanner Bento */}
        <VaultBentoSection
          token={token}
          user={user}
          goals={goals}
          activeGoal={activeGoal}
          stats={stats}
          vaultItems={vaultItems}
          recentSessions={recentSessions}
          onGoalsUpdated={async () => {
            if (token) await refreshAccountData(token);
          }}
          onRequireAuth={() => {
            setAuthError(null);
            setAuthModalMode("login");
            setAuthModalOpen(true);
          }}
        />
      </main>

      {/* Footer: Extension Banner */}
      <ExtensionBanner />

      {/* Sign In / Register Modal */}
      <AuthModal
        isOpen={authModalOpen}
        mode={authModalMode}
        loading={authLoading}
        error={authError}
        onModeChange={(nextMode) => {
          setAuthModalMode(nextMode);
          setAuthError(null);
        }}
        onClose={() => setAuthModalOpen(false)}
        onSubmit={handleAuthSubmit}
        onGuestContinue={handleGuestContinue}
      />

      {/* Full-Screen Obsidian Live Call Overlay */}
      <LiveCallOverlay
        isOpen={overlayOpen}
        callStatus={callStatus}
        item={callItem}
        price={callPrice}
        activeLang={activeLang}
        currentMood={currentMood}
        isUserSpeaking={isUserSpeaking}
        isAiPlaying={isAiPlaying}
        isAiGenerating={isAiGenerating}
        messages={messages}
        userPartial={userPartial}
        prismState={prismState}
        threshold={threshold}
        recalledMemories={recalledMemories}
        verdict={verdict}
        error={callError}
        playerRef={playerRef}
        micAnalyserRef={micAnalyserRef}
        onManualVault={handleManualVault}
        onEndCall={() => void handleEndCall()}
        onDismissVerdict={handleDismissVerdict}
        micMuted={micMuted}
        noisyRoomMode={noisyRoomMode}
        onToggleMute={() => setMicMuted((prev) => !prev)}
        onToggleNoisyRoom={() => setNoisyRoomMode((prev) => !prev)}
      />
    </div>
  );
}
