import type { IncomingMessage } from "http";
import { WebSocket, WebSocketServer, type RawData } from "ws";
import { z } from "zod";
import { isSarvamConfigured } from "../lib/sarvam";
import { isRateLimitExemptUser } from "../middleware/rateLimit";
import {
  MAX_AUDIO_CHUNK_BYTES,
  buildSttWsUrl,
  extractToken,
  normalizeTranscriptText,
  rawDataToBuffer,
  safeCloseCode,
  verifyToken,
} from "./shared";

const MAX_PENDING_CHUNKS = 50;
const STT_KEEPALIVE_INTERVAL_MS = 25_000;
const MAX_LIVE_STT_DURATION_MS = 3 * 60 * 1000;
// 20ms of silent 16 kHz mono Int16 PCM (320 samples * 2 bytes = 640 bytes)
const STT_SILENCE_KEEPALIVE_BASE64 = Buffer.alloc(640).toString("base64");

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

function sendJsonToClient(ws: WebSocket, payload: ClientOutboundMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

export function createLiveSttWebSocketServer(): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true });

  wss.on("connection", (clientWs: WebSocket, req: IncomingMessage) => {
    const token = extractToken(req);
    const userId = token ? verifyToken(token) : null;
    if (!userId) {
      clientWs.close(4001, "Unauthorized");
      return;
    }
    const isExemptUser = isRateLimitExemptUser(userId);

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
    const upstreamWs = new WebSocket(buildSttWsUrl(), {
      headers: {
        "api-subscription-key": sarvamApiKey,
      },
    });

    const pendingAudio: Buffer[] = [];
    let isClosingUpstream = false;
    let closeTimer: ReturnType<typeof setTimeout> | null = null;
    let keepAliveTimer: ReturnType<typeof setInterval> | null = null;
    let maxDurationTimer: ReturnType<typeof setTimeout> | null = null;
    let lastAudioSentAt = Date.now();

    function clearKeepAliveTimer(): void {
      if (keepAliveTimer !== null) {
        clearInterval(keepAliveTimer);
        keepAliveTimer = null;
      }
    }

    function clearMaxDurationTimer(): void {
      if (maxDurationTimer !== null) {
        clearTimeout(maxDurationTimer);
        maxDurationTimer = null;
      }
    }

    function forwardAudioBuffer(buffer: Buffer): void {
      if (upstreamWs.readyState !== WebSocket.OPEN || buffer.length === 0) {
        return;
      }

      lastAudioSentAt = Date.now();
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
      clearKeepAliveTimer();
      clearMaxDurationTimer();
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
      lastAudioSentAt = Date.now();
      clearKeepAliveTimer();
      clearMaxDurationTimer();
      if (!isExemptUser) {
        maxDurationTimer = setTimeout(() => {
          if (isClosingUpstream) {
            return;
          }
          sendJsonToClient(clientWs, {
            type: "error",
            message: "Live mic session time limit reached (3 minutes).",
            isFatal: true,
          });
          closeUpstreamGracefully();
          if (clientWs.readyState === WebSocket.OPEN) {
            clientWs.close(1000, "Session time limit reached");
          }
        }, MAX_LIVE_STT_DURATION_MS);
      }
      keepAliveTimer = setInterval(() => {
        if (isClosingUpstream || upstreamWs.readyState !== WebSocket.OPEN) {
          return;
        }
        if (Date.now() - lastAudioSentAt >= STT_KEEPALIVE_INTERVAL_MS) {
          lastAudioSentAt = Date.now();
          upstreamWs.send(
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
            text: normalizeTranscriptText(evt.text),
            ...(evt.language ? { languageCode: evt.language } : {}),
          });
          break;
        case "transcript.final":
          sendJsonToClient(clientWs, {
            type: "final",
            text: normalizeTranscriptText(evt.text),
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
          clearKeepAliveTimer();
          clearMaxDurationTimer();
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
      clearKeepAliveTimer();
      clearMaxDurationTimer();
      sendJsonToClient(clientWs, {
        type: "error",
        message: err.message || "Upstream Sarvam WebSocket error",
        isFatal: true,
      });
    });

    upstreamWs.on("close", (code: number) => {
      clearCloseTimer();
      clearKeepAliveTimer();
      clearMaxDurationTimer();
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

