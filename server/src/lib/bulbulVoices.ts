import type { SarvamAI } from "sarvamai";

export interface BulbulVoiceEntry {
  id: SarvamAI.TextToSpeechSpeaker;
  name: string;
  gender: "female" | "male";
  languageCode: SarvamAI.TextToSpeechLanguage;
  languageLabel: string;
  style: string;
  tagline: string;
}

export const BULBUL_VOICE_CATALOG: readonly BulbulVoiceEntry[] = [
  {
    id: "simran_en_customer",
    name: "Simran",
    gender: "female",
    languageCode: "en-IN",
    languageLabel: "English (India)",
    style: "Conversational",
    tagline: "Warm, crisp, and reassuring for everyday check-ins.",
  },
  {
    id: "simran_enhi_customer",
    name: "Simran",
    gender: "female",
    languageCode: "hi-IN",
    languageLabel: "Hinglish",
    style: "Code-mix",
    tagline: "Natural English-Hindi mix for casual friend-like chats.",
  },
  {
    id: "shubh_en_recovery",
    name: "Shubh",
    gender: "male",
    languageCode: "en-IN",
    languageLabel: "English (India)",
    style: "Direct",
    tagline: "Steady, grounded tone that gently challenges impulse buys.",
  },
  {
    id: "shubh_enhi_banking",
    name: "Shubh",
    gender: "male",
    languageCode: "hi-IN",
    languageLabel: "Hinglish",
    style: "Code-mix",
    tagline: "Calm, clear Hinglish voice ideal for budget reality checks.",
  },
  {
    id: "aparna_hi_customer",
    name: "Aparna",
    gender: "female",
    languageCode: "hi-IN",
    languageLabel: "Hindi",
    style: "Warm",
    tagline: "Polite, empathetic Hindi voice for mindful pauses.",
  },
  {
    id: "kavya_hi_conversational",
    name: "Kavya",
    gender: "female",
    languageCode: "hi-IN",
    languageLabel: "Hindi",
    style: "Conversational",
    tagline: "Relaxed everyday Hindi with natural conversational rhythm.",
  },
  {
    id: "ishita_enhi_customer",
    name: "Ishita",
    gender: "female",
    languageCode: "hi-IN",
    languageLabel: "Hinglish",
    style: "Conversational",
    tagline: "Friendly Hinglish persona with expressive clarity.",
  },
  {
    id: "sanchita_hi_banking",
    name: "Sanchita",
    gender: "female",
    languageCode: "hi-IN",
    languageLabel: "Hindi",
    style: "Crisp",
    tagline: "Sharp, confident Hindi delivery for firm nudges.",
  },
  {
    id: "chaitra_kn_conversation",
    name: "Chaitra",
    gender: "female",
    languageCode: "kn-IN",
    languageLabel: "Kannada",
    style: "Conversational",
    tagline: "Warm, natural spoken Kannada for local real talk.",
  },
  {
    id: "gokul_ta_narration",
    name: "Gokul",
    gender: "male",
    languageCode: "ta-IN",
    languageLabel: "Tamil",
    style: "Warm",
    tagline: "Calm, composed Tamil voice with smooth pacing.",
  },
  {
    id: "aravind_ta_ads",
    name: "Aravind",
    gender: "male",
    languageCode: "ta-IN",
    languageLabel: "Tamil",
    style: "Crisp",
    tagline: "Energetic, sharp Tamil delivery that cuts through FOMO.",
  },
  {
    id: "kavitha_te_conversation",
    name: "Kavitha",
    gender: "female",
    languageCode: "te-IN",
    languageLabel: "Telugu",
    style: "Conversational",
    tagline: "Natural, friendly Telugu tone for honest self-talk.",
  },
  {
    id: "roopa_bn_conversational",
    name: "Roopa",
    gender: "female",
    languageCode: "bn-IN",
    languageLabel: "Bengali",
    style: "Conversational",
    tagline: "Easygoing Bengali voice with warm conversational inflection.",
  },
  {
    id: "bhavik_gu_conversation",
    name: "Bhavik",
    gender: "male",
    languageCode: "gu-IN",
    languageLabel: "Gujarati",
    style: "Conversational",
    tagline: "Approachable, practical Gujarati voice for quick check-ins.",
  },
  {
    id: "ishita_mr_conversational",
    name: "Ishita",
    gender: "female",
    languageCode: "mr-IN",
    languageLabel: "Marathi",
    style: "Conversational",
    tagline: "Natural everyday Marathi with clear articulation.",
  },
  {
    id: "anand_pa_conversation",
    name: "Anand",
    gender: "male",
    languageCode: "pa-IN",
    languageLabel: "Punjabi",
    style: "Conversational",
    tagline: "Grounded, friendly Punjabi persona for honest pauses.",
  },
];

const BULBUL_SPEAKER_IDS = new Set<string>(BULBUL_VOICE_CATALOG.map((v) => v.id));

const BULBUL_SUPPORTED_LANGUAGES = new Set<SarvamAI.TextToSpeechLanguage>([
  "bn-IN",
  "en-IN",
  "gu-IN",
  "hi-IN",
  "kn-IN",
  "ml-IN",
  "mr-IN",
  "od-IN",
  "pa-IN",
  "ta-IN",
  "te-IN",
]);

export const DEFAULT_SPEAKER_BY_LANG: Record<
  SarvamAI.TextToSpeechLanguage,
  SarvamAI.TextToSpeechSpeaker
> = {
  "en-IN": "simran_en_customer",
  "hi-IN": "aparna_hi_customer",
  "bn-IN": "roopa_bn_conversational",
  "gu-IN": "bhavik_gu_conversation",
  "kn-IN": "chaitra_kn_conversation",
  "mr-IN": "ishita_mr_conversational",
  "pa-IN": "anand_pa_conversation",
  "ta-IN": "gokul_ta_narration",
  "te-IN": "kavitha_te_conversation",
  "ml-IN": "simran_en_customer",
  "od-IN": "simran_en_customer",
};

export function isValidBulbulSpeaker(id: string): id is SarvamAI.TextToSpeechSpeaker {
  return BULBUL_SPEAKER_IDS.has(id);
}

/** Normalizes `or-IN -> od-IN` and falls back `as-IN` / unknown codes to `en-IN`. */
export function normalizeBulbulLanguage(
  lang?: string | null
): SarvamAI.TextToSpeechLanguage {
  if (!lang) {
    return "en-IN";
  }
  const trimmed = lang.trim();
  const mapped = trimmed === "or-IN" ? "od-IN" : trimmed;
  if (BULBUL_SUPPORTED_LANGUAGES.has(mapped as SarvamAI.TextToSpeechLanguage)) {
    return mapped as SarvamAI.TextToSpeechLanguage;
  }
  return "en-IN";
}

