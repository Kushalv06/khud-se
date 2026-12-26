export interface WavValidationResult {
  ok: true;
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  durationSeconds: number;
}

export interface WavValidationError {
  ok: false;
  error: string;
}

export interface WavValidationOptions {
  minSeconds?: number;
  maxSeconds?: number;
}

export function validateWavBuffer(
  buffer: Buffer,
  options: WavValidationOptions = {}
): WavValidationResult | WavValidationError {
  const minSeconds = options.minSeconds ?? 3;
  const maxSeconds = options.maxSeconds ?? 60;

  if (buffer.length < 44) {
    return {
      ok: false,
      error: "Request body is too small to be a valid WAV file",
    };
  }

  const riff = buffer.toString("ascii", 0, 4);
  const wave = buffer.toString("ascii", 8, 12);
  if (riff !== "RIFF" || wave !== "WAVE") {
    return {
      ok: false,
      error: "Invalid WAV container (missing RIFF/WAVE header)",
    };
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
  if (durationSeconds < minSeconds) {
    return {
      ok: false,
      error: `Audio clip is too short (${durationSeconds.toFixed(1)}s). Record at least ${minSeconds} seconds.`,
    };
  }
  if (durationSeconds > maxSeconds) {
    return {
      ok: false,
      error: `Audio clip is too long (${durationSeconds.toFixed(1)}s). Keep it under ${maxSeconds} seconds.`,
    };
  }

  return { ok: true, sampleRate, channels, bitsPerSample, durationSeconds };
}

