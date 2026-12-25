import type { IncomingMessage } from "http";
import jwt, { type JwtPayload } from "jsonwebtoken";
import { WebSocket, WebSocketServer, type RawData } from "ws";
import { z } from "zod";
import { getJwtSecret } from "../middleware/auth";
import { isSarvamConfigured } from "../lib/sarvam";
import { User } from "../models/User";

const SARVAM_REALTIME_STT_URL = "wss://api.sarvam.ai/speech-to-text-realtime/ws";
const SARVAM_VOICE_CLONE_WS_URL =
  "wss://api.sarvam.ai/voices/clone/ws?send_completion_event=true";
const SARVAM_BULBUL_WS_URL =
  "wss://api.sarvam.ai/text-to-speech/ws?model=bulbul:v4-flash&send_completion_event=true";
const SARVAM_CHAT_URL = "https://api.sarvam.ai/v1/chat/completions";
const TTS_SAMPLE_RATE = 22050;
const MAX_AUDIO_CHUNK_BYTES = 8192;
const MAX_PENDING_AUDIO_CHUNKS = 50;
const MAX_HISTORY_MESSAGES = 20;
const MIN_LANG_SWITCH_CONFIDENCE = 0.65;

const KEYTERMS = [
  "Swiggy",
  "Zomato",
  "Flipkart",
  "Amazon",
  "Myntra",
  "UPI",
  "KhudSe",
  "Future Me",
];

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

interface AuthTokenPayload extends JwtPayload {
  userId: string;
}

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
  | { type: "user_partial"; text: string; languageCode?: string }
  | { type: "user_final"; text: string; languageCode?: string }
  | { type: "ai_text_delta"; turnId: number; text: string }
  | { type: "ai_text_done"; turnId: number; languageCode: string }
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
          }
        | {
            language_code: BulbulLang;
            speaker: string;
            output_audio_codec: "linear16";
            speech_sample_rate: number;
            enable_preprocessing: boolean;
          };
    }
  | { type: "text"; data: { text: string } }
  | { type: "flush" };

function buildSttWsUrl(): string {
  const params: Array<[string, string]> = [
    ["model", "saaras:v4"],
    ["language_code", "auto"],
    ["mode", "codemix"],
    ["stream_type", "fast"],
    ["endpointing", "vad"],
    ["encoding", "linear16"],
    ["sample_rate", "16000"],
    ["keyterms", JSON.stringify(KEYTERMS)],
  ];

  const query = params
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join("&");

  return `${SARVAM_REALTIME_STT_URL}?${query}`;
}

function extractToken(req: IncomingMessage): string | null {
  try {
    const parsed = new URL(req.url ?? "/", "http://localhost");
    const token = parsed.searchParams.get("token");
    return token && token.trim().length > 0 ? token.trim() : null;
  } catch {
    return null;
  }
}

function verifyToken(token: string): string | null {
  try {
    const decoded = jwt.verify(token, getJwtSecret()) as AuthTokenPayload | string;
    if (
      typeof decoded !== "object" ||
      decoded === null ||
      typeof decoded.userId !== "string" ||
      decoded.userId.length === 0
    ) {
      return null;
    }
    return decoded.userId;
  } catch {
    return null;
  }
}

function rawDataToBuffer(data: RawData): Buffer {
  if (Buffer.isBuffer(data)) {
    return data;
  }
  if (Array.isArray(data)) {
    return Buffer.concat(data);
  }
  return Buffer.from(data);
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
  lang: SupportedTtsLang
): TtsOutboundMessage {
  if (voiceMode === "clone" && voiceId) {
    return {
      type: "config",
      data: {
        voice_id: voiceId,
        target_language_code: lang,
        output_audio_codec: "linear16",
        speech_sample_rate: TTS_SAMPLE_RATE,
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
    },
  };
}

function buildSystemPrompt(
  userName: string,
  item: string,
  price: number,
  lang: SupportedTtsLang
): string {
  const langLabel = LANGUAGE_LABELS[lang];
  return [
    `You are the future self of ${userName}, calling live to stop an impulse purchase of "${item}" priced at ₹${price}.`,
    "Speak sharply, naturally, and conversationally, like a real phone call.",
    "Strictly keep every reply to 1 or 2 short sentences. No bullet points, no markdown, no emojis, no stage directions.",
    `Reply in ${langLabel} (${lang}).`,
    "CRITICAL: Whenever replying in an Indian language (Hindi, Kannada, Tamil, Telugu, Marathi, Bengali, Gujarati, Punjabi, Malayalam, Odia, or Assamese), write Indic words strictly in native script. Never write pure Romanized Hindi or Kannada. Common English brand names like Swiggy, Zomato, Amazon, Flipkart, Myntra, and UPI are fine.",
  ].join(" ");
}

function extractCompletedSentences(buffer: string): {
  sentences: string[];
  remainder: string;
} {
  const sentences: string[] = [];
  let start = 0;

  for (let i = 0; i < buffer.length; i += 1) {
    const ch = buffer[i];
    if (ch !== "." && ch !== "?" && ch !== "!" && ch !== "।") {
      continue;
    }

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
      sentences.push(slice);
    }
    start = i + 1;
  }

  return {
    sentences,
    remainder: buffer.slice(start),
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

  let user: { name: string; voiceId: string | null; defaultLang: string } | null;
  try {
    user = await User.findById(userId)
      .select("name voiceId defaultLang")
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
  if (clientWs.readyState !== WebSocket.OPEN) {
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
  let configuredTtsLang: SupportedTtsLang | null = null;

  let sttWs: WebSocket | null = null;
  let sttCloseTimer: ReturnType<typeof setTimeout> | null = null;
  const pendingAudio: Buffer[] = [];

  let ttsWs: WebSocket | null = null;
  let pendingTtsQueue: TtsOutboundMessage[] = [];
  let ttsReceivedTextForTurn = false;

  let turnCounter = 0;
  let activeTurnId: number | null = null;
  let activeAbortController: AbortController | null = null;
  let llmStreamingForTurn = false;
  let waitingForTtsFinal = false;

  const conversationHistory: ChatMessage[] = [];

  function isAssistantActive(): boolean {
    return llmStreamingForTurn || waitingForTtsFinal;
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

  function ensureTtsLanguageConfig(lang: SupportedTtsLang): void {
    const resolved = resolveVoiceLanguage(lang, voiceMode);
    if (!ttsWs || ttsWs.readyState === WebSocket.CONNECTING) {
      // socket.on("open") will send the initial config using the latest currentLang.
      return;
    }
    if (configuredTtsLang === resolved) {
      return;
    }
    configuredTtsLang = resolved;
    sendTtsPayload(buildTtsConfig(voiceMode, currentUser.voiceId, resolved));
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
    configuredTtsLang = null;

    socket.on("open", () => {
      if (tornDown || socket !== ttsWs) {
        closeSocketQuietly(socket, 1000, "Replaced");
        return;
      }

      const initialLang = resolveVoiceLanguage(currentLang, voiceMode);
      configuredTtsLang = initialLang;
      socket.send(
        JSON.stringify(buildTtsConfig(voiceMode, currentUser.voiceId, initialLang))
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
        configuredTtsLang = null;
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
    configuredTtsLang = null;
    pendingTtsQueue = [];
    ttsReceivedTextForTurn = false;
    closeSocketQuietly(previous, 1000, "Interrupted");
    if (!tornDown) {
      openTtsSocket();
    }
  }

  function handleBargeIn(): void {
    if (!isAssistantActive()) {
      return;
    }

    if (activeAbortController) {
      activeAbortController.abort();
      activeAbortController = null;
    }

    llmStreamingForTurn = false;
    waitingForTtsFinal = false;
    turnCounter += 1;
    activeTurnId = null;

    sendJsonToBrowser(clientWs, { type: "interrupt" });

    if (ttsReceivedTextForTurn) {
      recycleTtsSocket();
    } else {
      pendingTtsQueue = [];
    }
  }

  async function runAssistantTurn(isOpeningTurn: boolean): Promise<void> {
    if (tornDown) {
      return;
    }

    // Cancel any previous turn before starting a fresh one.
    if (activeAbortController) {
      activeAbortController.abort();
      activeAbortController = null;
    }

    const myTurnId = ++turnCounter;
    activeTurnId = myTurnId;
    const abortController = new AbortController();
    activeAbortController = abortController;
    llmStreamingForTurn = true;
    waitingForTtsFinal = true;
    ttsReceivedTextForTurn = false;

    const turnLang = currentLang;
    if (!ttsWs) {
      openTtsSocket();
    } else {
      ensureTtsLanguageConfig(turnLang);
    }

    const messages: ChatMessage[] = [
      {
        role: "system",
        content: buildSystemPrompt(currentUser.name, item, price, turnLang),
      },
      ...conversationHistory,
    ];

    if (isOpeningTurn) {
      messages.push({
        role: "user",
        content: `Call just started. I am about to buy "${item}" for ₹${price}. Open the debate immediately and challenge why I need this right now.`,
      });
    }

    let sentenceBuffer = "";
    let fullReply = "";
    let sentAnyText = false;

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
          max_tokens: 120,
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

          fullReply += delta;
          sentenceBuffer += delta;

          sendJsonToBrowser(clientWs, {
            type: "ai_text_delta",
            turnId: myTurnId,
            text: delta,
          });

          const { sentences, remainder } = extractCompletedSentences(sentenceBuffer);
          sentenceBuffer = remainder;

          for (const sentence of sentences) {
            ttsReceivedTextForTurn = true;
            sentAnyText = true;
            sendTtsPayload({ type: "text", data: { text: sentence } });
          }
        }
      }

      if (abortController.signal.aborted || activeTurnId !== myTurnId || tornDown) {
        return;
      }

      const trailing = sentenceBuffer.trim();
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

      const cleanedReply = fullReply.trim();
      if (cleanedReply.length > 0) {
        pushHistory({ role: "assistant", content: cleanedReply });
      }

      sendJsonToBrowser(clientWs, {
        type: "ai_text_done",
        turnId: myTurnId,
        languageCode: turnLang,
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
          handleBargeIn();
          sendJsonToBrowser(clientWs, { type: "vad", state: "start" });
          break;
        case "vad.speech_end":
          sendJsonToBrowser(clientWs, { type: "vad", state: "end" });
          break;
        case "transcript.partial":
          sendJsonToBrowser(clientWs, {
            type: "user_partial",
            text: evt.text ?? "",
            ...(evt.language ? { languageCode: evt.language } : {}),
          });
          break;
        case "transcript.final": {
          const cleaned = (evt.text ?? "").trim();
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
            ensureTtsLanguageConfig(currentLang);
          }

          sendJsonToBrowser(clientWs, {
            type: "user_final",
            text: cleaned,
            ...(evt.language ? { languageCode: evt.language } : {}),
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
    activeTurnId = null;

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

  clientWs.on("message", (raw: RawData, isBinary: boolean) => {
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
        sendJsonToBrowser(clientWs, {
          type: "error",
          message: "Expected valid start_call control message",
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
  });

  clientWs.on("close", () => {
    teardown();
  });

  clientWs.on("error", () => {
    teardown();
  });
}
