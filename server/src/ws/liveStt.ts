import type { IncomingMessage, Server } from "http";
import jwt, { type JwtPayload } from "jsonwebtoken";
import { WebSocket, WebSocketServer, type RawData } from "ws";
import { z } from "zod";
import { getJwtSecret } from "../middleware/auth";
import { isSarvamConfigured } from "../lib/sarvam";

const SARVAM_REALTIME_STT_URL = "wss://api.sarvam.ai/speech-to-text-realtime/ws";
const MAX_AUDIO_CHUNK_BYTES = 8192;
const MAX_PENDING_CHUNKS = 50;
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

interface AuthTokenPayload extends JwtPayload {
  userId: string;
}

const clientControlSchema = z.object({
  type: z.literal("flush"),
});

const sarvamEventSchema = z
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

type ClientOutboundMessage =
  | { type: "vad"; state: "start" | "end" }
  | { type: "partial"; text: string; languageCode?: string }
  | {
      type: "final";
      text: string;
      languageCode?: string;
      confidence?: number;
    }
  | { type: "error"; message: string; isFatal?: boolean };

function buildSarvamWsUrl(): string {
  const params: Array<[string, string]> = [
    ["model", "saaras:v4"],
    ["language_code", "auto"],
    ["mode", "transcribe"],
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

function sendJsonToClient(ws: WebSocket, payload: ClientOutboundMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function safeCloseCode(code: number): number {
  if (code === 1000 || (code >= 3000 && code <= 4999)) {
    return code;
  }
  return 1000;
}

export function attachLiveSttWebSocket(server: Server): WebSocketServer {
  const wss = new WebSocketServer({ server, path: "/ws/live-stt" });

  wss.on("connection", (clientWs: WebSocket, req: IncomingMessage) => {
    const token = extractToken(req);
    if (!token || !verifyToken(token)) {
      clientWs.close(4001, "Unauthorized");
      return;
    }

    if (!isSarvamConfigured()) {
      sendJsonToClient(clientWs, {
        type: "error",
        message: "SARVAM_API_KEY is not configured",
        isFatal: true,
      });
      clientWs.close(1011, "Server missing API key");
      return;
    }

    const sarvamApiKey = process.env.SARVAM_API_KEY as string;
    const upstreamWs = new WebSocket(buildSarvamWsUrl(), {
      headers: {
        "api-subscription-key": sarvamApiKey,
      },
    });

    const pendingAudio: Buffer[] = [];
    let isClosingUpstream = false;
    let closeTimer: ReturnType<typeof setTimeout> | null = null;

    function forwardAudioBuffer(buffer: Buffer): void {
      if (upstreamWs.readyState !== WebSocket.OPEN || buffer.length === 0) {
        return;
      }

      for (let offset = 0; offset < buffer.length; offset += MAX_AUDIO_CHUNK_BYTES) {
        const end = Math.min(offset + MAX_AUDIO_CHUNK_BYTES, buffer.length);
        const chunk = buffer.subarray(offset, end);
        upstreamWs.send(
          JSON.stringify({
            event: "audio_input",
            audio: chunk.toString("base64"),
          })
        );
      }
    }

    function clearCloseTimer(): void {
      if (closeTimer !== null) {
        clearTimeout(closeTimer);
        closeTimer = null;
      }
    }

    function closeUpstreamGracefully(): void {
      if (isClosingUpstream) {
        return;
      }
      isClosingUpstream = true;
      pendingAudio.length = 0;

      if (upstreamWs.readyState === WebSocket.OPEN) {
        try {
          upstreamWs.send(JSON.stringify({ event: "end" }));
        } catch {
          // Ignore send errors while tearing down.
        }
        closeTimer = setTimeout(() => {
          if (
            upstreamWs.readyState === WebSocket.OPEN ||
            upstreamWs.readyState === WebSocket.CONNECTING
          ) {
            upstreamWs.close(1000, "Client disconnected");
          }
        }, 500);
      } else if (upstreamWs.readyState === WebSocket.CONNECTING) {
        upstreamWs.terminate();
      }
    }

    upstreamWs.on("open", () => {
      if (isClosingUpstream) {
        upstreamWs.close(1000, "Client disconnected");
        return;
      }
      while (pendingAudio.length > 0) {
        const next = pendingAudio.shift();
        if (next) {
          forwardAudioBuffer(next);
        }
      }
    });

    upstreamWs.on("message", (raw: RawData) => {
      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(rawDataToBuffer(raw).toString("utf8"));
      } catch {
        return;
      }

      const parsed = sarvamEventSchema.safeParse(parsedJson);
      if (!parsed.success) {
        return;
      }

      const evt = parsed.data;
      switch (evt.event) {
        case "vad.speech_start":
          sendJsonToClient(clientWs, { type: "vad", state: "start" });
          break;
        case "vad.speech_end":
          sendJsonToClient(clientWs, { type: "vad", state: "end" });
          break;
        case "transcript.partial":
          sendJsonToClient(clientWs, {
            type: "partial",
            text: evt.text ?? "",
            ...(evt.language ? { languageCode: evt.language } : {}),
          });
          break;
        case "transcript.final":
          sendJsonToClient(clientWs, {
            type: "final",
            text: evt.text ?? "",
            ...(evt.language ? { languageCode: evt.language } : {}),
            ...(typeof evt.language_confidence === "number"
              ? { confidence: evt.language_confidence }
              : {}),
          });
          break;
        case "error":
          sendJsonToClient(clientWs, {
            type: "error",
            message: evt.message ?? evt.code ?? "Sarvam realtime STT error",
            isFatal: evt.is_fatal ?? false,
          });
          break;
        case "session.end":
          clearCloseTimer();
          if (upstreamWs.readyState === WebSocket.OPEN) {
            upstreamWs.close(1000, "Session ended");
          }
          break;
        default:
          break;
      }
    });

    upstreamWs.on("error", (err: Error) => {
      clearCloseTimer();
      sendJsonToClient(clientWs, {
        type: "error",
        message: err.message || "Upstream Sarvam WebSocket error",
        isFatal: true,
      });
    });

    upstreamWs.on("close", (code: number) => {
      clearCloseTimer();
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.close(safeCloseCode(code), "Upstream closed");
      }
    });

    clientWs.on("message", (raw: RawData, isBinary: boolean) => {
      if (isBinary) {
        const audioBuffer = rawDataToBuffer(raw);
        if (audioBuffer.length === 0) {
          return;
        }
        if (upstreamWs.readyState === WebSocket.OPEN) {
          forwardAudioBuffer(audioBuffer);
        } else if (
          upstreamWs.readyState === WebSocket.CONNECTING &&
          pendingAudio.length < MAX_PENDING_CHUNKS
        ) {
          pendingAudio.push(audioBuffer);
        }
        return;
      }

      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(rawDataToBuffer(raw).toString("utf8"));
      } catch {
        sendJsonToClient(clientWs, {
          type: "error",
          message: "Invalid JSON control message",
          isFatal: false,
        });
        return;
      }

      const parsed = clientControlSchema.safeParse(parsedJson);
      if (!parsed.success) {
        sendJsonToClient(clientWs, {
          type: "error",
          message: "Unsupported control message",
          isFatal: false,
        });
        return;
      }

      if (upstreamWs.readyState === WebSocket.OPEN) {
        upstreamWs.send(JSON.stringify({ event: "flush" }));
      }
    });

    clientWs.on("close", () => {
      closeUpstreamGracefully();
    });

    clientWs.on("error", () => {
      closeUpstreamGracefully();
    });
  });

  return wss;
}

