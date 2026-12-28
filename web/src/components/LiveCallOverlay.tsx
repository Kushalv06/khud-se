import { useEffect, useState } from "react";
import type { AiMood, PcmPlayer } from "../lib/pcmPlayer";
import { VoiceOrbCanvas } from "./VoiceOrbCanvas";
import { AiSyncedCaption, UserLiveCaption } from "./SyncedCaption";
import { LiquidBlobMeter, LiveEnergyBar } from "./LiveEnergyBar";
import {
  CheckCircleIcon,
  CloseIcon,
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
    goalAware: number;
    thoughtfulPause: number;
    clearReasoning: number;
    notDismissive: number;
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
    viewportHeight < 660 ? 140 : viewportHeight < 760 ? 176 : 224;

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
    if (!isOpen || callStatus !== "live" || verdict) {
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
  }, [isOpen, callStatus, verdict]);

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
      : isAiSpeaking
        ? MOOD_LABEL[currentMood]
        : isUserSpeaking
          ? "Speaking"
          : "Listening";

  const score = prismState?.convictionScore ?? 0;
  const targetThreshold = prismState?.threshold ?? threshold;
  const breakdown = prismState?.breakdown ?? {
    goalAware: 0,
    thoughtfulPause: 0,
    clearReasoning: 0,
    notDismissive: 0,
  };

  const saveAmountLabel =
    price > 0
      ? `Save ₹${Math.round(price).toLocaleString("en-IN")}`
      : "Skip It";

  const isLeaningToSkip =
    Boolean(prismState?.leaningToSkip) && !verdict && callStatus === "live";

  return (
    <div
      className="fixed inset-0 z-50 flex h-dvh flex-col items-center justify-between overflow-hidden bg-[#0B0D10]/90 px-4 py-4 text-[#F6F5F1] backdrop-blur-2xl sm:px-8 sm:py-5 lg:px-14 animate-overlay-in"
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

      {/* Center stage: centered orb + wide editorial captions + organic energy bar & liquid blobs */}
      <div className="flex min-h-0 w-full max-w-6xl flex-1 flex-col items-center justify-center gap-3 overflow-y-auto py-2 sm:gap-4">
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

        {/* Verdict state */}
        {verdict ? (
          <div
            className={`flex max-w-md flex-col items-center gap-3 rounded-3xl border px-7 py-6 text-center animate-caption-rise ${
              verdict.outcome === "unlocked"
                ? "border-[#34D399]/30 bg-[#34D399]/10 text-[#ECFDF5]"
                : "border-white/15 bg-white/[0.06] text-white"
            }`}
          >
            <div className="flex items-center gap-2.5 text-base font-medium">
              {verdict.outcome === "unlocked" ? (
                <CheckCircleIcon className="h-5 w-5 text-[#34D399]" />
              ) : (
                <VaultIcon className="h-5 w-5 text-[#34D399]" />
              )}
              <span>
                {verdict.outcome === "unlocked"
                  ? "All yours - buy mindfully"
                  : verdict.reason === "decided_to_skip" ||
                      verdict.reason === "manual_vault"
                    ? `Nice call, saved ₹${verdict.savedAmount.toLocaleString("en-IN")}`
                    : `Held safely · ₹${verdict.savedAmount.toLocaleString("en-IN")} saved`}
              </span>
            </div>
            <p className="text-xs leading-relaxed text-white/65">
              {verdict.outcome === "unlocked"
                ? "You paused and thought it through clearly."
                : "Set aside in your cool-off vault toward your goal."}
            </p>
            <button
              type="button"
              onClick={onDismissVerdict}
              className="mt-1 rounded-full bg-[#FCFBF9] px-6 py-2 text-xs font-semibold text-[#141517] transition-opacity hover:opacity-90"
            >
              Done
            </button>
          </div>
        ) : (
          <div className="flex min-h-[64px] w-full flex-col items-center justify-center gap-3 px-2 text-center sm:min-h-[96px] sm:px-6">
            <p className="w-full max-w-xl text-balance font-serif text-[21px] leading-[1.28] tracking-[-0.01em] text-[#FCFBF9] sm:text-[28px] md:max-w-3xl lg:max-w-4xl lg:text-[34px] xl:max-w-5xl">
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
        )}

        {error && (
          <div className="max-w-md rounded-2xl border border-rose-400/30 bg-rose-500/12 px-4 py-2 text-center text-xs text-rose-100">
            {error}
          </div>
        )}

        {/* Cardless live voice line + organic rising-liquid awareness blobs */}
        <div className="flex w-full max-w-md flex-col items-center gap-4 pt-2 sm:max-w-lg lg:max-w-xl">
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
              label="Goal"
              description="Staying mindful of what you're saving for"
              value={breakdown.goalAware}
              variant={0}
            />
            <LiquidBlobMeter
              mood={currentMood}
              label="Pause"
              description="Slowing down before deciding"
              value={breakdown.thoughtfulPause}
              variant={1}
            />
            <LiquidBlobMeter
              mood={currentMood}
              label="Reason"
              description="Giving yourself an honest reason"
              value={breakdown.clearReasoning}
              variant={2}
            />
            <LiquidBlobMeter
              mood={currentMood}
              label="Open"
              description="Staying honest in the conversation"
              value={breakdown.notDismissive}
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

      {/* Bottom action dock */}
      <div className="flex shrink-0 items-center gap-3.5 pt-2">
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
