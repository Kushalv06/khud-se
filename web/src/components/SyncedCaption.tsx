import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import type { PcmPlayer } from "../lib/pcmPlayer";
import type { CallChatEntry } from "./LiveCallOverlay";

interface WordTimeline {
  words: string[];
  /** Normalized [0..1) start offset for each word. */
  startFractions: number[];
  /** Heuristic spoken duration in seconds before exact audio length is known. */
  estimatedTotalSeconds: number;
}

// Strip Indic vowel signs/viramas and Latin combining marks so word weights
// stay balanced across English and all 12 Indian languages.
const COMBINING_MARKS_RE =
  /[\u0300-\u036f\u0900-\u0903\u093a-\u094f\u0951-\u0957\u0962-\u0963\u0981-\u0983\u09bc-\u09cd\u0a01-\u0a03\u0a3c-\u0a4d\u0a81-\u0a83\u0abc-\u0acd\u0b01-\u0b03\u0b3c-\u0b4d\u0b82-\u0b83\u0bbe-\u0bcd\u0c00-\u0c03\u0c3e-\u0c4d\u0c81-\u0c83\u0cbc-\u0ccd\u0d00-\u0d03\u0d3e-\u0d4d]/g;

const MINOR_PAUSE_RE = /[,;:\u2013\u2014]$/;
const MAJOR_PAUSE_RE = /[.?!\u0964\u2026]$/;

const EFFECTIVE_UNITS_PER_SECOND = 14.0;
const WORD_BASE_WEIGHT = 1.15;
const MINOR_PAUSE_SECONDS = 0.13;
const MAJOR_PAUSE_SECONDS = 0.24;
const AUDIO_VISUAL_LEAD_SECONDS = 0.08;
const CATCHUP_STEP_MIN_MS = 38;
const NO_AUDIO_FALLBACK_MS = 1800;

function buildWordTimeline(text: string): WordTimeline {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return { words: [], startFractions: [], estimatedTotalSeconds: 0 };
  }

  const durations: number[] = [];
  let totalSeconds = 0;

  for (const word of words) {
    const baseLen = Array.from(word.replace(COMBINING_MARKS_RE, "")).length;
    const speakSec = (WORD_BASE_WEIGHT + Math.max(1, baseLen) * 0.62) / EFFECTIVE_UNITS_PER_SECOND;
    let pauseSec = 0;
    if (MAJOR_PAUSE_RE.test(word)) {
      pauseSec = MAJOR_PAUSE_SECONDS;
    } else if (MINOR_PAUSE_RE.test(word)) {
      pauseSec = MINOR_PAUSE_SECONDS;
    }
    const wordTotal = speakSec + pauseSec;
    durations.push(wordTotal);
    totalSeconds += wordTotal;
  }

  const safeTotal = Math.max(0.45, totalSeconds);
  const startFractions: number[] = [];
  let cursor = 0;
  for (let i = 0; i < durations.length; i += 1) {
    startFractions.push(cursor / safeTotal);
    cursor += durations[i];
  }

  return {
    words,
    startFractions,
    estimatedTotalSeconds: safeTotal,
  };
}

function targetWordCountForProgress(
  startFractions: number[],
  progress: number
): number {
  if (startFractions.length === 0) return 0;
  let count = 0;
  for (let i = 0; i < startFractions.length; i += 1) {
    if (startFractions[i] <= progress) {
      count = i + 1;
    } else {
      break;
    }
  }
  return Math.max(1, count);
}

interface AiSyncedCaptionProps {
  entry: CallChatEntry;
  playerRef: React.MutableRefObject<PcmPlayer | null>;
  isAiPlaying: boolean;
  isAiGenerating: boolean;
}

export function AiSyncedCaption({
  entry,
  playerRef,
  isAiPlaying,
  isAiGenerating,
}: AiSyncedCaptionProps) {
  const timeline = useMemo(() => buildWordTimeline(entry.text), [entry.text]);
  const totalWords = timeline.words.length;

  const [revealedCount, setRevealedCount] = useState(0);
  const revealedRef = useRef(0);
  const turnKeyRef = useRef<string>(entry.id);
  const hasStartedAudioRef = useRef(false);
  const lastStepAtRef = useRef(0);
  const textDoneAtRef = useRef<number | null>(null);
  const fallbackStartRef = useRef<number | null>(null);
  const interruptedRef = useRef(Boolean(entry.interrupted));
  const audioDoneRef = useRef(Boolean(entry.audioDone));
  const isAiPlayingRef = useRef(isAiPlaying);
  const isAiGeneratingRef = useRef(isAiGenerating);
  const timelineRef = useRef(timeline);

  interruptedRef.current = Boolean(entry.interrupted);
  audioDoneRef.current = Boolean(entry.audioDone);
  isAiPlayingRef.current = isAiPlaying;
  isAiGeneratingRef.current = isAiGenerating;
  timelineRef.current = timeline;

  // Reset cursor whenever a new assistant turn starts, and stamp textDone timing.
  useEffect(() => {
    if (turnKeyRef.current !== entry.id) {
      turnKeyRef.current = entry.id;
      revealedRef.current = 0;
      hasStartedAudioRef.current = false;
      lastStepAtRef.current = 0;
      textDoneAtRef.current = entry.textDone ? performance.now() : null;
      fallbackStartRef.current = null;
      setRevealedCount(0);
    } else if (entry.textDone && textDoneAtRef.current === null) {
      textDoneAtRef.current = performance.now();
    }
  }, [entry.id, entry.textDone]);

  useEffect(() => {
    if (totalWords === 0) return;
    if (interruptedRef.current) return;
    if (revealedRef.current >= totalWords && audioDoneRef.current) return;

    let rafId = 0;
    let cancelled = false;

    const commitCount = (next: number) => {
      if (next > revealedRef.current) {
        revealedRef.current = next;
        setRevealedCount(next);
      }
    };

    const tick = (now: number) => {
      if (cancelled) return;

      const currentTimeline = timelineRef.current;
      const wordCount = currentTimeline.words.length;
      if (wordCount === 0) {
        rafId = window.requestAnimationFrame(tick);
        return;
      }

      if (interruptedRef.current) {
        return;
      }

      const snap = playerRef.current?.getTurnPlaybackSnapshot();
      const matchesTurn =
        snap !== undefined &&
        entry.turnId !== undefined &&
        snap.turnId === entry.turnId;

      if (matchesTurn && snap.started) {
        hasStartedAudioRef.current = true;
        fallbackStartRef.current = null;

        // Exact duration once TTS finishes sending chunks; conservative estimate while streaming.
        const effectiveTotalSec =
          audioDoneRef.current && snap.bufferedSeconds > 0.1
            ? snap.bufferedSeconds
            : Math.max(snap.bufferedSeconds, currentTimeline.estimatedTotalSeconds);

        const progress = Math.max(
          0,
          Math.min(
            1,
            (snap.elapsedSeconds + AUDIO_VISUAL_LEAD_SECONDS) /
              Math.max(0.25, effectiveTotalSec)
          )
        );
        const target = targetWordCountForProgress(
          currentTimeline.startFractions,
          progress
        );

        if (target > revealedRef.current) {
          const gap = target - revealedRef.current;
          // Smoothly accelerate catch-up proportionally so sentence 2 never freezes
          // and then suddenly dumps words at the end.
          const stepMs =
            gap >= 5
              ? CATCHUP_STEP_MIN_MS
              : gap >= 3
                ? 52
                : 0;
          if (stepMs === 0) {
            commitCount(target);
            lastStepAtRef.current = now;
          } else if (now - lastStepAtRef.current >= stepMs) {
            commitCount(revealedRef.current + 1);
            lastStepAtRef.current = now;
          }
        }
      } else if (hasStartedAudioRef.current) {
        // Audio started earlier for this turn and is no longer attached to activeTurnId.
        if (
          !interruptedRef.current &&
          audioDoneRef.current &&
          !isAiPlayingRef.current &&
          !isAiGeneratingRef.current
        ) {
          if (revealedRef.current < wordCount) {
            if (now - lastStepAtRef.current >= CATCHUP_STEP_MIN_MS) {
              commitCount(revealedRef.current + 1);
              lastStepAtRef.current = now;
            }
          } else {
            return;
          }
        } else {
          // Turn was stopped or replaced mid-utterance: freeze cleanly on the last spoken word.
          return;
        }
      } else if (
        textDoneAtRef.current !== null &&
        now - textDoneAtRef.current > NO_AUDIO_FALLBACK_MS &&
        !isAiPlayingRef.current
      ) {
        // Safety fallback: if TTS returned no audio at all, still reveal gently.
        if (fallbackStartRef.current === null) {
          fallbackStartRef.current = now;
        }
        const elapsedSec = (now - fallbackStartRef.current) / 1000;
        const progress = Math.min(
          1,
          elapsedSec / Math.max(0.6, currentTimeline.estimatedTotalSeconds)
        );
        const target = targetWordCountForProgress(
          currentTimeline.startFractions,
          progress
        );
        if (target > revealedRef.current) {
          commitCount(target);
        }
      }

      if (
        revealedRef.current >= wordCount &&
        audioDoneRef.current &&
        !isAiPlayingRef.current
      ) {
        return;
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
    };
  }, [entry.id, entry.turnId, entry.interrupted, entry.audioDone, entry.textDone, totalWords, playerRef, isAiPlaying, isAiGenerating]);

  if (totalWords === 0 || revealedCount === 0) {
    if (entry.interrupted) {
      return null;
    }
    return (
      <span
        className="inline-flex items-center gap-1.5 py-2"
        aria-label="Inner Voice is about to speak"
      >
        <span className="h-1.5 w-1.5 rounded-full bg-white/65 animate-speaking-dot" />
        <span
          className="h-1.5 w-1.5 rounded-full bg-white/65 animate-speaking-dot"
          style={{ animationDelay: "160ms" }}
        />
        <span
          className="h-1.5 w-1.5 rounded-full bg-white/65 animate-speaking-dot"
          style={{ animationDelay: "320ms" }}
        />
      </span>
    );
  }

  const visibleWords = timeline.words.slice(0, revealedCount);
  const showTrailingQuote =
    revealedCount >= totalWords && Boolean(entry.textDone) && !entry.interrupted;
  const showEllipsis = Boolean(entry.interrupted);

  return (
    <>
      <span className="text-white/60">“</span>
      {visibleWords.map((word, idx) => (
        <Fragment key={`${entry.id}-w-${idx}`}>
          <span className="animate-caption-word">{word}</span>
          {idx < visibleWords.length - 1 ? " " : ""}
        </Fragment>
      ))}
      {showEllipsis && <span className="animate-caption-word text-white/50">…</span>}
      {showTrailingQuote && (
        <span className="animate-caption-word text-white/60">”</span>
      )}
    </>
  );
}

interface StableWordToken {
  id: number;
  text: string;
}

interface UserLiveCaptionProps {
  text: string;
  isPartial: boolean;
}

export function UserLiveCaption({ text, isPartial }: UserLiveCaptionProps) {
  const nextIdRef = useRef(1);
  const prevTokensRef = useRef<StableWordToken[]>([]);

  const tokens = useMemo(() => {
    const incoming = text.trim().split(/\s+/).filter(Boolean);
    if (incoming.length === 0) {
      prevTokensRef.current = [];
      return [];
    }

    const prev = prevTokensRef.current;
    // Keep stable IDs for the matching leading prefix so already-spoken words
    // stay completely still while new or revised words softly glide in.
    let prefixLen = 0;
    const minLen = Math.min(prev.length, incoming.length);
    while (
      prefixLen < minLen &&
      prev[prefixLen].text.toLowerCase() === incoming[prefixLen].toLowerCase()
    ) {
      prefixLen += 1;
    }

    const reconciled: StableWordToken[] = [];
    for (let i = 0; i < incoming.length; i += 1) {
      if (i < prefixLen) {
        reconciled.push({ id: prev[i].id, text: incoming[i] });
      } else {
        reconciled.push({ id: nextIdRef.current++, text: incoming[i] });
      }
    }

    prevTokensRef.current = reconciled;
    return reconciled;
  }, [text]);

  if (tokens.length === 0) {
    return null;
  }

  return (
    <p
      className={`max-w-xl text-[15px] leading-relaxed transition-colors duration-300 sm:text-[17px] md:max-w-2xl md:text-[18px] lg:max-w-4xl ${
        isPartial ? "text-white/90" : "text-white/75"
      }`}
    >
      <span className="text-white/50">You: </span>
      <span className={`transition-all duration-300 ${isPartial ? "italic" : ""}`}>
        “
        {tokens.map((tok, idx) => (
          <Fragment key={tok.id}>
            <span className="animate-caption-word-soft">{tok.text}</span>
            {idx < tokens.length - 1 ? " " : ""}
          </Fragment>
        ))}
        ”
      </span>
    </p>
  );
}
