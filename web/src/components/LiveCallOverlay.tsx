import { useEffect, useState } from "react";
import type { AiMood, PcmPlayer } from "../lib/pcmPlayer";
import { VoiceOrbCanvas } from "./VoiceOrbCanvas";
import { AiSyncedCaption, UserLiveCaption } from "./SyncedCaption";
import { LiquidBlobMeter, LiveEnergyBar } from "./LiveEnergyBar";
import {
  CheckCircleIcon,
  CloseIcon,
  MicIcon,
  MicOffIcon,
  PhoneOffIcon,
  SparkMemoryIcon,
  VaultIcon,
} from "./Icons";

export interface CallChatEntry {
  id: string;
  role: "user" | "assistant";
  turnId?: number;
  text: string;
  languageCode?: string;
  mood?: AiMood;
  interrupted?: boolean;
  textDone?: boolean;
  audioDone?: boolean;
}

export interface CallPrismState {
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

export interface CallMemoryMatch {
  item: string;
  price: number;
  verdict: string;
  summary: string;
  similarity: number;
  daysAgo: number;
}

export interface CallVerdictState {
  outcome: "unlocked" | "vaulted";
  convictionScore: number;
  threshold: number;
  savedAmount: number;
  vaultUntil?: string;
  reason?: "mindful_unlock" | "decided_to_skip" | "manual_vault" | "max_turns";
}

interface LiveCallOverlayProps {
  isOpen: boolean;
  callStatus: "idle" | "connecting" | "live" | "stopping";
  item: string;
  price: number;
  activeLang: string;
  currentMood: AiMood;
  isUserSpeaking: boolean;
  isAiPlaying: boolean;
  isAiGenerating: boolean;
  messages: CallChatEntry[];
  userPartial: string;
  prismState: CallPrismState | null;
  threshold: number;
  recalledMemories: CallMemoryMatch[];
  verdict: CallVerdictState | null;
  error: string | null;
  playerRef: React.MutableRefObject<PcmPlayer | null>;
  micAnalyserRef: React.MutableRefObject<AnalyserNode | null>;
  onManualVault: () => void;
  onEndCall: () => void;
  onDismissVerdict: () => void;
  onRetryCall?: () => void;
  micMuted?: boolean;
  noisyRoomMode?: boolean;
  onToggleMute?: () => void;
  onToggleNoisyRoom?: () => void;
}

function formatCallDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

const MOOD_LABEL: Record<AiMood, string> = {
  CALM: "Calm",
  SKEPTICAL: "Curious",
  URGENT: "Direct",
};

const MOOD_ACCENT: Record<
  AiMood,
  { dot: string; text: string; border: string }
> = {
  CALM: {
    dot: "bg-[#34D399]",
    text: "text-[#A7F3D0]",
    border: "border-[#34D399]/30",
  },
  SKEPTICAL: {
    dot: "bg-[#60A5FA]",
    text: "text-[#BFDBFE]",
    border: "border-[#60A5FA]/30",
  },
  URGENT: {
    dot: "bg-[#FB7185]",
    text: "text-[#FECDD3]",
    border: "border-[#FB7185]/30",
  },
};

export function LiveCallOverlay({
  isOpen,
  callStatus,
  item,
  price,
  activeLang,
  currentMood,
  isUserSpeaking,
  isAiPlaying,
  isAiGenerating,
  messages,
  userPartial,
  prismState,
  threshold,
  recalledMemories,
  verdict,
  error,
  playerRef,
  micAnalyserRef,
  onManualVault,
  onEndCall,
  onDismissVerdict,
  onRetryCall,
  micMuted = false,
  noisyRoomMode = false,
  onToggleMute,
  onToggleNoisyRoom,
}: LiveCallOverlayProps) {
  const [showTranscript, setShowTranscript] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(() =>
    typeof window !== "undefined" ? window.innerHeight : 800
  );

  useEffect(() => {
    const onResize = () => setViewportHeight(window.innerHeight);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const orbSize =
    viewportHeight < 640
      ? 108
      : viewportHeight < 740
        ? 136
        : viewportHeight < 860
          ? 164
          : 192;

  useEffect(() => {
    if (!isOpen) {
      setShowTranscript(false);
      setElapsedSeconds(0);
      return;
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || callStatus !== "live") {
      return;
    }
    const startedAt = Date.now() - elapsedSeconds * 1000;
    const timer = window.setInterval(() => {
      setElapsedSeconds(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => {
      window.clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, callStatus]);

  if (!isOpen) {
    return null;
  }

  const accent = MOOD_ACCENT[currentMood];
  const isAiSpeaking = isAiPlaying || isAiGenerating;
  const latestAi = [...messages]
    .reverse()
    .find((entry) => entry.role === "assistant");
  const latestUser = [...messages]
    .reverse()
    .find((entry) => entry.role === "user");
  const captionUserText = userPartial.trim() || latestUser?.text || "";
  const statusText = verdict
    ? verdict.outcome === "unlocked"
      ? "Unlocked"
      : "Saved"
    : callStatus === "connecting"
      ? "Connecting"
      : micMuted
        ? "Muted"
        : isAiSpeaking
          ? MOOD_LABEL[currentMood]
          : isUserSpeaking
            ? "Speaking"
            : "Listening";

  const score = prismState?.convictionScore ?? 0;
  const targetThreshold = prismState?.threshold ?? threshold;
  const rawB = prismState?.breakdown as
    | Partial<Record<string, number>>
    | undefined;
  const breakdown = {
    realWorldNeed: rawB?.realWorldNeed ?? rawB?.goalAware ?? 0,
    clearReasoning: rawB?.clearReasoning ?? 0,
    consciousChoice: rawB?.consciousChoice ?? rawB?.thoughtfulPause ?? 0,
    goalAndBudgetFit: rawB?.goalAndBudgetFit ?? rawB?.notDismissive ?? 0,
  };

  const saveAmountLabel =
    price > 0
      ? `Save ₹${Math.round(price).toLocaleString("en-IN")}`
      : "Skip It";

  const isLeaningToSkip =
    Boolean(prismState?.leaningToSkip) && !verdict && callStatus === "live";

  return (
    <div
      className="fixed inset-0 z-50 grid h-dvh grid-rows-[auto_minmax(0,1fr)_auto] justify-items-center overflow-hidden bg-[#0B0D10]/90 px-4 py-3 text-[#F6F5F1] backdrop-blur-2xl sm:px-8 sm:py-4 lg:px-14 animate-overlay-in"
      role="dialog"
      aria-modal="true"
      aria-label="Live call with your Inner Voice"
    >
      {/* Minimal top row */}
      <div className="flex w-full max-w-6xl shrink-0 flex-wrap items-center justify-center gap-2.5 sm:justify-between">
        <div className="flex flex-wrap items-center justify-center gap-2">
          <span className="rounded-full border border-white/10 bg-white/[0.04] px-4 py-1.5 text-xs font-medium text-white/85">
            {item}
            {price > 0 && (
              <>
                {" · "}
                <span className="tabular-nums text-white/65">
                  ₹{price.toLocaleString("en-IN")}
                </span>
              </>
            )}
          </span>
          <span
            className={`inline-flex items-center gap-2 rounded-full border ${accent.border} bg-white/[0.04] px-3.5 py-1.5 text-xs font-medium ${accent.text}`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${accent.dot} ${
                isAiSpeaking || isUserSpeaking ? "animate-pulse" : ""
              }`}
            />
            {statusText}
          </span>
        </div>

        <div className="flex items-center gap-3 text-xs text-white/55">
          {onToggleNoisyRoom && (
            <button
              type="button"
              onClick={onToggleNoisyRoom}
              aria-pressed={noisyRoomMode}
              title="Tightens mic gate to block nearby background voices"
              className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                noisyRoomMode
                  ? "border-[#34D399]/40 bg-[#34D399]/15 text-[#A7F3D0]"
                  : "border-white/12 bg-white/[0.05] text-white/65 hover:bg-white/10 hover:text-white/90"
              }`}
            >
              {noisyRoomMode ? "Focus: High" : "Focus: Auto"}
            </button>
          )}
          <span>{activeLang}</span>
          <span className="text-white/20" aria-hidden="true">
            ·
          </span>
          <span
            className="tabular-nums text-white/75"
            aria-label={`Call duration ${formatCallDuration(elapsedSeconds)}`}
          >
            {formatCallDuration(elapsedSeconds)}
          </span>
        </div>
      </div>

      {/* Center stage: pinned outer scroll wrapper with inner flex centering */}
      <div className="min-h-0 w-full max-w-6xl overflow-y-auto overscroll-contain no-scrollbar py-2">
        <div className="flex min-h-full flex-col items-center justify-center gap-3 sm:gap-4">
          <div className="relative flex shrink-0 items-center justify-center">
            <VoiceOrbCanvas
              mode="call"
              mood={currentMood}
              playerRef={playerRef}
              micAnalyserRef={micAnalyserRef}
              isAiSpeaking={isAiSpeaking}
              isUserSpeaking={isUserSpeaking}
              size={orbSize}
            />
          </div>

          {/* Live captions remain mounted even after verdict so users can keep chatting */}
          <div className="flex min-h-[64px] w-full flex-col items-center justify-center gap-2.5 px-2 text-center sm:min-h-[84px] sm:px-6">
            <div className="w-full px-2 py-1">
              <p className="mx-auto w-full max-w-xl text-balance font-serif text-[21px] leading-[1.28] tracking-[-0.01em] text-[#FCFBF9] sm:text-[26px] md:max-w-3xl lg:max-w-4xl lg:text-[32px] xl:max-w-5xl">
                {latestAi ? (
                  <AiSyncedCaption
                    entry={latestAi}
                    playerRef={playerRef}
                    isAiPlaying={isAiPlaying}
                    isAiGenerating={isAiGenerating}
                  />
                ) : callStatus === "connecting" ? (
                  "Connecting you with your inner voice…"
                ) : (
                  "Listening. Tell your inner voice why you want this."
                )}
              </p>
            </div>

            {captionUserText && (
              <UserLiveCaption
                text={captionUserText}
                isPartial={Boolean(userPartial.trim())}
              />
            )}

            {messages.length > 1 && (
              <button
                type="button"
                onClick={() => setShowTranscript((prev) => !prev)}
                className="mt-0.5 text-[11px] font-medium text-white/45 underline underline-offset-4 transition-colors hover:text-white/80"
              >
                {showTranscript ? "Hide conversation" : "Read conversation"}
              </button>
            )}
          </div>

          {/* Compact non-blocking verdict action banner */}
          {verdict && (
            <div
              className={`flex max-w-lg flex-wrap items-center justify-center gap-3 rounded-2xl border px-4 py-2.5 text-center animate-caption-rise ${
                verdict.outcome === "unlocked"
                  ? "border-[#34D399]/35 bg-[#34D399]/12 text-[#ECFDF5]"
                  : "border-white/15 bg-white/[0.08] text-white"
              }`}
            >
              <div className="flex items-center gap-2 text-xs font-medium sm:text-sm">
                {verdict.outcome === "unlocked" ? (
                  <CheckCircleIcon className="h-4 w-4 shrink-0 text-[#34D399]" />
                ) : (
                  <VaultIcon className="h-4 w-4 shrink-0 text-[#34D399]" />
                )}
                <span>
                  {verdict.outcome === "unlocked"
                    ? "Unlocked · buy mindfully"
                    : `Saved ₹${verdict.savedAmount.toLocaleString("en-IN")} to 24h Cool-Off Vault`}
                </span>
              </div>
              <button
                type="button"
                onClick={onDismissVerdict}
                className="rounded-full bg-[#FCFBF9] px-4 py-1.5 text-xs font-semibold text-[#141517] transition-opacity hover:opacity-90"
              >
                {verdict.outcome === "unlocked" ? "Proceed to Buy" : "Done"}
              </button>
              {verdict.outcome === "unlocked" && (
                <span className="text-[11px] text-white/60">
                  or keep chatting
                </span>
              )}
            </div>
          )}

          {error && (
            <div className="flex max-w-md flex-wrap items-center justify-center gap-2.5 rounded-2xl border border-rose-400/30 bg-rose-500/12 px-4 py-2 text-center text-xs text-rose-100">
              <span>{error}</span>
              {onRetryCall && callStatus === "idle" && !verdict && (
                <button
                  type="button"
                  onClick={onRetryCall}
                  className="shrink-0 rounded-full bg-[#FCFBF9] px-3 py-1 text-[11px] font-semibold text-[#141517] transition-opacity hover:opacity-90"
                >
                  Restart Call
                </button>
              )}
            </div>
          )}

          {/* Cardless live voice line + organic rising-liquid awareness blobs */}
          <div className="flex w-full max-w-md flex-col items-center gap-3.5 pt-1 sm:max-w-lg lg:max-w-xl">
            <LiveEnergyBar
              mood={currentMood}
              progress={score}
              threshold={targetThreshold}
              isAiSpeaking={isAiSpeaking}
              isUserSpeaking={isUserSpeaking}
              playerRef={playerRef}
              micAnalyserRef={micAnalyserRef}
            />

            <div
              className="flex w-full items-center justify-between px-4 sm:px-8"
              aria-label="Conversation depth"
            >
              <LiquidBlobMeter
                mood={currentMood}
                label="Need"
                description="How genuinely important or needed this item is"
                value={breakdown.realWorldNeed}
                variant={0}
              />
              <LiquidBlobMeter
                mood={currentMood}
                label="Reason"
                description="Giving yourself a clear, honest reason"
                value={breakdown.clearReasoning}
                variant={1}
              />
              <LiquidBlobMeter
                mood={currentMood}
                label="Clarity"
                description="Intentional choice rather than impulse or FOMO"
                value={breakdown.consciousChoice}
                variant={2}
              />
              <LiquidBlobMeter
                mood={currentMood}
                label="Fit"
                description="How well this fits your budget and priorities"
                value={breakdown.goalAndBudgetFit}
                variant={3}
              />
            </div>

            {recalledMemories.length > 0 && (
              <div className="flex flex-wrap items-center justify-center gap-3 pt-1 text-[11px] text-[#A7F3D0]/80">
                {recalledMemories.map((match, idx) => (
                  <span
                    key={`${match.item}-${idx}`}
                    className="inline-flex items-center gap-1.5"
                  >
                    <SparkMemoryIcon className="h-3 w-3 shrink-0 text-[#34D399]" />
                    <span>Remembers “{match.item}”</span>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Bottom action dock */}
      <div className="flex shrink-0 items-center gap-3.5 pt-2">
        {onToggleMute && (
          <button
            type="button"
            disabled={callStatus !== "live"}
            onClick={onToggleMute}
            aria-label={micMuted ? "Unmute microphone" : "Mute microphone"}
            aria-pressed={micMuted}
            title={micMuted ? "Unmute microphone" : "Mute microphone"}
            className={`flex h-12 w-12 items-center justify-center rounded-full shadow-lg transition-all hover:scale-105 disabled:opacity-40 ${
              micMuted
                ? "border border-amber-400/40 bg-amber-500/20 text-amber-200 hover:bg-amber-500/30"
                : "border border-white/10 bg-white/10 text-white/85 hover:bg-white/15"
            }`}
          >
            {micMuted ? (
              <MicOffIcon className="h-5 w-5" />
            ) : (
              <MicIcon className="h-5 w-5" />
            )}
          </button>
        )}

        <button
          type="button"
          disabled={Boolean(verdict) || callStatus !== "live"}
          onClick={onManualVault}
          className={`inline-flex items-center gap-2 rounded-full bg-[#FCFBF9] px-6 py-3 text-sm font-semibold text-[#141517] transition-all hover:scale-[1.02] disabled:opacity-40 ${
            isLeaningToSkip
              ? "ring-2 ring-[#34D399] shadow-[0_6px_28px_rgba(52,211,153,0.38)]"
              : "shadow-lg"
          }`}
        >
          <VaultIcon className="h-4 w-4 text-[#1B4D3E]" />
          <span className="tabular-nums">{saveAmountLabel}</span>
          {isLeaningToSkip && (
            <span
              className="h-2 w-2 rounded-full bg-[#10B981] animate-pulse"
              aria-hidden="true"
            />
          )}
        </button>

        <button
          type="button"
          onClick={onEndCall}
          aria-label="End call"
          className="flex h-12 w-12 items-center justify-center rounded-full bg-[#E11D48] text-white shadow-lg transition-transform hover:scale-105 hover:bg-[#BE123C]"
        >
          <PhoneOffIcon className="h-5 w-5" />
        </button>
      </div>

      {/* Roomy conversation transcript drawer (uses full laptop width comfortably) */}
      {showTranscript && (
        <div
          className="fixed inset-x-4 bottom-24 z-50 mx-auto max-h-80 w-auto max-w-xl overflow-y-auto rounded-2xl border border-white/12 bg-[#111419]/95 p-6 shadow-2xl backdrop-blur-xl sm:inset-x-8 md:max-w-3xl lg:max-w-4xl xl:max-w-5xl animate-caption-rise"
          role="region"
          aria-label="Full call transcript"
        >
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-xs font-medium text-white/60">Conversation</h3>
            <button
              type="button"
              onClick={() => setShowTranscript(false)}
              aria-label="Close transcript"
              className="rounded-full p-1 text-white/60 transition-colors hover:bg-white/10 hover:text-white"
            >
              <CloseIcon className="h-4 w-4" />
            </button>
          </div>
          <div className="space-y-4">
            {messages.map((entry) => (
              <div
                key={entry.id}
                className={`flex flex-col gap-0.5 ${
                  entry.role === "user" ? "items-end text-right" : "items-start text-left"
                }`}
              >
                <p className="text-[11px] font-medium text-white/45">
                  {entry.role === "user" ? "You" : "Inner Voice"}
                  {entry.interrupted ? " · interrupted" : ""}
                </p>
                <p
                  className={
                    entry.role === "assistant"
                      ? "max-w-[72ch] font-serif text-lg leading-snug text-white/92"
                      : "max-w-[68ch] text-sm leading-relaxed text-white/75"
                  }
                >
                  {entry.text}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
