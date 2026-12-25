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
