import type { IncomingMessage } from "http";
import jwt, { type JwtPayload } from "jsonwebtoken";
import type { RawData } from "ws";
import { getJwtSecret } from "../middleware/auth";

export const SARVAM_REALTIME_STT_URL =
  "wss://api.sarvam.ai/speech-to-text-realtime/ws";
export const MAX_AUDIO_CHUNK_BYTES = 8192;

interface AuthTokenPayload extends JwtPayload {
  userId: string;
}

export function buildSttWsUrl(): string {
  const params: Array<[string, string]> = [
    ["model", "saaras:v4"],
    ["language_code", "auto"],
    ["mode", "codemix"],
    ["stream_type", "fast"],
    ["endpointing", "vad"],
    ["threshold", "0.60"],
    ["prefix_padding_ms", "300"],
    ["silence_duration_ms", "850"],
    ["min_speech_duration_ms", "250"],
    ["encoding", "linear16"],
    ["sample_rate", "16000"],
  ];

  const query = params
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join("&");

  return `${SARVAM_REALTIME_STT_URL}?${query}`;
}

export function extractToken(req: IncomingMessage): string | null {
  try {
    const parsed = new URL(req.url ?? "/", "http://localhost");
    const token = parsed.searchParams.get("token");
    return token && token.trim().length > 0 ? token.trim() : null;
  } catch {
    return null;
  }
}

export function verifyToken(token: string): string | null {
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

export function rawDataToBuffer(data: RawData): Buffer {
  if (Buffer.isBuffer(data)) {
    return data;
  }
  if (Array.isArray(data)) {
    return Buffer.concat(data);
  }
  return Buffer.from(data);
}

export function stripEmDashes(text: string): string {
  return text
    .replace(/\s*\u2014\s*/g, ", ")
    .replace(/\s+\u2013\s+/g, ", ")
    .replace(/\u2013/g, "-")
    .replace(/,\s*([,.!?।])/g, "$1")
    .replace(/\s+([,.!?।])/g, "$1")
    .replace(/,\s*,+/g, ", ");
}

export function normalizeTranscriptText(raw?: string): string {
  return stripEmDashes(raw ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

export function safeCloseCode(code: number): number {
  if (code === 1000 || (code >= 3000 && code <= 4999)) {
    return code;
  }
  return 1000;
}

