import type { IncomingMessage } from "http";
import { WebSocket, WebSocketServer, type RawData } from "ws";
import { z } from "zod";
import { isSarvamConfigured } from "../lib/sarvam";
import { User } from "../models/User";
import {
  MAX_AUDIO_CHUNK_BYTES,
  buildSttWsUrl,
  extractToken,
  normalizeTranscriptText,
  rawDataToBuffer,
  verifyToken,
} from "./shared";

const SARVAM_VOICE_CLONE_WS_URL =
  "wss://api.sarvam.ai/voices/clone/ws?send_completion_event=true";
const SARVAM_BULBUL_WS_URL =
  "wss://api.sarvam.ai/text-to-speech/ws?model=bulbul:v4-flash&send_completion_event=true";
const SARVAM_CHAT_URL = "https://api.sarvam.ai/v1/chat/completions";
const TTS_SAMPLE_RATE = 22050;
const MAX_PENDING_AUDIO_CHUNKS = 50;
const MAX_HISTORY_MESSAGES = 20;
const MIN_LANG_SWITCH_CONFIDENCE = 0.65;
const STT_KEEPALIVE_INTERVAL_MS = 25_000;
const DUCK_SAFETY_TIMEOUT_MS = 1_800;
const FIRST_CLAUSE_MIN_CHARS = 35;
// 20ms of silent 16 kHz mono Int16 PCM (320 samples * 2 bytes = 640 bytes)
const STT_SILENCE_KEEPALIVE_BASE64 = Buffer.alloc(640).toString("base64");

type AiMood = "CALM" | "SKEPTICAL" | "URGENT";

const MOOD_TTS_PARAMS: Record<
  AiMood,
  { pace: number; loudness: number; temperature: number }
> = {
  CALM: { pace: 1.0, loudness: 1.0, temperature: 0.6 },
  SKEPTICAL: { pace: 1.07, loudness: 1.1, temperature: 0.72 },
  URGENT: { pace: 1.16, loudness: 1.25, temperature: 0.85 },
};

const LEADING_MOOD_TAG_REGEX = /^\[(CALM|SKEPTICAL|URGENT)\]\s*/i;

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
  | { type: "duck"; active: boolean }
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
          };
    }
  | { type: "text"; data: { text: string } }
  | { type: "flush" };

function stripForSpeech(text: string): string {
  return text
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
    },
  };
}

function describeStrictness(level: number): string {
  if (level <= 1) {
    return "Strictness 1/5: warm, gentle, curious friend helping them reflect without guilt-tripping.";
  }
  if (level === 2) {
    return "Strictness 2/5: supportive but honest, lightly questioning weak excuses.";
  }
  if (level === 3) {
    return "Strictness 3/5: firm, direct mirror. Call out flimsy excuses quickly while staying fair.";
  }
  if (level === 4) {
    return "Strictness 4/5: sharp and skeptical. Push hard on whether they genuinely need this purchase.";
  }
  return "Strictness 5/5: brutally direct, zero-BS future self. Short punchy pushback when they rationalize.";
}

function buildSystemPrompt(
  userName: string,
  item: string,
  price: number,
  lang: SupportedTtsLang,
  strictnessLevel: number,
  turnNumber: number
): string {
  const langLabel = LANGUAGE_LABELS[lang];
  return [
    `You are the future self of ${userName}, calling live to help them decide honestly whether to buy "${item}" priced at ₹${price}.`,
    describeStrictness(strictnessLevel),
    `Current conversation turn: ${turnNumber}.`,
    "Speak sharply, naturally, and conversationally, like a real phone call.",
    "Start every reply with exactly one mood tag on the very first token: [CALM], [SKEPTICAL], or [URGENT]. Choose [URGENT] when they push a weak excuse or you are about to lose the argument.",
    "Strictly keep every reply to 1 or 2 short sentences. No bullet points, no markdown, no emojis, no stage directions.",
    "Never use polite chatbot clichés like 'I understand how you feel', 'That is a great point', 'As your future self', or 'Let me help you with that'.",
    `Reply in ${langLabel} (${lang}).`,
    "CRITICAL: Whenever replying in an Indian language (Hindi, Kannada, Tamil, Telugu, Marathi, Bengali, Gujarati, Punjabi, Malayalam, Odia, or Assamese), write Indic words strictly in native script. Never write pure Romanized Hindi or Kannada. Common English brand names like Swiggy, Zomato, Amazon, Flipkart, Myntra, and UPI are fine.",
  ].join(" ");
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
  } | null;
  try {
    user = await User.findById(userId)
      .select("name voiceId defaultLang strictnessLevel")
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
  const currentUser = user;

  let callStarted = false;
  let tornDown = false;
  let item = "";
  let price = 0;
  let voiceMode: "clone" | "bulbul" = "bulbul";
  let currentLang: SupportedTtsLang =
    normalizeLanguageCode(currentUser.defaultLang) ?? "en-IN";
  let currentMood: AiMood = "CALM";
  let configuredTtsKey: string | null = null;

  let sttWs: WebSocket | null = null;
  let sttCloseTimer: ReturnType<typeof setTimeout> | null = null;
  let keepAliveTimer: ReturnType<typeof setInterval> | null = null;
  let duckSafetyTimer: ReturnType<typeof setTimeout> | null = null;
  let duckPendingInterrupt = false;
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

  const conversationHistory: ChatMessage[] = [];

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
    }
  }

  function clearDuckState(notifyBrowser: boolean): void {
    if (duckSafetyTimer !== null) {
      clearTimeout(duckSafetyTimer);
      duckSafetyTimer = null;
    }
    if (duckPendingInterrupt) {
      duckPendingInterrupt = false;
      if (notifyBrowser) {
        sendJsonToBrowser(clientWs, { type: "duck", active: false });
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
          waitingForTtsFinal = false;
          ttsReceivedTextForTurn = false;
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
    clearDuckState(false);
    if (!isAssistantActive()) {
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
    if (!ttsWs) {
      openTtsSocket();
    }

    if (isOpeningTurn) {
      // Save the synthetic opener anchor so Turn 1 never sends [system, assistant, user].
      pushHistory({
        role: "user",
        content: `Call just started. I am about to buy "${item}" for ₹${price}. Open the call directly and challenge why I need this right now.`,
      });
    } else {
      userTurnCount += 1;
    }

    const strictness =
      typeof currentUser.strictnessLevel === "number"
        ? currentUser.strictnessLevel
        : 3;

    const messages: ChatMessage[] = [
      {
        role: "system",
        content: buildSystemPrompt(
          currentUser.name,
          item,
          price,
          turnLang,
          strictness,
          isOpeningTurn ? 0 : userTurnCount
        ),
      },
      ...conversationHistory,
    ];

    let moodResolved = false;
    let moodBuffer = "";
    let turnMood: AiMood = "CALM";
    let firstClauseUsed = false;
    let sentenceBuffer = "";
    let fullReply = "";
    let sentAnyText = false;

    function emitVisibleAndSpeak(textChunk: string): void {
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

      const { chunks, remainder, usedClauseSplit } = extractSpeakableChunks(
        sentenceBuffer,
        !firstClauseUsed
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
        sendTtsPayload({ type: "text", data: { text: spoken } });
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
      const response = await fetch(SARVAM_CHAT_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "api-subscription-key": sarvamApiKey,
        },
        body: JSON.stringify({
          model: "sarvam-105b-conversations",
          messages,
          stream: true,
          max_tokens: 220,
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
          if (isAssistantActive() && !duckPendingInterrupt) {
            duckPendingInterrupt = true;
            sendJsonToBrowser(clientWs, { type: "duck", active: true });
            if (duckSafetyTimer !== null) {
              clearTimeout(duckSafetyTimer);
            }
            duckSafetyTimer = setTimeout(() => {
              clearDuckState(true);
            }, DUCK_SAFETY_TIMEOUT_MS);
          }
          sendJsonToBrowser(clientWs, { type: "vad", state: "start" });
          break;
        case "vad.speech_end":
          // If VAD ended without producing words (cough/tap), restore volume instead of killing AI.
          if (duckPendingInterrupt) {
            clearDuckState(true);
          }
          sendJsonToBrowser(clientWs, { type: "vad", state: "end" });
          break;
        case "transcript.partial": {
          const partialText = normalizeTranscriptText(evt.text);
          if (partialText.length > 0 && (duckPendingInterrupt || isAssistantActive())) {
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
          clearDuckState(false);
          const cleaned = normalizeTranscriptText(evt.text);
          if (cleaned.length === 0) {
            break;
          }

          const detected = normalizeLanguageCode(evt.language);
          const confidence = evt.language_confidence;
          if (
            detected &&
            detected !== currentLang &&
            (confidence === undefined || confidence >= MIN_LANG_SWITCH_CONFIDENCE)
          ) {
            currentLang = detected;
            ensureTtsConfig(currentLang, currentMood);
          }

          sendJsonToBrowser(clientWs, {
            type: "user_final",
            text: cleaned,
            ...(evt.language ? { languageCode: evt.language } : {}),
            ...(typeof confidence === "number" ? { confidence } : {}),
            timestamp: Date.now(),
          });

          pushHistory({ role: "user", content: cleaned });
          void runAssistantTurn(false);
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

    clearDuckState(false);
    if (keepAliveTimer !== null) {
      clearInterval(keepAliveTimer);
      keepAliveTimer = null;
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
  }

  function handleClientMessage(raw: RawData, isBinary: boolean): void {
    if (isBinary) {
      if (!callStarted) {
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

      openSttSocket();
      openTtsSocket();
      void runAssistantTurn(true);
      return;
    }

    const playbackParsed = playbackStateSchema.safeParse(parsedJson);
    if (playbackParsed.success) {
      clientAudioPlaying = playbackParsed.data.isPlaying;
      return;
    }

    const flushParsed = flushSchema.safeParse(parsedJson);
    if (flushParsed.success) {
      if (sttWs && sttWs.readyState === WebSocket.OPEN) {
        sttWs.send(JSON.stringify({ event: "flush" }));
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
