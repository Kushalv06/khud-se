function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i += 1) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

export interface AudioQualityReport {
  durationSeconds: number;
  rms: number;
  peak: number;
  clippingPercent: number;
  warnings: string[];
}

export interface TrimNormalizeResult {
  chunks: Int16Array[];
  trimmedSeconds: number;
  gainApplied: number;
}

export function trimAndNormalizePcm16(
  chunks: Int16Array[],
  sampleRate: number
): TrimNormalizeResult {
  let totalSamples = 0;
  for (const chunk of chunks) {
    totalSamples += chunk.length;
  }
  if (totalSamples === 0 || sampleRate <= 0) {
    return { chunks, trimmedSeconds: 0, gainApplied: 1 };
  }

  const combined = new Int16Array(totalSamples);
  let writeOffset = 0;
  let peak = 0;
  for (const chunk of chunks) {
    combined.set(chunk, writeOffset);
    for (let i = 0; i < chunk.length; i += 1) {
      const abs = Math.abs(chunk[i]);
      if (abs > peak) {
        peak = abs;
      }
    }
    writeOffset += chunk.length;
  }

  // Silence threshold tracks both absolute noise floor and 5% of peak.
  const threshold = Math.max(Math.round(0.012 * 32768), Math.round(peak * 0.05));
  let firstSpeech = -1;
  let lastSpeech = -1;
  for (let i = 0; i < totalSamples; i += 1) {
    if (Math.abs(combined[i]) >= threshold) {
      firstSpeech = i;
      break;
    }
  }
  for (let i = totalSamples - 1; i >= 0; i -= 1) {
    if (Math.abs(combined[i]) >= threshold) {
      lastSpeech = i;
      break;
    }
  }

  if (firstSpeech === -1 || lastSpeech <= firstSpeech) {
    return { chunks: [combined], trimmedSeconds: 0, gainApplied: 1 };
  }

  // Keep 150ms of natural padding around speech boundaries.
  const padSamples = Math.round(sampleRate * 0.15);
  const start = Math.max(0, firstSpeech - padSamples);
  const end = Math.min(totalSamples, lastSpeech + padSamples + 1);
  const trimmed = combined.slice(start, end);
  const trimmedSeconds = (totalSamples - trimmed.length) / sampleRate;

  // Peak-normalize to -1.5 dBFS (0.84), capping boost at 4x to avoid amplifying room hiss.
  const targetPeak = Math.round(0.84 * 32767);
  let trimmedPeak = 0;
  for (let i = 0; i < trimmed.length; i += 1) {
    const abs = Math.abs(trimmed[i]);
    if (abs > trimmedPeak) {
      trimmedPeak = abs;
    }
  }

  let gainApplied = 1;
  if (trimmedPeak > 0) {
    const rawGain = targetPeak / trimmedPeak;
    gainApplied = Math.max(0.5, Math.min(4.0, rawGain));
    if (Math.abs(gainApplied - 1) > 0.05) {
      for (let i = 0; i < trimmed.length; i += 1) {
        trimmed[i] = Math.max(
          -32768,
          Math.min(32767, Math.round(trimmed[i] * gainApplied))
        );
      }
    } else {
      gainApplied = 1;
    }
  }

  return {
    chunks: [trimmed],
    trimmedSeconds: Number(Math.max(0, trimmedSeconds).toFixed(2)),
    gainApplied: Number(gainApplied.toFixed(2)),
  };
}

export function analyzePcm16Quality(
  chunks: Int16Array[],
  sampleRate: number
): AudioQualityReport {
  let totalSamples = 0;
  let sumSquares = 0;
  let peak = 0;
  let clipped = 0;

  for (const chunk of chunks) {
    totalSamples += chunk.length;
    for (let i = 0; i < chunk.length; i += 1) {
      const normalized = chunk[i] / 32768;
      const abs = Math.abs(normalized);
      sumSquares += normalized * normalized;
      if (abs > peak) {
        peak = abs;
      }
      if (abs >= 0.99) {
        clipped += 1;
      }
    }
  }

  const durationSeconds = sampleRate > 0 ? totalSamples / sampleRate : 0;
  const rms = totalSamples > 0 ? Math.sqrt(sumSquares / totalSamples) : 0;
  const clippingPercent = totalSamples > 0 ? (clipped / totalSamples) * 100 : 0;

  const warnings: string[] = [];
  if (durationSeconds < 3) {
    warnings.push("Recording is under 3 seconds. Aim for 10 to 15 seconds.");
  }
  if (rms < 0.015) {
    warnings.push("Audio sounds very quiet. Move closer to your mic and re-record.");
  }
  if (clippingPercent >= 1) {
    warnings.push("Audio is clipping. Lower mic input volume slightly.");
  }

  return {
    durationSeconds,
    rms,
    peak,
    clippingPercent,
    warnings,
  };
}

export function encodeWavFromPcm16(
  chunks: Int16Array[],
  sampleRate: number
): Blob {
  let totalSamples = 0;
  for (const chunk of chunks) {
    totalSamples += chunk.length;
  }

  const numChannels = 1;
  const bitsPerSample = 16;
  const bytesPerSample = bitsPerSample / 8;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = totalSamples * bytesPerSample;
  const headerSize = 44;

  const buffer = new ArrayBuffer(headerSize + dataSize);
  const view = new DataView(buffer);

  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(view, 8, "WAVE");
  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(view, 36, "data");
  view.setUint32(40, dataSize, true);

  let offset = headerSize;
  for (const chunk of chunks) {
    for (let i = 0; i < chunk.length; i += 1) {
      view.setInt16(offset, chunk[i], true);
      offset += 2;
    }
  }

  return new Blob([buffer], { type: "audio/wav" });
}
