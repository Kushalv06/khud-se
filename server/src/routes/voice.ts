import express, { Router, type Request, type Response } from "express";
import { SarvamAIError, type SarvamAI } from "sarvamai";
import { z } from "zod";
import { requireAuth } from "../middleware/auth";
import { User } from "../models/User";
import { isSarvamConfigured, sarvam } from "../lib/sarvam";

export const voiceRouter = Router();

const SUPPORTED_LANGUAGES = [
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
] as const;

type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number];

const languageSchema = z.enum(SUPPORTED_LANGUAGES);

const speakSchema = z.object({
  text: z
    .string()
    .trim()
    .min(1, "Text is required")
    .max(1000, "Text must be 1000 characters or fewer"),
  languageCode: languageSchema.optional(),
});

const MIN_CLONE_DURATION_SECONDS = 3;
const MAX_CLONE_DURATION_SECONDS = 60;

interface WavValidationResult {
  ok: true;
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  durationSeconds: number;
}

interface WavValidationError {
  ok: false;
  error: string;
}

function validateWavBuffer(buffer: Buffer): WavValidationResult | WavValidationError {
  if (buffer.length < 44) {
    return { ok: false, error: "Request body is too small to be a valid WAV file" };
  }

  const riff = buffer.toString("ascii", 0, 4);
  const wave = buffer.toString("ascii", 8, 12);
  if (riff !== "RIFF" || wave !== "WAVE") {
    return { ok: false, error: "Invalid WAV container (missing RIFF/WAVE header)" };
  }

  let offset = 12;
  let audioFormat = 0;
  let channels = 0;
  let sampleRate = 0;
  let byteRate = 0;
  let bitsPerSample = 0;
  let foundFmt = false;
  let dataSize = 0;
  let foundData = false;

  while (offset + 8 <= buffer.length) {
    const chunkId = buffer.toString("ascii", offset, offset + 4);
    const chunkSize = buffer.readUInt32LE(offset + 4);
    const chunkStart = offset + 8;

    if (chunkStart + chunkSize > buffer.length && chunkId !== "data") {
      return { ok: false, error: "Corrupted WAV chunk length" };
    }

    if (chunkId === "fmt " && chunkSize >= 16) {
      audioFormat = buffer.readUInt16LE(chunkStart);
      channels = buffer.readUInt16LE(chunkStart + 2);
      sampleRate = buffer.readUInt32LE(chunkStart + 4);
      byteRate = buffer.readUInt32LE(chunkStart + 8);
      bitsPerSample = buffer.readUInt16LE(chunkStart + 14);
      foundFmt = true;
    } else if (chunkId === "data") {
      dataSize = Math.min(chunkSize, buffer.length - chunkStart);
      foundData = true;
    }

    offset = chunkStart + chunkSize + (chunkSize % 2);
  }

  if (!foundFmt || !foundData) {
    return { ok: false, error: "Invalid WAV file (missing fmt or data chunk)" };
  }
  if (audioFormat !== 1) {
    return { ok: false, error: "WAV audio must use uncompressed PCM format" };
  }
  if (channels < 1 || channels > 2) {
    return { ok: false, error: "WAV audio must be mono or stereo" };
  }
  if (bitsPerSample !== 16) {
    return { ok: false, error: "WAV audio must be 16-bit PCM" };
  }
  if (sampleRate < 8000 || sampleRate > 48000 || byteRate <= 0) {
    return { ok: false, error: `Unsupported WAV sample rate: ${sampleRate} Hz` };
  }
  if (dataSize <= 0) {
    return { ok: false, error: "WAV audio contains no PCM samples" };
  }

  const durationSeconds = dataSize / byteRate;
  if (durationSeconds < MIN_CLONE_DURATION_SECONDS) {
    return {
      ok: false,
      error: `Audio clip is too short (${durationSeconds.toFixed(1)}s). Record at least ${MIN_CLONE_DURATION_SECONDS} seconds.`,
    };
  }
  if (durationSeconds > MAX_CLONE_DURATION_SECONDS) {
    return {
      ok: false,
      error: `Audio clip is too long (${durationSeconds.toFixed(1)}s). Keep it under ${MAX_CLONE_DURATION_SECONDS} seconds.`,
    };
  }

  return { ok: true, sampleRate, channels, bitsPerSample, durationSeconds };
}

const rawWavParser = express.raw({
  type: "audio/wav",
  limit: "12mb",
});

function extractSarvamErrorMessage(err: SarvamAIError, fallback: string): string {
  const body = err.body;
  if (typeof body === "string" && body.trim().length > 0) {
    return body;
  }
  if (typeof body === "object" && body !== null) {
    const record = body as Record<string, unknown>;
    if (Array.isArray(record.failure_reasons) && record.failure_reasons.length > 0) {
      return record.failure_reasons.map(String).join("; ");
    }
    if (typeof record.message === "string" && record.message.trim().length > 0) {
      return record.message;
    }
    if (typeof record.detail === "string" && record.detail.trim().length > 0) {
      return record.detail;
    }
    if (typeof record.error === "string" && record.error.trim().length > 0) {
      return record.error;
    }
    if (typeof record.error === "object" && record.error !== null) {
      const nested = record.error as Record<string, unknown>;
      if (typeof nested.message === "string" && nested.message.trim().length > 0) {
        return nested.message;
      }
    }
  }
  return err.message || fallback;
}

function sendSarvamError(res: Response, err: unknown, fallback: string): void {
  if (err instanceof SarvamAIError) {
    const status = err.statusCode;
    const mappedStatus =
      status && [400, 401, 403, 404, 422, 429].includes(status) ? status : 502;
    res.status(mappedStatus).json({
      error: extractSarvamErrorMessage(err, fallback),
    });
    return;
  }

  console.error(fallback, err);
  res.status(500).json({ error: fallback });
}

async function deleteSarvamVoiceIgnoringNotFound(voiceId: string): Promise<void> {
  try {
    await sarvam.voiceCloning.deleteVoice(voiceId);
  } catch (err) {
    if (err instanceof SarvamAIError && err.statusCode === 404) {
      return;
    }
    throw err;
  }
}

voiceRouter.use(requireAuth);

voiceRouter.post(
  "/clone",
  rawWavParser,
  async (req: Request, res: Response): Promise<void> => {
    if (!isSarvamConfigured()) {
      res.status(500).json({ error: "SARVAM_API_KEY is not configured" });
      return;
    }

    const consentHeader = req.headers["x-voice-consent"];
    if (consentHeader !== "true") {
      res.status(400).json({
        error: "Voice cloning consent header (x-voice-consent: true) is required",
      });
      return;
    }

    const rawLanguage = req.headers["x-voice-language"];
    const languageCandidate =
      typeof rawLanguage === "string" && rawLanguage.trim().length > 0
        ? rawLanguage.trim()
        : "en-IN";
    const languageParsed = languageSchema.safeParse(languageCandidate);
    if (!languageParsed.success) {
      res.status(400).json({
        error: `Unsupported language: ${languageCandidate}`,
      });
      return;
    }
    const language: SupportedLanguage = languageParsed.data;

    if (!Buffer.isBuffer(req.body)) {
      res.status(400).json({
        error: "Request body must be a non-empty audio/wav buffer",
      });
      return;
    }

    const wavCheck = validateWavBuffer(req.body);
    if (!wavCheck.ok) {
      res.status(400).json({ error: wavCheck.error });
      return;
    }

    try {
      const user = await User.findById(req.userId);
      if (!user) {
        res.status(404).json({ error: "User not found" });
        return;
      }

      const previousVoiceId = user.voiceId;
      const audioBuffer = req.body;

      // Create the new voice before deleting the old one so a failed upload
      // never destroys the user's existing working voice.
      const created = await sarvam.voiceCloning.createVoice({
        file: {
          data: audioBuffer,
          filename: `voice-${user._id.toString()}.wav`,
          contentType: "audio/wav",
          contentLength: audioBuffer.length,
        },
        name: `future-me-${user._id.toString()}`,
        language,
      });

      const voiceId = created.data.voice_id;
      const referenceText = created.data.reference_text ?? null;

      user.voiceId = voiceId;
      await user.save();

      if (previousVoiceId && previousVoiceId !== voiceId) {
        try {
          await deleteSarvamVoiceIgnoringNotFound(previousVoiceId);
        } catch (cleanupErr) {
          console.error("Failed to delete previous cloned voice:", cleanupErr);
        }
      }

      res.status(201).json({
        voiceId,
        referenceText,
        durationSeconds: Number(wavCheck.durationSeconds.toFixed(1)),
      });
    } catch (err) {
      if (err instanceof SarvamAIError && err.statusCode === 403) {
        res.status(403).json({
          error: "Sarvam voice limit reached. Delete an existing cloned voice and try again.",
        });
        return;
      }
      sendSarvamError(res, err, "Failed to clone voice");
    }
  }
);

voiceRouter.post("/speak", async (req: Request, res: Response): Promise<void> => {
  if (!isSarvamConfigured()) {
    res.status(500).json({ error: "SARVAM_API_KEY is not configured" });
    return;
  }

  const parsed = speakSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: "Validation failed",
      details: parsed.error.issues.map((issue) => ({
        field: issue.path.join("."),
        message: issue.message,
      })),
    });
    return;
  }

  const { text, languageCode } = parsed.data;

  try {
    const user = await User.findById(req.userId);
    if (!user) {
      res.status(404).json({ error: "User not found" });
      return;
    }

    if (!user.voiceId) {
      res.status(400).json({
        error: "No cloned voice found. Record and clone your voice first.",
      });
      return;
    }

    const requestPayload: SarvamAI.VoiceCloningRequest = {
      voice_id: user.voiceId,
      text,
      ...(languageCode ? { language_code: languageCode } : {}),
    };

    const response = await sarvam.voiceCloning.convert(requestPayload);
    const audioBase64 = response.audio_b64 || response.audio;

    res.status(200).json({
      audioBase64,
      mimeType: "audio/wav",
    });
  } catch (err) {
    sendSarvamError(res, err, "Failed to synthesize speech");
  }
});

voiceRouter.delete("/", async (req: Request, res: Response): Promise<void> => {
  try {
    const user = await User.findById(req.userId);
    if (!user) {
      res.status(404).json({ error: "User not found" });
      return;
    }

    if (user.voiceId) {
      if (!isSarvamConfigured()) {
        res.status(500).json({ error: "SARVAM_API_KEY is not configured" });
        return;
      }
      await deleteSarvamVoiceIgnoringNotFound(user.voiceId);
      user.voiceId = null;
      await user.save();
    }

    res.status(200).json({ deleted: true });
  } catch (err) {
    sendSarvamError(res, err, "Failed to delete cloned voice");
  }
});

