import { useEffect, useRef, useState } from "react";
import type { AiMood, PcmPlayer } from "../lib/pcmPlayer";
import { VoiceOrbCanvas } from "./VoiceOrbCanvas";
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

function formatExcuseLabel(raw: string): string {
  return raw.replace(/_/g, " ");
}

const MOOD_ACCENT: Record<
  AiMood,
  { dot: string; text: string; bar: string; border: string }
> = {
  CALM: {
    dot: "bg-[#34D399]",
    text: "text-[#A7F3D0]",
    bar: "bg-[#34D399]",
    border: "border-[#34D399]/35",
  },
  SKEPTICAL: {
    dot: "bg-[#60A5FA]",
    text: "text-[#BFDBFE]",
    bar: "bg-[#60A5FA]",
    border: "border-[#60A5FA]/35",
  },
  URGENT: {
    dot: "bg-[#FB7185]",
    text: "text-[#FECDD3]",
    bar: "bg-[#FB7185]",
    border: "border-[#FB7185]/35",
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
  const [aiLevel, setAiLevel] = useState(0);
  const [micLevel, setMicLevel] = useState(0);
  const [showTranscript, setShowTranscript] = useState(false);
  const micBufferRef = useRef<Uint8Array<ArrayBuffer> | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setShowTranscript(false);
      return;
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    let rafId = 0;
    const sample = () => {
      const playerLevel = playerRef.current?.getAudioLevel() ?? 0;
      let userLevel = 0;
      const analyser = micAnalyserRef.current;
      if (analyser) {
        if (
          !micBufferRef.current ||
          micBufferRef.current.length !== analyser.fftSize
        ) {
          micBufferRef.current = new Uint8Array(new ArrayBuffer(analyser.fftSize));
        }
        analyser.getByteTimeDomainData(micBufferRef.current);
        let sum = 0;
        const buf = micBufferRef.current;
        for (let i = 0; i < buf.length; i += 1) {
          const n = (buf[i] - 128) / 128;
          sum += n * n;
        }
        userLevel = Math.max(0, Math.min(1, Math.sqrt(sum / buf.length) * 3.4));
      }

      setAiLevel(playerLevel);
      setMicLevel(userLevel);
      rafId = window.requestAnimationFrame(sample);
    };

    rafId = window.requestAnimationFrame(sample);

    return () => {
      window.cancelAnimationFrame(rafId);
      document.body.style.overflow = previousOverflow;
    };
  }, [isOpen, playerRef, micAnalyserRef]);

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
      ? "Order Unlocked"
      : "Moved to Vault"
    : callStatus === "connecting"
      ? "Connecting..."
      : isAiSpeaking
        ? `Future You · ${currentMood}`
        : isUserSpeaking
          ? "You are speaking"
          : "Listening";

  const score = prismState?.convictionScore ?? 0;
  const targetThreshold = prismState?.threshold ?? threshold;
  const saveAmountLabel =
    price > 0
      ? `You're Right, Save ₹${Math.round(price).toLocaleString("en-IN")}`
      : "You're Right, Skip It";

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col items-center justify-between bg-[#0B0D10]/88 p-5 text-[#F6F5F1] backdrop-blur-2xl sm:p-8 animate-overlay-in"
      role="dialog"
      aria-modal="true"
      aria-label="Live call with Future You"
    >
      {/* Top frosted status pills */}
      <div className="flex w-full max-w-3xl flex-wrap items-center justify-center gap-2.5">
        <span className="rounded-full border border-white/12 bg-white/[0.06] px-4 py-1.5 text-xs font-medium text-white/90">
          {item}
          {price > 0 && (
            <>
              {" · "}
              <span className="font-mono tabular-nums">
                ₹{price.toLocaleString("en-IN")}
              </span>
            </>
          )}
        </span>
        <span
          className={`inline-flex items-center gap-2 rounded-full border ${accent.border} bg-white/[0.06] px-4 py-1.5 text-xs font-medium ${accent.text}`}
        >
          <span
            className={`h-2 w-2 rounded-full ${accent.dot} ${
              isAiSpeaking || isUserSpeaking ? "animate-pulse" : ""
            }`}
          />
          {statusText}
        </span>
        <span className="rounded-full border border-white/12 bg-white/[0.06] px-3.5 py-1.5 font-mono text-[11px] text-white/75">
          Auto · {activeLang}
        </span>
      </div>

      {/* Center stage: orb + editorial floating captions */}
      <div className="flex w-full max-w-2xl flex-1 flex-col items-center justify-center gap-5 py-4">
        <div className="relative flex items-center justify-center">
          <VoiceOrbCanvas
            mode="call"
            mood={currentMood}
            aiLevel={aiLevel}
            micLevel={micLevel}
            isAiSpeaking={isAiSpeaking}
            isUserSpeaking={isUserSpeaking}
            size={236}
          />
        </div>

        {/* Verdict transition pill */}
        {verdict ? (
          <div
            className={`flex max-w-md flex-col items-center gap-3 rounded-3xl border px-6 py-5 text-center animate-caption-rise ${
              verdict.outcome === "unlocked"
                ? "border-[#34D399]/35 bg-[#34D399]/12 text-[#ECFDF5]"
                : "border-white/20 bg-white/[0.08] text-white"
            }`}
          >
            <div className="flex items-center gap-2 text-sm font-semibold">
              {verdict.outcome === "unlocked" ? (
                <CheckCircleIcon className="h-5 w-5 text-[#34D399]" />
              ) : (
                <VaultIcon className="h-5 w-5 text-[#34D399]" />
              )}
              <span>
                {verdict.outcome === "unlocked"
                  ? "Order Unlocked: Buy Mindfully"
                  : verdict.reason === "decided_to_skip" ||
                      verdict.reason === "manual_vault"
                    ? `Nice call, saved ₹${verdict.savedAmount.toLocaleString("en-IN")}`
                    : `Moved to 24h Cool-Off Vault · +₹${verdict.savedAmount.toLocaleString("en-IN")}`}
              </span>
            </div>
            <p className="text-xs text-white/70">
              Awareness{" "}
              <span className="font-mono tabular-nums text-white">
                {verdict.convictionScore}% / {verdict.threshold}%
              </span>
            </p>
            <button
              type="button"
              onClick={onDismissVerdict}
              className="mt-1 rounded-full bg-white px-5 py-1.5 text-xs font-semibold text-[#141517] transition-opacity hover:opacity-90"
            >
              Done
            </button>
          </div>
        ) : (
          <div className="flex min-h-[104px] w-full flex-col items-center justify-center gap-2.5 text-center">
            <p className="max-w-xl font-serif text-[26px] leading-[1.22] tracking-[-0.01em] text-[#FCFBF9] sm:text-[32px]">
              {latestAi?.text
                ? `“${latestAi.text}”`
                : callStatus === "connecting"
                  ? "Connecting you with your future self…"
                  : "Listening. Tell Future You why you want this."}
            </p>

            {captionUserText && (
              <p className="max-w-lg text-sm text-white/60 animate-caption-rise">
                You:{" "}
                <span className={userPartial ? "italic text-white/80" : ""}>
                  “{captionUserText}”
                </span>
              </p>
            )}

            {messages.length > 1 && (
              <button
                type="button"
                onClick={() => setShowTranscript((prev) => !prev)}
                className="mt-1 text-[11px] font-medium text-white/45 underline underline-offset-4 transition-colors hover:text-white/80"
              >
                {showTranscript ? "Hide transcript" : "View full transcript"}
              </button>
            )}
          </div>
        )}

        {error && (
          <div className="max-w-md rounded-2xl border border-rose-400/35 bg-rose-500/15 px-4 py-2 text-center text-xs text-rose-100">
            {error}
          </div>
        )}

        {/* Compact Prism glass bar */}
        <div className="w-full max-w-xl space-y-3 rounded-2xl border border-white/10 bg-white/[0.05] px-5 py-4 backdrop-blur-md">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <span className="font-medium text-white/85">
                Awareness Meter (Sarvam Prism)
              </span>
              <span className="rounded-full bg-white/10 px-2 py-0.5 font-mono text-[10px] tabular-nums text-white/75">
                Turn {prismState?.turnNumber ?? 0}/{prismState?.maxTurns ?? 5}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {prismState && (
                <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] capitalize text-white/75">
                  {formatExcuseLabel(prismState.excuseType)}
                </span>
              )}
              <span className="font-mono text-xs font-semibold tabular-nums text-white">
                {score}% / {targetThreshold}%
              </span>
            </div>
          </div>

          <div className="relative h-2 w-full overflow-hidden rounded-full bg-white/12">
            <div
              className={`h-full origin-left rounded-full transition-transform duration-300 ${accent.bar}`}
              style={{
                transform: `scaleX(${Math.max(0, Math.min(1, score / 100))})`,
              }}
            />
            <div
              className="absolute top-0 h-full w-0.5 bg-white/90"
              style={{ left: `${targetThreshold}%` }}
              aria-label={`Target ${targetThreshold}%`}
            />
          </div>

          {prismState?.breakdown && (
            <div className="grid grid-cols-2 gap-3 pt-0.5 sm:grid-cols-4">
              {[
                { label: "Goal Aware", value: prismState.breakdown.goalAware },
                {
                  label: "Thoughtful",
                  value: prismState.breakdown.thoughtfulPause,
                },
                {
                  label: "Clear Reason",
                  value: prismState.breakdown.clearReasoning,
                },
                { label: "Engaged", value: prismState.breakdown.notDismissive },
              ].map((m) => (
                <div key={m.label} className="space-y-1">
                  <div className="flex items-center justify-between text-[10px] text-white/60">
                    <span>{m.label}</span>
                    <span className="font-mono tabular-nums text-white/85">
                      {m.value}%
                    </span>
                  </div>
                  <div className="h-1 w-full overflow-hidden rounded-full bg-white/12">
                    <div
                      className={`h-full origin-left rounded-full transition-transform duration-300 ${accent.bar}`}
                      style={{ transform: `scaleX(${m.value / 100})` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}

          {recalledMemories.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-2.5">
              {recalledMemories.map((match, idx) => (
                <span
                  key={`${match.item}-${idx}`}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#34D399]/30 bg-[#34D399]/10 px-3 py-1 text-[11px] text-[#A7F3D0]"
                >
                  <SparkMemoryIcon className="h-3 w-3 shrink-0" />
                  <span>
                    Memory recall · Matched “{match.item}” (
                    {Math.round(match.similarity * 100)}% similar)
                  </span>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Bottom action dock */}
      <div className="flex items-center gap-3">
        <button
          type="button"
          disabled={Boolean(verdict) || callStatus !== "live"}
          onClick={onManualVault}
          className="inline-flex items-center gap-2 rounded-full bg-[#FCFBF9] px-6 py-3 text-sm font-semibold text-[#141517] shadow-lg transition-transform hover:scale-[1.02] disabled:opacity-40"
        >
          <VaultIcon className="h-4 w-4 text-[#1B4D3E]" />
          <span className="tabular-nums">{saveAmountLabel}</span>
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

      {/* Optional transcript drawer */}
      {showTranscript && (
        <div
          className="fixed inset-x-4 bottom-24 z-50 mx-auto max-h-72 max-w-xl overflow-y-auto rounded-2xl border border-white/15 bg-[#111419]/95 p-5 shadow-2xl backdrop-blur-xl animate-caption-rise"
          role="region"
          aria-label="Full call transcript"
        >
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-white/70">
              Full Transcript
            </h3>
            <button
              type="button"
              onClick={() => setShowTranscript(false)}
              aria-label="Close transcript"
              className="rounded-full p-1 text-white/60 hover:bg-white/10 hover:text-white"
            >
              <CloseIcon className="h-4 w-4" />
            </button>
          </div>
          <div className="space-y-3 text-xs">
            {messages.map((entry) => (
              <div key={entry.id} className="space-y-0.5">
                <p className="font-semibold text-white/55">
                  {entry.role === "user" ? "You" : "Future You"}
                  {entry.interrupted ? " (interrupted)" : ""}
                </p>
                <p
                  className={
                    entry.role === "assistant"
                      ? "font-serif text-base text-white/90"
                      : "text-white/75"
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

