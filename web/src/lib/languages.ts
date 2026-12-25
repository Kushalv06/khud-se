export const VOICE_LANGUAGE_OPTIONS = [
  { code: "en-IN", label: "English (India)" },
  { code: "hi-IN", label: "Hindi" },
  { code: "kn-IN", label: "Kannada" },
  { code: "ta-IN", label: "Tamil" },
  { code: "te-IN", label: "Telugu" },
  { code: "bn-IN", label: "Bengali" },
  { code: "mr-IN", label: "Marathi" },
  { code: "gu-IN", label: "Gujarati" },
  { code: "ml-IN", label: "Malayalam" },
  { code: "pa-IN", label: "Punjabi" },
  { code: "od-IN", label: "Odia" },
  { code: "as-IN", label: "Assamese" },
] as const;

export const MINDFUL_UNLOCK_THRESHOLD = 65;

export const STRICTNESS_THRESHOLDS: Record<number, number> = {
  1: MINDFUL_UNLOCK_THRESHOLD,
  2: MINDFUL_UNLOCK_THRESHOLD,
  3: MINDFUL_UNLOCK_THRESHOLD,
  4: MINDFUL_UNLOCK_THRESHOLD,
  5: MINDFUL_UNLOCK_THRESHOLD,
};

export function getThresholdForLevel(_level: number): number {
  return MINDFUL_UNLOCK_THRESHOLD;
}

