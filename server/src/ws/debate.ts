import type { IncomingMessage } from "http";
import { Types } from "mongoose";
import { WebSocket, WebSocketServer, type RawData } from "ws";
import { z } from "zod";
import { isSarvamConfigured } from "../lib/sarvam";
import { isRateLimitExemptUser } from "../middleware/rateLimit";
import {
  evaluateWithPrism,
  getThresholdForStrictness,
  type ExcuseType,
  type PrismEvaluation,
} from "../lib/prism";
import {
  MEMORY_SIMILARITY_THRESHOLD,
  cosineSimilarity,
  embedDocument,
  embedQuery,
} from "../lib/embeddings";
import { User } from "../models/User";
import { Goal } from "../models/Goal";
import { SpendLog } from "../models/SpendLog";
import {
  DebateSession,
  type DebateVerdict,
  type SessionTurn,
} from "../models/DebateSession";
import {
  MAX_AUDIO_CHUNK_BYTES,
  buildSttWsUrl,
  extractToken,
  normalizeTranscriptText,
  rawDataToBuffer,
  stripEmDashes,
  verifyToken,
} from "./shared";

const SARVAM_VOICE_CLONE_WS_URL =
  "wss://api.sarvam.ai/voices/clone/ws?send_completion_event=true";
const SARVAM_BULBUL_WS_URL =
  "wss://api.sarvam.ai/text-to-speech/ws?model=bulbul:v4-flash&send_completion_event=true";
const DEFAULT_DEBATE_CHAT_MODEL = "sarvam-105b-conversations";
const SARVAM_CHAT_V1_URL = "https://api.sarvam.ai/v1/chat/completions";
const SARVAM_CHAT_V2_URL = "https://api.sarvam.ai/v2/chat/completions";

function resolveSarvamChatConfig(model: string): {
  model: string;
  url: string;
  disableReasoning: boolean;
} {
  const isSarvamV1 = model.startsWith("sarvam-");
  return {
    model,
    url: isSarvamV1 ? SARVAM_CHAT_V1_URL : SARVAM_CHAT_V2_URL,
    disableReasoning: model !== "sarvam-105b-conversations",
  };
}

function getDebateChatConfig(): {
  model: string;
  url: string;
  disableReasoning: boolean;
} {
  const raw = process.env.DEBATE_CHAT_MODEL?.trim();
  const model = raw && raw.length > 0 ? raw : DEFAULT_DEBATE_CHAT_MODEL;
  return resolveSarvamChatConfig(model);
}

function getMemorySummaryChatConfig(): {
  model: string;
  url: string;
  disableReasoning: boolean;
} | null {
  const raw = process.env.MEMORY_SUMMARY_MODEL?.trim();
  if (!raw || raw.length === 0) {
    return null;
  }
  return resolveSarvamChatConfig(raw);
}

const chatCompletionResponseSchema = z
  .object({
    choices: z
      .array(
        z.object({
          message: z
            .object({
              content: z.string().nullable().optional(),
            })
            .optional(),
        })
      )
      .optional(),
  })
  .passthrough();

async function generateMemorySummaryWithModel(
  apiKey: string,
  fallbackSummary: string,
  transcriptLines: string[]
): Promise<string> {
  const cfg = getMemorySummaryChatConfig();
  if (!cfg || transcriptLines.length === 0) {
    return fallbackSummary;
  }

  try {
    const response = await fetch(cfg.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "api-subscription-key": apiKey,
      },
      body: JSON.stringify({
        model: cfg.model,
        messages: [
          {
            role: "system",
            content:
              "Write a concise factual summary (1-2 short plain-text sentences, under 350 chars) of this call using ONLY facts and words actually stated in the transcript. Quote or preserve the user's exact excuse phrasing when present. Never invent items, prices, excuses, motives, or generic labels like 'impulse purchase'. No markdown, no bullets.",
          },
          {
            role: "user",
            content: `Session context: ${fallbackSummary.split(" | User said:")[0]}\n\nTranscript:\n${transcriptLines.join("\n").slice(0, 2500)}`,
          },
        ],
        stream: false,
        max_tokens: 180,
        ...(cfg.disableReasoning ? { reasoning_effort: null } : {}),
      }),
      signal: AbortSignal.timeout(10_000),
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => "");
      console.error(
        `[Memory Summary] ${cfg.model} failed (${response.status}):`,
        errorText.slice(0, 200)
      );
      return fallbackSummary;
    }

    const rawJson: unknown = await response.json();
    const parsed = chatCompletionResponseSchema.safeParse(rawJson);
    const content = parsed.success
      ? parsed.data.choices?.[0]?.message?.content?.trim()
      : undefined;
    if (!content) {
      console.warn(`[Memory Summary] ${cfg.model} returned empty content; using fallback`);
      return fallbackSummary;
    }

    console.log(`[Memory Summary] generated via ${cfg.model}`);
    return stripEmDashes(content).replace(/\s+/g, " ").trim().slice(0, 450);
  } catch (err) {
    console.error(`[Memory Summary] ${cfg.model} error:`, err);
    return fallbackSummary;
  }
}
const TTS_SAMPLE_RATE = 24000;
const MAX_PENDING_AUDIO_CHUNKS = 50;
const MAX_HISTORY_MESSAGES = 20;
const VAULT_DURATION_MS = 24 * 60 * 60 * 1000;
const MIN_LANG_SWITCH_CONFIDENCE = 0.65;
const DECIDED_TO_SKIP_THRESHOLD = 0.7;
const MIN_TURNS_FOR_UNLOCK = 3;
const TURN_1_MAX_CONVICTION = 42;
const TURN_2_MAX_CONVICTION = 58;
const MAX_CONVICTION_CEILING = 85;
const TURN_1_MAX_DIMENSION = 55;
const TURN_2_MAX_DIMENSION = 75;
const PRISM_WAIT_MS = 280;
const DEBATE_CHAT_TEMPERATURE = 0.92;
const DEBATE_FREQUENCY_PENALTY = 0.45;
const DEBATE_PRESENCE_PENALTY = 0.35;
const OPENING_ANGLES = [
  "Start casually, like picking up a quick call from yourself, and ask what sparked this right now.",
  "Start with a light, grounded question about whether this was planned or a sudden urge.",
  "Start warm and curious: ask how today has felt and whether this actually fixes that.",
  "Start straight and honest: ask how they think they'll feel about this tomorrow morning.",
] as const;
const STT_KEEPALIVE_INTERVAL_MS = 25_000;
const FIRST_CLAUSE_MIN_CHARS = 35;
const MAX_GLOBAL_ACTIVE_CALLS = 15;
const GUEST_MAX_CALLS = 5;
const SIGNED_IN_MAX_CALLS_24H = 15;
const GUEST_MAX_CALL_DURATION_MS = 4 * 60 * 1000;
const SIGNED_IN_MAX_CALL_DURATION_MS = 5 * 60 * 1000;
const activeCallByUser = new Map<string, WebSocket>();
// 20ms of silent 16 kHz mono Int16 PCM (320 samples * 2 bytes = 640 bytes)
const STT_SILENCE_KEEPALIVE_BASE64 = Buffer.alloc(640).toString("base64");

type AiMood = "CALM" | "SKEPTICAL" | "URGENT";

const MOOD_TTS_PARAMS: Record<
  AiMood,
  { pace: number; loudness: number; temperature: number }
> = {
  CALM: { pace: 1.0, loudness: 0.85, temperature: 0.6 },
  SKEPTICAL: { pace: 1.07, loudness: 0.9, temperature: 0.72 },
  URGENT: { pace: 1.16, loudness: 0.95, temperature: 0.85 },
};

const LEADING_MOOD_TAG_REGEX =
  /^(?:\*|\s)*\[\s*(CALM|SKEPTICAL|URGENT)\s*\](?:\*|\s)*/i;
const ANY_MOOD_TAG_REGEX = /\[\s*(CALM|SKEPTICAL|URGENT)\s*\]\s*/gi;
const ANY_BRACKET_TAG_REGEX = /\[\s*[A-Za-z_ -]{2,20}\s*\]/g;
type ReplyStyle = "english" | "indic" | "mixed";

const INDIC_PUNCT_AND_DIGITS_REGEX =
  /[\u0964\u0965\u0966-\u096F\u09E6-\u09EF\u0A66-\u0AEF\u0B66-\u0B6F\u0BE6-\u0BEF\u0C66-\u0C6F\u0CE6-\u0CEF\u0D66-\u0D6F]/g;
const INDIC_WORD_REGEX = /[\u0900-\u0D7F]+/g;
const LATIN_WORD_REGEX = /[A-Za-z]{2,}/g;

function detectReplyLanguageAndStyle(
  text: string,
  sttLang: SupportedTtsLang | null,
  confidence: number | undefined,
  previousLang: SupportedTtsLang
): { lang: SupportedTtsLang; style: ReplyStyle; switched: boolean } {
  const withoutIndicPunct = text.replace(INDIC_PUNCT_AND_DIGITS_REGEX, " ");
  const indicWords = withoutIndicPunct.match(INDIC_WORD_REGEX)?.length ?? 0;
  const latinWords = withoutIndicPunct.match(LATIN_WORD_REGEX)?.length ?? 0;

  // Pure English (zero Indic letters, at least 1 English word, or STT clearly says en-IN)
  if (
    (indicWords === 0 && latinWords >= 1) ||
    (indicWords === 0 && sttLang === "en-IN" && (confidence === undefined || confidence >= 0.5))
  ) {
    return {
      lang: "en-IN",
      style: "english",
      switched: previousLang !== "en-IN",
    };
  }

  // Determine which Indic language to use when Indic script is present
  const trustedSttLang =
    sttLang &&
    sttLang !== "en-IN" &&
    (confidence === undefined || confidence >= MIN_LANG_SWITCH_CONFIDENCE)
      ? sttLang
      : null;
  const indicLang: SupportedTtsLang =
    trustedSttLang ??
    (previousLang !== "en-IN" ? previousLang : sttLang ?? "hi-IN");

  if (indicWords > 0 && latinWords >= 1) {
    return {
      lang: indicLang,
      style: "mixed",
      switched: indicLang !== previousLang,
    };
  }

  if (indicWords > 0) {
    return {
      lang: indicLang,
      style: "indic",
      switched: indicLang !== previousLang,
    };
  }

  // Fallback (e.g. digits-only utterance): stay on current language
  return {
    lang: previousLang,
    style: previousLang === "en-IN" ? "english" : "indic",
    switched: false,
  };
}

function buildTurnLanguageCue(
  lang: SupportedTtsLang,
  style: ReplyStyle
): string {
  const langLabel = LANGUAGE_LABELS[lang];
  if (style === "english" || lang === "en-IN") {
    return "[Reply ONLY in casual everyday English. Zero Hindi or regional script.]";
  }
  if (style === "mixed") {
    return `[Reply in a natural casual mix of ${langLabel} (native script) and everyday English words, matching how they just spoke.]`;
  }
  return `[Reply in everyday spoken ${langLabel} (native script); common English words like order, save, budget, or match are fine.]`;
}

type SupportedTtsLang =
  | "as-IN"
  | "bn-IN"
  | "en-IN"
  | "gu-IN"
  | "hi-IN"
  | "kn-IN"
  | "ml-IN"
  | "mr-IN"
  | "od-IN"
  | "pa-IN"
  | "ta-IN"
  | "te-IN";

type BulbulLang = Exclude<SupportedTtsLang, "as-IN">;

const SUPPORTED_CLONE_LANGS = new Set<SupportedTtsLang>([
  "as-IN",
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

const BULBUL_V4_SPEAKERS: Record<BulbulLang, string> = {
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

const LANGUAGE_LABELS: Record<SupportedTtsLang, string> = {
  "as-IN": "Assamese (Assamese script)",
  "bn-IN": "Bengali (Bengali script)",
  "en-IN": "English",
  "gu-IN": "Gujarati (Gujarati script)",
  "hi-IN": "Hindi (Devanagari script)",
  "kn-IN": "Kannada (Kannada script)",
  "ml-IN": "Malayalam (Malayalam script)",
  "mr-IN": "Marathi (Devanagari script)",
  "od-IN": "Odia (Odia script)",
  "pa-IN": "Punjabi (Gurmukhi script)",
  "ta-IN": "Tamil (Tamil script)",
  "te-IN": "Telugu (Telugu script)",
};

interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

interface RecalledMemory {
  item: string;
  price: number;
  verdict: string;
  summary: string;
  similarity: number;
  daysAgo: number;
}

interface StoredMemorySession {
  item: string;
  price: number;
  verdict: DebateVerdict;
  excuseCategory: string;
  memorySummary: string;
  createdAt: Date;
  embedding: number[];
}

const startCallSchema = z.object({
  type: z.literal("start_call"),
  item: z.string().trim().min(1).max(160),
  price: z.number().finite().min(0).max(10_000_000),
  languageCode: z.string().trim().min(2).max(10).optional(),
  voiceMode: z.enum(["clone", "bulbul"]),
});

const playbackStateSchema = z.object({
  type: z.literal("playback_state"),
  isPlaying: z.boolean(),
});

const flushSchema = z.object({
  type: z.literal("flush"),
});

const manualVaultSchema = z.object({
  type: z.literal("manual_vault"),
});

const sttEventSchema = z
  .object({
    event: z.string(),
    text: z.string().optional(),
    language: z.string().optional(),
    language_confidence: z.number().optional(),
    message: z.string().optional(),
    is_fatal: z.boolean().optional(),
    code: z.string().optional(),
  })
  .passthrough();

const ttsEventSchema = z
  .object({
    type: z.string(),
    data: z
      .object({
        audio: z.string().optional(),
        content_type: z.string().optional(),
        event_type: z.string().optional(),
        message: z.string().optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

const sseChunkSchema = z
  .object({
    choices: z
      .array(
        z.object({
          delta: z
            .object({
              content: z.string().nullable().optional(),
            })
            .optional(),
        })
      )
      .optional(),
  })
  .passthrough();

type BrowserOutboundMessage =
  | { type: "vad"; state: "start" | "end" }
  | { type: "ai_mood"; turnId: number; mood: AiMood }
  | { type: "user_partial"; text: string; languageCode?: string }
  | {
      type: "user_final";
      text: string;
      languageCode?: string;
      confidence?: number;
      timestamp: number;
    }
  | { type: "ai_text_delta"; turnId: number; text: string }
  | {
      type: "ai_text_done";
      turnId: number;
      languageCode: string;
      timestamp: number;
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
      excuseType: ExcuseType;
      breakdown: {
        goalAware: number;
        thoughtfulPause: number;
        clearReasoning: number;
        notDismissive: number;
      };
      leaningToSkip?: boolean;
    }
  | {
      type: "memory_recall";
      matches: RecalledMemory[];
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

type TtsOutboundMessage =
  | {
      type: "config";
      data:
        | {
            voice_id: string;
            target_language_code: SupportedTtsLang;
            output_audio_codec: "linear16";
            speech_sample_rate: number;
            enable_pretts: boolean;
            pace: number;
            min_buffer_size: number;
            max_chunk_length: number;
          }
        | {
            language_code: BulbulLang;
            speaker: string;
            output_audio_codec: "linear16";
            speech_sample_rate: number;
            enable_preprocessing: boolean;
            pace: number;
            loudness: number;
            temperature: number;
            min_buffer_size: number;
            max_chunk_length: number;
          };
    }
  | { type: "text"; data: { text: string } }
  | { type: "flush" };

function stripForSpeech(text: string): string {
  return stripEmDashes(text)
    .replace(ANY_MOOD_TAG_REGEX, "")
    .replace(ANY_BRACKET_TAG_REGEX, "")
    .replace(/\p{Extended_Pictographic}/gu, "")
    .replace(/[*_`#~>[\]]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeLanguageCode(raw?: string): SupportedTtsLang | null {
  if (!raw) {
    return null;
  }
  const trimmed = raw.trim();
  const mapped = trimmed === "or-IN" ? "od-IN" : trimmed;
  if (SUPPORTED_CLONE_LANGS.has(mapped as SupportedTtsLang)) {
    return mapped as SupportedTtsLang;
  }
  return null;
}

function resolveVoiceLanguage(
  lang: SupportedTtsLang,
  voiceMode: "clone" | "bulbul"
): SupportedTtsLang {
  if (voiceMode === "bulbul" && lang === "as-IN") {
    return "en-IN";
  }
  return lang;
}

function buildTtsConfig(
  voiceMode: "clone" | "bulbul",
  voiceId: string | null,
  lang: SupportedTtsLang,
  mood: AiMood
): TtsOutboundMessage {
  const params = MOOD_TTS_PARAMS[mood];
  if (voiceMode === "clone" && voiceId) {
    return {
      type: "config",
      data: {
        voice_id: voiceId,
        target_language_code: lang,
        output_audio_codec: "linear16",
        speech_sample_rate: TTS_SAMPLE_RATE,
        enable_pretts: true,
        pace: params.pace,
        min_buffer_size: 140,
        max_chunk_length: 300,
      },
    };
  }

  const bulbulLang: BulbulLang = lang === "as-IN" ? "en-IN" : lang;
  return {
    type: "config",
    data: {
      language_code: bulbulLang,
      speaker: BULBUL_V4_SPEAKERS[bulbulLang],
      output_audio_codec: "linear16",
      speech_sample_rate: TTS_SAMPLE_RATE,
      enable_preprocessing: true,
      pace: params.pace,
      loudness: params.loudness,
      temperature: params.temperature,
      min_buffer_size: 140,
      max_chunk_length: 300,
    },
  };
}

function describeStrictness(level: number): string {
  if (level <= 1) {
    return "Tone: warm and gentle, like caring deeply about yourself after a long day. Lean [CALM].";
  }
  if (level === 2) {
    return "Tone: supportive and chill, honest without pushing hard. Mostly [CALM].";
  }
  if (level === 3) {
    return "Tone: close-friend real talk. Casual, warm, slightly teasing when it fits. Use [CALM] or [SKEPTICAL].";
  }
  if (level === 4) {
    return "Tone: direct and blunt, no sugarcoating, like a sibling calling out an excuse. Lean [SKEPTICAL] or [URGENT].";
  }
  return "Tone: super blunt and intense, really pushing you to wake up before spending. Lean [URGENT] or [SKEPTICAL].";
}

interface PromptContext {
  userName: string;
  isGuest: boolean;
  item: string;
  price: number;
  lang: SupportedTtsLang;
  replyStyle: ReplyStyle;
  langJustSwitched: boolean;
  strictnessLevel: number;
  turnNumber: number;
  goalName: string | null;
  goalTarget: number;
  goalSaved: number;
  goalRemaining: number;
  latestPrism: PrismEvaluation | null;
  threshold: number;
  verdict: DebateVerdict;
  vaultReason: "decided_to_skip" | "manual_vault" | "max_turns" | null;
  recalledMemories: RecalledMemory[];
  recentSpendSummary: string;
}

function buildSystemPrompt(ctx: PromptContext): string {
  const langLabel = LANGUAGE_LABELS[ctx.lang];
  const hasRealName =
    !ctx.isGuest &&
    ctx.userName.trim().length > 0 &&
    ctx.userName.trim().toLowerCase() !== "guest explorer";
  const whoLine = hasRealName
    ? `You are ${ctx.userName.trim()}'s honest inner voice checking in on a quick call.`
    : "You are this person's own honest inner voice checking in on a quick call.";

  const parts = [
    `${whoLine} They're about to pay ₹${ctx.price} for "${ctx.item}".`,
    "Talk like a real, casual phone call with your closest friend: quick, natural, everyday spoken phrasing, reacting directly to what they just said.",
    "STRICT HONESTY: You do NOT know their schedule, dates, past events, or what they already own unless they tell you right now or it appears below. Never invent facts, timelines, or assumptions.",
    "If they give a real, sincere practical reason, believe them and support it warmly instead of fighting it.",
    describeStrictness(ctx.strictnessLevel),
    "Good vibe examples (match this brevity, don't copy): \"Wait, is this planned or a random urge?\" / \"Got it, sounds like a real need then. Go for it without guilt.\"",
  ];

  if (ctx.goalName) {
    const target = Math.max(0, Math.round(ctx.goalTarget));
    const saved = Math.max(0, Math.round(ctx.goalSaved));
    const needed = Math.max(0, Math.round(ctx.goalRemaining));
    const savedLabel = saved.toLocaleString("en-IN");
    const targetLabel = target.toLocaleString("en-IN");
    const neededLabel = needed.toLocaleString("en-IN");
    const impactText =
      needed > 0 && ctx.price > 0
        ? (() => {
            const pct = Math.min(100, Math.round((ctx.price / needed) * 100));
            return `, and this item is about ${pct >= 1 ? `${pct}%` : "under 1%"} of the amount yet to be saved`;
          })()
        : "";
    parts.push(
      `Goal: "${ctx.goalName}". Total target: ₹${targetLabel}. Saved so far: ₹${savedLabel}. Yet to be saved: ₹${neededLabel}${impactText}. Mention it casually only when it fits naturally.`
    );
  }

  if (ctx.verdict === "vaulted" && ctx.vaultReason === "decided_to_skip") {
    parts.push(
      "They just decided to skip it and save. React warmly in one quick sentence with [CALM]."
    );
  } else if (ctx.latestPrism) {
    const b = ctx.latestPrism.breakdown;
    if (ctx.latestPrism.decidedToSkipProbability >= DECIDED_TO_SKIP_THRESHOLD) {
      parts.push(
        "They sound ready to skip it. Back them up warmly in [CALM] and mention they can hit Save whenever they want."
      );
    } else if (
      ctx.latestPrism.excuseType === "genuine_need" &&
      ctx.latestPrism.genuineNeedProbability >= 0.6
    ) {
      parts.push(
        "This sounds like a genuine practical need, not an impulse. Switch to [CALM], trust them, and support the purchase briefly."
      );
    } else if (ctx.latestPrism.convictionScore >= ctx.threshold) {
      parts.push(
        "They thought it through honestly. Switch to [CALM], acknowledge it briefly, and leave the call up to them."
      );
    } else if (b.goalAware < 50) {
      parts.push("Pull their goal into the chat casually, in one short line.");
    } else if (b.thoughtfulPause < 50) {
      parts.push("Check quickly if it's mood or tiredness talking, or a real want.");
    } else if (b.clearReasoning < 50) {
      parts.push("Ask one sharp, curious follow-up about their real reason.");
    }
  }

  if (ctx.recentSpendSummary.length > 0) {
    parts.push(
      `7-day spend logged: ${ctx.recentSpendSummary} (bring up only if it fits naturally).`
    );
  }

  if (ctx.recalledMemories.length > 0) {
    const memoryLines = ctx.recalledMemories
      .map((m) => {
        const verdictLabel =
          m.verdict === "unlocked"
            ? "unlocked, may have bought it"
            : m.verdict === "vaulted"
              ? "vaulted, skipped and saved"
              : m.verdict;
        return `"${m.item}" (₹${m.price}, ${verdictLabel}, ${
          m.daysAgo === 0 ? "today" : `${m.daysAgo}d ago`
        }${m.summary ? `: ${m.summary}` : ""})`;
      })
      .join(" | ");
    parts.push(
      `Past calls (completely optional, bring up only if it truly fits the moment, never force it, never repeat one already mentioned in this call, and never invent details. When relevant, you're free to call out their exact past excuse from the summary or casually check if they bought that last unlocked item): ${memoryLines}`
    );
  }

  parts.push(
    ctx.recalledMemories.length > 0
      ? "Keep it tight: 1 or 2 short spoken sentences (under 32 words), plain speech only, no lists, markdown, emojis, em dashes, or en dashes."
      : "Keep it tight: ONE short spoken sentence (under 20 words), plain speech only, no lists, markdown, emojis, em dashes, or en dashes.",
    "Change your wording every turn and ask at most one quick question. Never use em dashes or en dashes; use commas or periods instead.",
    "Put exactly ONE tag at the very start: [CALM], [SKEPTICAL], or [URGENT]. Never put tags anywhere else.",
    ctx.lang === "en-IN" || ctx.replyStyle === "english"
      ? `Reply strictly in casual everyday Indian English (${ctx.lang}). Zero Hindi, Kannada, or regional script.${
          ctx.langJustSwitched
            ? " The user just switched back to English, so switch immediately right now."
            : ""
        }`
      : ctx.replyStyle === "mixed"
        ? `Reply in a natural everyday mix of ${langLabel} (${ctx.lang}, native script) and casual English words, like friends texting or talking over chai.${
            ctx.langJustSwitched
              ? ` The user just switched to ${langLabel} + English mix, so match them right now.`
              : ""
          }`
        : `Reply in everyday spoken ${langLabel} (${ctx.lang}), native script, like talking casually to a friend over chai; occasional common English words are fine, never formal textbook or literary wording.${
            ctx.langJustSwitched
              ? ` The user just switched to ${langLabel}, so switch immediately now.`
              : ""
          }`
  );

  return parts.join(" ");
}

function extractSpeakableChunks(
  buffer: string,
  allowFirstClauseSplit: boolean
): {
  chunks: string[];
  remainder: string;
  usedClauseSplit: boolean;
} {
  const chunks: string[] = [];
  let start = 0;
  let usedClauseSplit = false;

  for (let i = 0; i < buffer.length; i += 1) {
    const ch = buffer[i];
    const isSentenceEnd = ch === "." || ch === "?" || ch === "!" || ch === "।";

    if (isSentenceEnd) {
      // Avoid splitting decimal numbers like 480.50
      if (
        ch === "." &&
        i > 0 &&
        i + 1 < buffer.length &&
        /\d/.test(buffer[i - 1]) &&
        /\d/.test(buffer[i + 1])
      ) {
        continue;
      }

      const slice = buffer.slice(start, i + 1).trim();
      if (slice.length > 0) {
        chunks.push(slice);
      }
      start = i + 1;
      continue;
    }

    // For lower first-word latency, allow one clause break after >= 35 chars.
    if (
      allowFirstClauseSplit &&
      chunks.length === 0 &&
      (ch === "," || ch === ";" || ch === ":")
    ) {
      const candidate = buffer.slice(start, i + 1).trim();
      if (candidate.length >= FIRST_CLAUSE_MIN_CHARS) {
        chunks.push(candidate);
        start = i + 1;
        usedClauseSplit = true;
      }
    }
  }

  return {
    chunks,
    remainder: buffer.slice(start),
    usedClauseSplit,
  };
}

function sendJsonToBrowser(ws: WebSocket, payload: BrowserOutboundMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

export function createDebateWebSocketServer(): WebSocketServer {
  const chatCfg = getDebateChatConfig();
  const summaryCfg = getMemorySummaryChatConfig();
  console.log(`[Debate LLM] ${chatCfg.model} -> ${chatCfg.url}`);
  console.log(
    summaryCfg
      ? `[Memory Summary] ${summaryCfg.model} -> ${summaryCfg.url}`
      : "[Memory Summary] template (set MEMORY_SUMMARY_MODEL to use an LLM)"
  );
  const wss = new WebSocketServer({ noServer: true });

  wss.on("connection", (clientWs: WebSocket, req: IncomingMessage) => {
    void handleConnection(clientWs, req);
  });

  return wss;
}

async function handleConnection(
  clientWs: WebSocket,
  req: IncomingMessage
): Promise<void> {
  const token = extractToken(req);
  const userId = token ? verifyToken(token) : null;
  if (!userId) {
    clientWs.close(4001, "Unauthorized");
    return;
  }

  // Attach listeners synchronously before any await so start_call sent on
  // browser ws.onopen is never dropped during the MongoDB lookup.
  const preReadyMessages: Array<{ raw: RawData; isBinary: boolean }> = [];
  let closedBeforeReady = false;
  let onMessageHandler: (raw: RawData, isBinary: boolean) => void = (
    raw,
    isBinary
  ) => {
    if (preReadyMessages.length < 60) {
      preReadyMessages.push({ raw, isBinary });
    }
  };
  let onCloseHandler: () => void = () => {
    closedBeforeReady = true;
    preReadyMessages.length = 0;
  };

  clientWs.on("message", (raw: RawData, isBinary: boolean) => {
    onMessageHandler(raw, isBinary);
  });
  clientWs.on("close", () => {
    onCloseHandler();
  });
  clientWs.on("error", () => {
    onCloseHandler();
  });

  let user: {
    name: string;
    voiceId: string | null;
    defaultLang: string;
    strictnessLevel?: number;
    isGuest?: boolean;
  } | null;
  try {
    user = await User.findById(userId)
      .select("name voiceId defaultLang strictnessLevel isGuest")
      .lean();
  } catch {
    clientWs.close(1011, "Database error");
    return;
  }

  if (!user) {
    clientWs.close(4001, "User not found");
    return;
  }

  if (!isSarvamConfigured()) {
    sendJsonToBrowser(clientWs, {
      type: "error",
      message: "SARVAM_API_KEY is not configured",
    });
    clientWs.close(1011, "Server missing API key");
    return;
  }

  // If the client closed while we queried MongoDB, stop early.
  if (closedBeforeReady || clientWs.readyState !== WebSocket.OPEN) {
    return;
  }

  const sarvamApiKey = process.env.SARVAM_API_KEY as string;
  const ownerUserId = userId;
  const currentUser = user;
  const isGuestUser = Boolean(currentUser.isGuest);
  const isExemptUser = isRateLimitExemptUser(ownerUserId);

  if (
    !isExemptUser &&
    activeCallByUser.size >= MAX_GLOBAL_ACTIVE_CALLS &&
    !activeCallByUser.has(ownerUserId)
  ) {
    sendJsonToBrowser(clientWs, {
      type: "error",
      message: "Server is busy with live calls right now. Try again in a moment.",
    });
    clientWs.close(4029, "Server busy");
    return;
  }

  const existingCallWs = activeCallByUser.get(ownerUserId);
  if (existingCallWs && existingCallWs !== clientWs) {
    if (
      existingCallWs.readyState === WebSocket.OPEN ||
      existingCallWs.readyState === WebSocket.CONNECTING
    ) {
      existingCallWs.close(1000, "Replaced by new call");
    }
  }
  activeCallByUser.set(ownerUserId, clientWs);

  let callStarted = false;
  let sessionInitDone = false;
  let tornDown = false;
  let item = "";
  let price = 0;
  let voiceMode: "clone" | "bulbul" = "bulbul";
  let currentLang: SupportedTtsLang =
    normalizeLanguageCode(currentUser.defaultLang) ?? "en-IN";
  let currentReplyStyle: ReplyStyle =
    currentLang === "en-IN" ? "english" : "indic";
  let langJustSwitched = false;
  let currentMood: AiMood = "CALM";
  let configuredTtsKey: string | null = null;

  let sttWs: WebSocket | null = null;
  let sttCloseTimer: ReturnType<typeof setTimeout> | null = null;
  let keepAliveTimer: ReturnType<typeof setInterval> | null = null;
  let maxDurationTimer: ReturnType<typeof setTimeout> | null = null;
  let lastAudioSentAt = Date.now();
  const pendingAudio: Buffer[] = [];

  let ttsWs: WebSocket | null = null;
  let pendingTtsQueue: TtsOutboundMessage[] = [];
  let ttsReceivedTextForTurn = false;

  let turnCounter = 0;
  let userTurnCount = 0;
  let activeTurnId: number | null = null;
  let activeAbortController: AbortController | null = null;
  let llmStreamingForTurn = false;
  let waitingForTtsFinal = false;
  let clientAudioPlaying = false;
  let currentTurnText = "";

  let sessionId: Types.ObjectId | null = null;
  let activeGoalId: Types.ObjectId | null = null;
  let activeGoalName: string | null = null;
  let activeGoalTarget = 0;
  let activeGoalSaved = 0;
  let activeGoalRemaining = 0;
  let latestPrism: PrismEvaluation | null = null;
  let lastPrismTurnNumber = 0;
  let highWaterScore = 0;
  let highWaterBreakdown = {
    goalAware: 0,
    thoughtfulPause: 0,
    clearReasoning: 0,
    notDismissive: 0,
  };
  let pastMemories: StoredMemorySession[] = [];
  let recalledMemories: RecalledMemory[] = [];
  let lastMemoryTurnNumber = 0;
  let recentSpendTotal = 0;
  let recentSpendSummary = "";
  let verdict: DebateVerdict = "in_progress";
  let vaultReason: "decided_to_skip" | "manual_vault" | "max_turns" | null = null;
  const strictnessLevel =
    typeof currentUser.strictnessLevel === "number"
      ? currentUser.strictnessLevel
      : 3;
  const unlockThreshold = getThresholdForStrictness(strictnessLevel);
  const sessionTurns: SessionTurn[] = [];
  const conversationHistory: ChatMessage[] = [];

  async function persistSessionUpdate(extra?: {
    verdict?: DebateVerdict;
    convictionScore?: number;
    excuseCategory?: string;
    vaultUntil?: Date | null;
  }): Promise<void> {
    if (!sessionId) {
      return;
    }
    try {
      await DebateSession.findByIdAndUpdate(sessionId, {
        $set: {
          turns: sessionTurns,
          languageCode: currentLang,
          ...(extra?.verdict ? { verdict: extra.verdict } : {}),
          ...(typeof extra?.convictionScore === "number"
            ? { convictionScore: extra.convictionScore }
            : {}),
          ...(extra?.excuseCategory ? { excuseCategory: extra.excuseCategory } : {}),
          ...(extra?.vaultUntil !== undefined ? { vaultUntil: extra.vaultUntil } : {}),
        },
      });
    } catch (err) {
      console.error("Failed to persist debate session:", err);
    }
  }

  function maybeFinalizeActiveTurn(): void {
    if (!llmStreamingForTurn && !waitingForTtsFinal && !clientAudioPlaying) {
      activeTurnId = null;
    }
  }

  function recordSessionTurn(
    role: "user" | "assistant",
    text: string,
    languageCode?: string
  ): void {
    const cleaned = normalizeTranscriptText(text);
    if (cleaned.length === 0) {
      return;
    }
    sessionTurns.push({
      role,
      text: cleaned,
      ...(languageCode ? { languageCode } : {}),
      timestamp: new Date(),
    });
  }

  function saveSessionMemoryEmbedding(
    finalVerdict: "unlocked" | "vaulted",
    excuseCategory: string
  ): void {
    const targetSessionId = sessionId;
    if (!targetSessionId) {
      return;
    }

    const joinedUserTurns = sessionTurns
      .filter((t) => t.role === "user")
      .map((t) => t.text)
      .join(" / ");
    if (joinedUserTurns.trim().length === 0) {
      return;
    }

    const headerParts: string[] = [];
    if (item.trim().length > 0) {
      headerParts.push(
        price > 0 ? `Item: ${item.trim()} (₹${price})` : `Item: ${item.trim()}`
      );
    }
    headerParts.push(`Verdict: ${finalVerdict}`);
    const fallbackSummary = `${headerParts.join(" | ")} | User said: ${joinedUserTurns.slice(0, 400)}`;
    const transcriptLines = sessionTurns.map(
      (t) => `${t.role === "user" ? "User" : "FutureSelf"}: ${t.text}`
    );

    // Fire-and-forget so verdict delivery is never blocked by summary/embedding latency.
    void (async () => {
      const memorySummary = await generateMemorySummaryWithModel(
        sarvamApiKey,
        fallbackSummary,
        transcriptLines
      );
      const embedding = await embedDocument(memorySummary);
      try {
        await DebateSession.findByIdAndUpdate(targetSessionId, {
          $set: {
            memorySummary,
            ...(embedding ? { embedding } : {}),
          },
        });
      } catch (err) {
        console.error("Failed to save session memory embedding:", err);
      }
    })();
  }

  async function runMemoryRecallForTurn(
    turnNumber: number,
    excuseText: string
  ): Promise<void> {
    if (pastMemories.length === 0 || tornDown) {
      return;
    }

    const queryVec = await embedQuery(`${item} (₹${price}): ${excuseText}`);
    if (!queryVec || tornDown || turnNumber < lastMemoryTurnNumber) {
      return;
    }

    const nowMs = Date.now();
    const scored: Array<{ memory: StoredMemorySession; similarity: number }> = [];
    let topScore = 0;

    for (const memory of pastMemories) {
      const similarity = cosineSimilarity(queryVec, memory.embedding);
      if (similarity > topScore) {
        topScore = similarity;
      }
      if (similarity >= MEMORY_SIMILARITY_THRESHOLD) {
        scored.push({ memory, similarity });
      }
    }

    scored.sort((a, b) => b.similarity - a.similarity);
    const matches: RecalledMemory[] = scored.slice(0, 2).map(({ memory, similarity }) => {
      const createdMs =
        memory.createdAt instanceof Date
          ? memory.createdAt.getTime()
          : new Date(memory.createdAt).getTime();
      const daysAgo = Math.max(
        0,
        Math.floor((nowMs - createdMs) / (1000 * 60 * 60 * 24))
      );
      return {
        item: memory.item,
        price: memory.price,
        verdict: memory.verdict,
        summary:
          memory.memorySummary ||
          `Pattern: ${memory.excuseCategory.replace(/_/g, " ")}`,
        similarity: Number(similarity.toFixed(3)),
        daysAgo,
      };
    });

    console.log("[Memory]", {
      topScore: Number(topScore.toFixed(3)),
      matchCount: matches.length,
    });

    lastMemoryTurnNumber = turnNumber;
    if (matches.length > 0) {
      recalledMemories = matches;
      sendJsonToBrowser(clientWs, {
        type: "memory_recall",
        matches,
      });
    }
  }

  async function vaultSessionAndCreditGoal(
    reason: "decided_to_skip" | "manual_vault" | "max_turns",
    convictionScore: number,
    excuseCategory: string
  ): Promise<void> {
    if (verdict !== "in_progress" || tornDown) {
      return;
    }
    // Flip verdict synchronously before any await so concurrent clicks/turns
    // can never credit savedAmount twice.
    verdict = "vaulted";
    vaultReason = reason;
    const vaultUntil = new Date(Date.now() + VAULT_DURATION_MS);

    sendJsonToBrowser(clientWs, {
      type: "verdict",
      outcome: "vaulted",
      convictionScore,
      threshold: unlockThreshold,
      savedAmount: price,
      vaultUntil: vaultUntil.toISOString(),
      reason,
    });

    saveSessionMemoryEmbedding("vaulted", excuseCategory);

    if (activeGoalId && price > 0) {
      try {
        await Goal.findByIdAndUpdate(activeGoalId, {
          $inc: { savedAmount: price },
        });
        activeGoalSaved += price;
        activeGoalRemaining = Math.max(0, activeGoalTarget - activeGoalSaved);
      } catch (err) {
        console.error("Failed to credit goal savedAmount:", err);
      }
    }

    await persistSessionUpdate({
      verdict: "vaulted",
      convictionScore,
      excuseCategory,
      vaultUntil,
    });
  }

  async function runPrismForTurn(turnNumber: number, excuseText: string): Promise<void> {
    if (verdict !== "in_progress" || tornDown) {
      return;
    }

    const summary = sessionTurns
      .map((t) => `${t.role === "user" ? "User" : "FutureSelf"}: ${t.text}`)
      .join(" | ");

    const evaluation = await evaluateWithPrism({
      item,
      price,
      goalName: activeGoalName ?? "general savings",
      goalRemaining: activeGoalRemaining,
      strictnessLevel,
      turnNumber,
      latestExcuse: excuseText,
      conversationSummary: summary,
      recent7dSpendInr: recentSpendTotal,
    });

    if (!evaluation || tornDown || turnNumber < lastPrismTurnNumber) {
      return;
    }

    const leaningToSkip =
      evaluation.decidedToSkipProbability >= DECIDED_TO_SKIP_THRESHOLD;
    // Pace conviction smoothly: never decrease, never jump above 85, and never
    // reach unlock threshold within the first 2 turns.
    const turnScoreCap =
      turnNumber <= 1
        ? TURN_1_MAX_CONVICTION
        : turnNumber === 2
          ? TURN_2_MAX_CONVICTION
          : MAX_CONVICTION_CEILING;
    const boundedScore = Math.min(turnScoreCap, evaluation.convictionScore);
    const monotonicScore = Math.max(highWaterScore, boundedScore);
    highWaterScore = monotonicScore;

    const dimCap =
      turnNumber <= 1
        ? TURN_1_MAX_DIMENSION
        : turnNumber === 2
          ? TURN_2_MAX_DIMENSION
          : 100;
    highWaterBreakdown = {
      goalAware: Math.max(
        highWaterBreakdown.goalAware,
        Math.min(dimCap, evaluation.breakdown.goalAware)
      ),
      thoughtfulPause: Math.max(
        highWaterBreakdown.thoughtfulPause,
        Math.min(dimCap, evaluation.breakdown.thoughtfulPause)
      ),
      clearReasoning: Math.max(
        highWaterBreakdown.clearReasoning,
        Math.min(dimCap, evaluation.breakdown.clearReasoning)
      ),
      notDismissive: Math.max(
        highWaterBreakdown.notDismissive,
        Math.min(dimCap, evaluation.breakdown.notDismissive)
      ),
    };

    const pacedEvaluation: PrismEvaluation = {
      ...evaluation,
      convictionScore: monotonicScore,
      breakdown: { ...highWaterBreakdown },
    };

    lastPrismTurnNumber = turnNumber;
    latestPrism = pacedEvaluation;
    sendJsonToBrowser(clientWs, {
      type: "prism_update",
      turnNumber,
      maxTurns: 0,
      convictionScore: pacedEvaluation.convictionScore,
      threshold: unlockThreshold,
      isImpulseProbability: pacedEvaluation.isImpulseProbability,
      excuseType: pacedEvaluation.excuseType,
      breakdown: pacedEvaluation.breakdown,
      leaningToSkip,
    });

    if (verdict !== "in_progress") {
      return;
    }

    // Option 1: decidedToSkip never auto-vaults or hangs up the call (avoids
    // false positives from hedging replies). It ONLY blocks mindful_unlock so
    // agreeing to save can never accidentally unlock the purchase.
    // Unlock also requires strictly more than 2 turns.
    if (
      turnNumber >= MIN_TURNS_FOR_UNLOCK &&
      !leaningToSkip &&
      pacedEvaluation.convictionScore >= unlockThreshold
    ) {
      verdict = "unlocked";
      sendJsonToBrowser(clientWs, {
        type: "verdict",
        outcome: "unlocked",
        convictionScore: pacedEvaluation.convictionScore,
        threshold: unlockThreshold,
        savedAmount: 0,
        reason: "mindful_unlock",
      });
      saveSessionMemoryEmbedding("unlocked", pacedEvaluation.excuseType);
      await persistSessionUpdate({
        verdict: "unlocked",
        convictionScore: pacedEvaluation.convictionScore,
        excuseCategory: pacedEvaluation.excuseType,
        vaultUntil: null,
      });
      return;
    }

    await persistSessionUpdate({
      convictionScore: pacedEvaluation.convictionScore,
      excuseCategory: pacedEvaluation.excuseType,
    });
  }

  function isAssistantActive(): boolean {
    return llmStreamingForTurn || waitingForTtsFinal || clientAudioPlaying;
  }

  function pushHistory(message: ChatMessage): void {
    conversationHistory.push(message);
    if (conversationHistory.length > MAX_HISTORY_MESSAGES) {
      conversationHistory.splice(0, conversationHistory.length - MAX_HISTORY_MESSAGES);
    }
  }

  function sendTtsPayload(payload: TtsOutboundMessage): void {
    if (tornDown) {
      return;
    }
    if (ttsWs && ttsWs.readyState === WebSocket.OPEN) {
      ttsWs.send(JSON.stringify(payload));
    } else {
      pendingTtsQueue.push(payload);
      if (!ttsWs) {
        openTtsSocket();
      }
    }
  }

  function ensureTtsConfig(lang: SupportedTtsLang, mood: AiMood): void {
    const resolved = resolveVoiceLanguage(lang, voiceMode);
    currentMood = mood;
    const key = `${resolved}:${mood}`;
    if (!ttsWs || ttsWs.readyState === WebSocket.CONNECTING) {
      // socket.on("open") will send initial config using latest currentLang + currentMood.
      return;
    }
    if (configuredTtsKey === key) {
      return;
    }
    configuredTtsKey = key;
    sendTtsPayload(buildTtsConfig(voiceMode, currentUser.voiceId, resolved, mood));
  }

  function closeSocketQuietly(socket: WebSocket | null, code = 1000, reason = "Done"): void {
    if (!socket) {
      return;
    }
    if (socket.readyState === WebSocket.OPEN) {
      socket.close(code, reason);
    } else if (socket.readyState === WebSocket.CONNECTING) {
      socket.terminate();
    }
  }

  function openTtsSocket(): void {
    if (tornDown) {
      return;
    }

    const url =
      voiceMode === "clone" && currentUser.voiceId
        ? SARVAM_VOICE_CLONE_WS_URL
        : SARVAM_BULBUL_WS_URL;

    const socket = new WebSocket(url, {
      headers: {
        "api-subscription-key": sarvamApiKey,
      },
    });
    ttsWs = socket;
    configuredTtsKey = null;

    socket.on("open", () => {
      if (tornDown || socket !== ttsWs) {
        closeSocketQuietly(socket, 1000, "Replaced");
        return;
      }

      const initialLang = resolveVoiceLanguage(currentLang, voiceMode);
      configuredTtsKey = `${initialLang}:${currentMood}`;
      socket.send(
        JSON.stringify(
          buildTtsConfig(voiceMode, currentUser.voiceId, initialLang, currentMood)
        )
      );

      while (pendingTtsQueue.length > 0) {
        const next = pendingTtsQueue.shift();
        if (next) {
          socket.send(JSON.stringify(next));
        }
      }
    });

    socket.on("message", (raw: RawData) => {
      if (tornDown || socket !== ttsWs) {
        return;
      }

      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(rawDataToBuffer(raw).toString("utf8"));
      } catch {
        return;
      }

      const parsed = ttsEventSchema.safeParse(parsedJson);
      if (!parsed.success) {
        return;
      }

      const msg = parsed.data;
      if (msg.type === "audio" && msg.data?.audio) {
        if (activeTurnId === null) {
          return;
        }
        sendJsonToBrowser(clientWs, {
          type: "ai_audio",
          turnId: activeTurnId,
          audioBase64: msg.data.audio,
          sampleRate: TTS_SAMPLE_RATE,
        });
      } else if (msg.type === "event" && msg.data?.event_type === "final") {
        if (!llmStreamingForTurn) {
          if (activeTurnId !== null) {
            sendJsonToBrowser(clientWs, {
              type: "ai_audio_done",
              turnId: activeTurnId,
            });
          }
          waitingForTtsFinal = false;
          ttsReceivedTextForTurn = false;
          maybeFinalizeActiveTurn();
        }
      } else if (msg.type === "error") {
        sendJsonToBrowser(clientWs, {
          type: "error",
          message: msg.data?.message ?? "Sarvam TTS streaming error",
        });
      }
    });

    socket.on("error", (err: Error) => {
      if (tornDown || socket !== ttsWs) {
        return;
      }
      sendJsonToBrowser(clientWs, {
        type: "error",
        message: err.message || "Upstream TTS WebSocket error",
      });
    });

    socket.on("close", () => {
      if (socket === ttsWs) {
        ttsWs = null;
        configuredTtsKey = null;
        if (!llmStreamingForTurn) {
          waitingForTtsFinal = false;
          ttsReceivedTextForTurn = false;
        }
      }
    });
  }

  function recycleTtsSocket(): void {
    const previous = ttsWs;
    ttsWs = null;
    configuredTtsKey = null;
    pendingTtsQueue = [];
    ttsReceivedTextForTurn = false;
    closeSocketQuietly(previous, 1000, "Interrupted");
    if (!tornDown) {
      openTtsSocket();
    }
  }

  function handleBargeIn(): void {
    if (!isAssistantActive() && activeTurnId === null) {
      return;
    }

    const spokenPrefix = normalizeTranscriptText(currentTurnText);
    if (spokenPrefix.length > 0) {
      pushHistory({
        role: "assistant",
        content: `${spokenPrefix} [interrupted by user]`,
      });
    }
    currentTurnText = "";

    if (activeAbortController) {
      activeAbortController.abort();
      activeAbortController = null;
    }

    const hadTtsText = ttsReceivedTextForTurn;
    llmStreamingForTurn = false;
    waitingForTtsFinal = false;
    clientAudioPlaying = false;
    turnCounter += 1;
    activeTurnId = null;

    sendJsonToBrowser(clientWs, { type: "interrupt" });

    if (hadTtsText) {
      recycleTtsSocket();
    } else {
      pendingTtsQueue = [];
    }
  }

  async function runAssistantTurn(isOpeningTurn: boolean): Promise<void> {
    if (tornDown) {
      return;
    }

    // Preempt any active or buffered previous turn completely (prevents audio
    // from an earlier back-to-back transcript.final leaking into the new turn).
    if (isAssistantActive() || activeAbortController || ttsReceivedTextForTurn) {
      handleBargeIn();
    }

    const myTurnId = ++turnCounter;
    activeTurnId = myTurnId;
    const abortController = new AbortController();
    activeAbortController = abortController;
    llmStreamingForTurn = true;
    waitingForTtsFinal = true;
    ttsReceivedTextForTurn = false;
    currentTurnText = "";

    const turnLang = currentLang;
    const turnReplyStyle: ReplyStyle = isOpeningTurn
      ? turnLang === "en-IN"
        ? "english"
        : "indic"
      : currentReplyStyle;
    if (!ttsWs) {
      openTtsSocket();
    }

    if (isOpeningTurn) {
      const openingAngle =
        OPENING_ANGLES[Math.floor(Math.random() * OPENING_ANGLES.length)];
      // Save the synthetic opener anchor so Turn 1 never sends [system, assistant, user].
      pushHistory({
        role: "user",
        content: `Call just started. I am considering "${item}" for ₹${price}. ${openingAngle}`,
      });
    }

    // Append a tiny non-persisted language/code-mix cue to the final user turn
    // so LLM recency bias never keeps replying in a previous turn's language.
    const requestHistory: ChatMessage[] = conversationHistory.map((m, idx) =>
      idx === conversationHistory.length - 1 && m.role === "user"
        ? {
            role: "user",
            content: `${m.content}\n${buildTurnLanguageCue(turnLang, turnReplyStyle)}`,
          }
        : m
    );

    const messages: ChatMessage[] = [
      {
        role: "system",
        content: buildSystemPrompt({
          userName: currentUser.name,
          isGuest: isGuestUser,
          item,
          price,
          lang: turnLang,
          replyStyle: turnReplyStyle,
          langJustSwitched,
          strictnessLevel,
          turnNumber: isOpeningTurn ? 0 : userTurnCount,
          goalName: activeGoalName,
          goalTarget: activeGoalTarget,
          goalSaved: activeGoalSaved,
          goalRemaining: activeGoalRemaining,
          latestPrism,
          threshold: unlockThreshold,
          verdict,
          vaultReason,
          recalledMemories,
          recentSpendSummary,
        }),
      },
      ...requestHistory,
    ];

    let moodResolved = false;
    let moodBuffer = "";
    let turnMood: AiMood = "CALM";
    let firstClauseUsed = false;
    let sentenceBuffer = "";
    let fullReply = "";
    let sentAnyText = false;

    function emitVisibleAndSpeak(rawChunk: string): void {
      if (rawChunk.length === 0) {
        return;
      }

      const withoutTags = rawChunk.replace(ANY_MOOD_TAG_REGEX, "");
      let textChunk = stripEmDashes(withoutTags);
      if (fullReply.endsWith(" ") && /^\s*\u2014/.test(withoutTags)) {
        textChunk = textChunk.replace(/^,\s*/, " ");
      }
      if (textChunk.length === 0) {
        return;
      }

      fullReply += textChunk;
      currentTurnText = fullReply;
      sentenceBuffer += textChunk;

      sendJsonToBrowser(clientWs, {
        type: "ai_text_delta",
        turnId: myTurnId,
        text: textChunk,
      });

      const allowFirstClause = voiceMode === "bulbul" && !firstClauseUsed;
      const { chunks, remainder, usedClauseSplit } = extractSpeakableChunks(
        sentenceBuffer,
        allowFirstClause
      );
      if (usedClauseSplit) {
        firstClauseUsed = true;
      }
      sentenceBuffer = remainder;

      for (const chunk of chunks) {
        const spoken = stripForSpeech(chunk);
        if (spoken.length === 0) {
          continue;
        }
        ttsReceivedTextForTurn = true;
        sentAnyText = true;
        // Trailing space keeps prosody continuous across multiple chunks in one turn.
        sendTtsPayload({ type: "text", data: { text: `${spoken} ` } });
      }
    }

    function finalizeMood(mood: AiMood, initialVisibleText: string): void {
      moodResolved = true;
      turnMood = mood;
      sendJsonToBrowser(clientWs, {
        type: "ai_mood",
        turnId: myTurnId,
        mood: turnMood,
      });
      ensureTtsConfig(turnLang, turnMood);
      if (initialVisibleText.length > 0) {
        emitVisibleAndSpeak(initialVisibleText);
      }
    }

    try {
      const chatCfg = getDebateChatConfig();
      const response = await fetch(chatCfg.url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "api-subscription-key": sarvamApiKey,
        },
        body: JSON.stringify({
          model: chatCfg.model,
          messages,
          stream: true,
          max_tokens: recalledMemories.length > 0 ? 180 : 130,
          temperature: DEBATE_CHAT_TEMPERATURE,
          frequency_penalty: DEBATE_FREQUENCY_PENALTY,
          presence_penalty: DEBATE_PRESENCE_PENALTY,
          ...(chatCfg.disableReasoning ? { reasoning_effort: null } : {}),
        }),
        signal: abortController.signal,
      });

      if (!response.ok || !response.body) {
        const errorText = await response.text().catch(() => "");
        throw new Error(
          `Sarvam chat failed (${response.status}): ${errorText.slice(0, 200)}`
        );
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder("utf-8");
      let sseBuffer = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) {
          break;
        }
        if (abortController.signal.aborted || activeTurnId !== myTurnId || tornDown) {
          break;
        }

        sseBuffer += decoder.decode(value, { stream: true });
        const lines = sseBuffer.split(/\r?\n/);
        sseBuffer = lines.pop() ?? "";

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith("data:")) {
            continue;
          }
          const dataStr = line.slice(5).trim();
          if (!dataStr || dataStr === "[DONE]") {
            continue;
          }

          let parsedJson: unknown;
          try {
            parsedJson = JSON.parse(dataStr);
          } catch {
            continue;
          }

          const parsed = sseChunkSchema.safeParse(parsedJson);
          if (!parsed.success) {
            continue;
          }

          const delta = parsed.data.choices?.[0]?.delta?.content;
          if (!delta) {
            continue;
          }

          if (!moodResolved) {
            moodBuffer += delta;
            const trimmedStart = moodBuffer.trimStart();
            if (trimmedStart.length === 0) {
              continue;
            }
            if (!trimmedStart.startsWith("[")) {
              finalizeMood("CALM", moodBuffer);
            } else if (trimmedStart.includes("]")) {
              const match = LEADING_MOOD_TAG_REGEX.exec(trimmedStart);
              if (match) {
                const parsedMood = match[1].toUpperCase() as AiMood;
                const stripped = trimmedStart.slice(match[0].length);
                finalizeMood(parsedMood, stripped);
              } else {
                finalizeMood("CALM", moodBuffer);
              }
            } else if (trimmedStart.length >= 16) {
              finalizeMood("CALM", moodBuffer);
            }
            continue;
          }

          emitVisibleAndSpeak(delta);
        }
      }

      if (abortController.signal.aborted || activeTurnId !== myTurnId || tornDown) {
        return;
      }

      if (!moodResolved) {
        const trimmedStart = moodBuffer.trimStart();
        const match = LEADING_MOOD_TAG_REGEX.exec(trimmedStart);
        if (match) {
          finalizeMood(
            match[1].toUpperCase() as AiMood,
            trimmedStart.slice(match[0].length)
          );
        } else {
          finalizeMood("CALM", moodBuffer);
        }
      }

      const trailing = stripForSpeech(sentenceBuffer);
      if (trailing.length > 0) {
        ttsReceivedTextForTurn = true;
        sentAnyText = true;
        sendTtsPayload({ type: "text", data: { text: trailing } });
      }

      if (sentAnyText) {
        sendTtsPayload({ type: "flush" });
      } else {
        waitingForTtsFinal = false;
      }

      const cleanedReply = normalizeTranscriptText(fullReply);
      currentTurnText = "";
      if (cleanedReply.length > 0) {
        pushHistory({ role: "assistant", content: cleanedReply });
        recordSessionTurn("assistant", cleanedReply, turnLang);
        void persistSessionUpdate();
      }

      sendJsonToBrowser(clientWs, {
        type: "ai_text_done",
        turnId: myTurnId,
        languageCode: turnLang,
        timestamp: Date.now(),
      });
    } catch (err) {
      if (abortController.signal.aborted || tornDown) {
        return;
      }
      waitingForTtsFinal = false;
      const message =
        err instanceof Error ? err.message : "LLM streaming error";
      sendJsonToBrowser(clientWs, { type: "error", message });
    } finally {
      if (activeTurnId === myTurnId) {
        llmStreamingForTurn = false;
        activeAbortController = null;
      }
    }
  }

  function forwardAudioToStt(buffer: Buffer): void {
    if (!sttWs || sttWs.readyState !== WebSocket.OPEN || buffer.length === 0) {
      return;
    }

    lastAudioSentAt = Date.now();
    for (let offset = 0; offset < buffer.length; offset += MAX_AUDIO_CHUNK_BYTES) {
      const end = Math.min(offset + MAX_AUDIO_CHUNK_BYTES, buffer.length);
      const chunk = buffer.subarray(offset, end);
      sttWs.send(
        JSON.stringify({
          event: "audio_input",
          audio: chunk.toString("base64"),
        })
      );
    }
  }

  function openSttSocket(): void {
    if (tornDown) {
      return;
    }

    const socket = new WebSocket(buildSttWsUrl(), {
      headers: {
        "api-subscription-key": sarvamApiKey,
      },
    });
    sttWs = socket;

    socket.on("open", () => {
      if (tornDown || socket !== sttWs) {
        closeSocketQuietly(socket, 1000, "Replaced");
        return;
      }
      lastAudioSentAt = Date.now();
      if (keepAliveTimer !== null) {
        clearInterval(keepAliveTimer);
      }
      keepAliveTimer = setInterval(() => {
        if (tornDown || !sttWs || sttWs.readyState !== WebSocket.OPEN) {
          return;
        }
        if (Date.now() - lastAudioSentAt >= STT_KEEPALIVE_INTERVAL_MS) {
          lastAudioSentAt = Date.now();
          sttWs.send(
            JSON.stringify({
              event: "audio_input",
              audio: STT_SILENCE_KEEPALIVE_BASE64,
            })
          );
        }
      }, STT_KEEPALIVE_INTERVAL_MS);

      while (pendingAudio.length > 0) {
        const next = pendingAudio.shift();
        if (next) {
          forwardAudioToStt(next);
        }
      }
    });

    socket.on("message", (raw: RawData) => {
      if (tornDown || socket !== sttWs) {
        return;
      }

      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(rawDataToBuffer(raw).toString("utf8"));
      } catch {
        return;
      }

      const parsed = sttEventSchema.safeParse(parsedJson);
      if (!parsed.success) {
        return;
      }

      const evt = parsed.data;
      switch (evt.event) {
        case "vad.speech_start":
          if (!sessionInitDone) {
            break;
          }
          if (isAssistantActive() || activeTurnId !== null) {
            handleBargeIn();
          }
          sendJsonToBrowser(clientWs, { type: "vad", state: "start" });
          break;
        case "vad.speech_end":
          if (!sessionInitDone) {
            break;
          }
          sendJsonToBrowser(clientWs, { type: "vad", state: "end" });
          break;
        case "transcript.partial": {
          if (!sessionInitDone) {
            break;
          }
          const partialText = normalizeTranscriptText(evt.text);
          if (partialText.length > 0 && (isAssistantActive() || activeTurnId !== null)) {
            handleBargeIn();
          }
          sendJsonToBrowser(clientWs, {
            type: "user_partial",
            text: partialText,
            ...(evt.language ? { languageCode: evt.language } : {}),
          });
          break;
        }
        case "transcript.final": {
          if (!sessionInitDone) {
            break;
          }
          const cleaned = normalizeTranscriptText(evt.text);
          if (cleaned.length === 0) {
            break;
          }

          const detectedRaw = normalizeLanguageCode(evt.language);
          const confidence = evt.language_confidence;
          const langDecision = detectReplyLanguageAndStyle(
            cleaned,
            detectedRaw,
            confidence,
            currentLang
          );
          currentReplyStyle = langDecision.style;
          if (langDecision.switched) {
            currentLang = langDecision.lang;
            langJustSwitched = true;
            ensureTtsConfig(currentLang, currentMood);
          } else {
            langJustSwitched = false;
          }
          console.log("[Lang]", {
            evtLang: evt.language,
            confidence,
            resolved: currentLang,
            style: currentReplyStyle,
            switched: langDecision.switched,
          });

          sendJsonToBrowser(clientWs, {
            type: "user_final",
            text: cleaned,
            languageCode: currentLang,
            ...(typeof confidence === "number" ? { confidence } : {}),
            timestamp: Date.now(),
          });

          pushHistory({ role: "user", content: cleaned });
          recordSessionTurn("user", cleaned, evt.language ?? currentLang);

          let currentTurnNum = userTurnCount;
          let prismPromise: Promise<void> | null = null;
          if (verdict === "in_progress") {
            userTurnCount += 1;
            currentTurnNum = userTurnCount;
            prismPromise = runPrismForTurn(currentTurnNum, cleaned);
          }
          if (pastMemories.length > 0) {
            // Fire memory recall completely in parallel so a slow embedding call
            // never delays Future You's voice reply.
            void runMemoryRecallForTurn(currentTurnNum, cleaned);
          }

          void (async () => {
            if (prismPromise) {
              let waitTimer: ReturnType<typeof setTimeout> | null = null;
              await Promise.race([
                prismPromise,
                new Promise<void>((resolve) => {
                  waitTimer = setTimeout(resolve, PRISM_WAIT_MS);
                }),
              ]);
              if (waitTimer !== null) {
                clearTimeout(waitTimer);
              }
            }

            if (tornDown) {
              return;
            }
            if (verdict === "in_progress" && currentTurnNum !== userTurnCount) {
              return;
            }

            void persistSessionUpdate();
            void runAssistantTurn(false);
          })();
          break;
        }
        case "error":
          sendJsonToBrowser(clientWs, {
            type: "error",
            message: evt.message ?? evt.code ?? "Sarvam realtime STT error",
          });
          break;
        case "session.end":
          if (sttCloseTimer !== null) {
            clearTimeout(sttCloseTimer);
            sttCloseTimer = null;
          }
          closeSocketQuietly(socket, 1000, "Session ended");
          break;
        default:
          break;
      }
    });

    socket.on("error", (err: Error) => {
      if (tornDown || socket !== sttWs) {
        return;
      }
      sendJsonToBrowser(clientWs, {
        type: "error",
        message: err.message || "Upstream STT WebSocket error",
      });
    });

    socket.on("close", () => {
      if (sttCloseTimer !== null) {
        clearTimeout(sttCloseTimer);
        sttCloseTimer = null;
      }
      if (socket === sttWs) {
        sttWs = null;
      }
    });
  }

  function teardown(): void {
    if (tornDown) {
      return;
    }
    tornDown = true;
    pendingAudio.length = 0;
    pendingTtsQueue = [];

    if (activeAbortController) {
      activeAbortController.abort();
      activeAbortController = null;
    }
    llmStreamingForTurn = false;
    waitingForTtsFinal = false;
    clientAudioPlaying = false;
    currentTurnText = "";
    activeTurnId = null;

    if (keepAliveTimer !== null) {
      clearInterval(keepAliveTimer);
      keepAliveTimer = null;
    }

    if (maxDurationTimer !== null) {
      clearTimeout(maxDurationTimer);
      maxDurationTimer = null;
    }

    if (activeCallByUser.get(ownerUserId) === clientWs) {
      activeCallByUser.delete(ownerUserId);
    }

    if (sttWs) {
      const socket = sttWs;
      sttWs = null;
      if (socket.readyState === WebSocket.OPEN) {
        try {
          socket.send(JSON.stringify({ event: "end" }));
        } catch {
          // Ignore send errors on teardown.
        }
        sttCloseTimer = setTimeout(() => {
          closeSocketQuietly(socket, 1000, "Client closed");
        }, 500);
      } else {
        closeSocketQuietly(socket, 1000, "Client closed");
      }
    }

    if (ttsWs) {
      const socket = ttsWs;
      ttsWs = null;
      closeSocketQuietly(socket, 1000, "Client closed");
    }

    if (sessionId) {
      if (verdict === "in_progress") {
        verdict = "abandoned";
        void persistSessionUpdate({ verdict: "abandoned" });
      } else {
        void persistSessionUpdate();
      }
    }
  }

  function handleClientMessage(raw: RawData, isBinary: boolean): void {
    if (isBinary) {
      if (!callStarted || !sessionInitDone) {
        return;
      }
      const audioBuffer = rawDataToBuffer(raw);
      if (audioBuffer.length === 0) {
        return;
      }
      if (sttWs && sttWs.readyState === WebSocket.OPEN) {
        forwardAudioToStt(audioBuffer);
      } else if (
        sttWs &&
        sttWs.readyState === WebSocket.CONNECTING &&
        pendingAudio.length < MAX_PENDING_AUDIO_CHUNKS
      ) {
        pendingAudio.push(audioBuffer);
      }
      return;
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawDataToBuffer(raw).toString("utf8"));
    } catch {
      sendJsonToBrowser(clientWs, {
        type: "error",
        message: "Invalid JSON control message",
      });
      return;
    }

    if (!callStarted) {
      const startParsed = startCallSchema.safeParse(parsedJson);
      if (!startParsed.success) {
        const detail = startParsed.error.issues
          .map((issue) => `${issue.path.join(".") || "payload"}: ${issue.message}`)
          .join("; ");
        sendJsonToBrowser(clientWs, {
          type: "error",
          message: `Expected valid start_call control message (${detail})`,
        });
        return;
      }

      callStarted = true;
      item = startParsed.data.item;
      price = startParsed.data.price;
      voiceMode =
        startParsed.data.voiceMode === "clone" && currentUser.voiceId
          ? "clone"
          : "bulbul";
      currentLang =
        normalizeLanguageCode(
          startParsed.data.languageCode ?? currentUser.defaultLang
        ) ?? "en-IN";

      void (async () => {
        try {
          const ownerId = new Types.ObjectId(ownerUserId);
          if (!isExemptUser) {
            const existingCallCount = isGuestUser
              ? await DebateSession.countDocuments({ userId: ownerId })
              : await DebateSession.countDocuments({
                  userId: ownerId,
                  createdAt: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
                });
            const maxCalls = isGuestUser
              ? GUEST_MAX_CALLS
              : SIGNED_IN_MAX_CALLS_24H;
            if (existingCallCount >= maxCalls) {
              sendJsonToBrowser(clientWs, {
                type: "error",
                message: isGuestUser
                  ? "Demo call limit reached (5 calls). Create a free account to keep going!"
                  : "Daily call limit reached (15 calls). Try again tomorrow.",
              });
              teardown();
              if (clientWs.readyState === WebSocket.OPEN) {
                clientWs.close(4029, "Call limit reached");
              }
              return;
            }
          }

          if (tornDown) {
            return;
          }

          if (!isExemptUser) {
            const maxDurationMs = isGuestUser
              ? GUEST_MAX_CALL_DURATION_MS
              : SIGNED_IN_MAX_CALL_DURATION_MS;
            maxDurationTimer = setTimeout(() => {
              if (tornDown) {
                return;
              }
              sendJsonToBrowser(clientWs, {
                type: "error",
                message: "Call time limit reached.",
              });
              teardown();
              if (clientWs.readyState === WebSocket.OPEN) {
                clientWs.close(1000, "Call time limit reached");
              }
            }, maxDurationMs);
          }

          openSttSocket();
          openTtsSocket();

          const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
          const [primaryGoal, memoryDocs, recentSpends] = await Promise.all([
            Goal.findOne({ userId: ownerId, isActive: true })
              .select("name targetAmount savedAmount")
              .lean(),
            DebateSession.find({
              userId: ownerId,
              verdict: { $in: ["vaulted", "unlocked"] },
              embedding: { $exists: true, $ne: [] },
            })
              .sort({ createdAt: -1 })
              .limit(100)
              .select(
                "item price verdict excuseCategory memorySummary createdAt +embedding"
              )
              .lean(),
            SpendLog.find({
              userId: ownerId,
              $or: [
                { spendDate: { $gte: sevenDaysAgo } },
                { spendDate: { $exists: false }, createdAt: { $gte: sevenDaysAgo } },
              ],
            })
              .sort({ spendDate: -1, createdAt: -1 })
              .limit(20)
              .select("merchant amount category spendDate")
              .lean(),
          ]);

          let spendSum = 0;
          for (const entry of recentSpends) {
            spendSum += entry.amount;
          }
          recentSpendTotal = Math.round(spendSum);
          if (recentSpendTotal > 0) {
            const topSamples = recentSpends
              .slice(0, 3)
              .map((entry) => `₹${Math.round(entry.amount)} ${entry.merchant}`)
              .join(", ");
            recentSpendSummary = `₹${recentSpendTotal.toLocaleString("en-IN")} across ${recentSpends.length} logged bill${recentSpends.length === 1 ? "" : "s"}/UPI receipt${recentSpends.length === 1 ? "" : "s"} in the last 7 days${topSamples ? ` (recent: ${topSamples})` : ""}`;
          }

          let activeGoal = primaryGoal;
          if (!activeGoal) {
            activeGoal = await Goal.findOne({ userId: ownerId })
              .sort({ updatedAt: -1 })
              .select("name targetAmount savedAmount")
              .lean();
          }

          pastMemories = memoryDocs
            .filter(
              (doc): doc is typeof doc & { embedding: number[] } =>
                Array.isArray(doc.embedding) && doc.embedding.length > 0
            )
            .map((doc) => ({
              item: doc.item,
              price: doc.price,
              verdict: doc.verdict,
              excuseCategory: doc.excuseCategory,
              memorySummary: doc.memorySummary ?? "",
              createdAt: doc.createdAt,
              embedding: doc.embedding,
            }));

          if (activeGoal) {
            activeGoalId = activeGoal._id;
            activeGoalName = activeGoal.name;
            activeGoalTarget = Math.max(0, Math.round(activeGoal.targetAmount));
            activeGoalSaved = Math.max(0, Math.round(activeGoal.savedAmount));
            activeGoalRemaining = Math.max(
              0,
              activeGoalTarget - activeGoalSaved
            );
          }

          if (tornDown) {
            return;
          }

          const created = await DebateSession.create({
            userId: ownerId,
            goalId: activeGoalId,
            item,
            price,
            strictnessLevel,
            languageCode: currentLang,
            voiceMode,
            turns: [],
            convictionScore: 0,
            excuseCategory: "vague_excuse",
            verdict: "in_progress",
            vaultUntil: null,
          });
          sessionId = created._id;
        } catch (err) {
          console.error("Failed to initialize debate session:", err);
        }

        if (!tornDown) {
          sessionInitDone = true;
          void runAssistantTurn(true);
        }
      })();
      return;
    }

    const playbackParsed = playbackStateSchema.safeParse(parsedJson);
    if (playbackParsed.success) {
      clientAudioPlaying = playbackParsed.data.isPlaying;
      if (!clientAudioPlaying) {
        maybeFinalizeActiveTurn();
      }
      return;
    }

    const flushParsed = flushSchema.safeParse(parsedJson);
    if (flushParsed.success) {
      if (sttWs && sttWs.readyState === WebSocket.OPEN) {
        sttWs.send(JSON.stringify({ event: "flush" }));
      }
      return;
    }

    const manualVaultParsed = manualVaultSchema.safeParse(parsedJson);
    if (manualVaultParsed.success) {
      if (verdict === "in_progress") {
        handleBargeIn();
        void vaultSessionAndCreditGoal(
          "manual_vault",
          latestPrism?.convictionScore ?? 0,
          latestPrism?.excuseType ?? "vague_excuse"
        );
      }
      return;
    }

    sendJsonToBrowser(clientWs, {
      type: "error",
      message: "Unsupported control message",
    });
  }

  onMessageHandler = handleClientMessage;
  onCloseHandler = teardown;

  // Replay start_call (and any early PCM frames) received during MongoDB lookup.
  while (preReadyMessages.length > 0 && !tornDown) {
    const queued = preReadyMessages.shift();
    if (queued) {
      handleClientMessage(queued.raw, queued.isBinary);
    }
  }
}
