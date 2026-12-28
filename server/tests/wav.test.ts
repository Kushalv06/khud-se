import test from "node:test";
import assert from "node:assert/strict";
import { validateWavBuffer } from "../src/lib/wav";

function makePcmWav(opts: {
  sampleRate?: number;
  channels?: number;
  bitsPerSample?: number;
  durationSeconds?: number;
  audioFormat?: number;
}): Buffer {
  const sampleRate = opts.sampleRate ?? 16000;
  const channels = opts.channels ?? 1;
  const bitsPerSample = opts.bitsPerSample ?? 16;
  const durationSeconds = opts.durationSeconds ?? 5;
  const audioFormat = opts.audioFormat ?? 1;
  const blockAlign = channels * (bitsPerSample / 8);
  const byteRate = sampleRate * blockAlign;
  const numSamples = Math.round(sampleRate * durationSeconds);
  const dataSize = numSamples * blockAlign;

  const buf = Buffer.alloc(44 + dataSize);
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8, "ascii");
  buf.write("fmt ", 12, "ascii");
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(audioFormat, 20);
  buf.writeUInt16LE(channels, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(byteRate, 28);
  buf.writeUInt16LE(blockAlign, 32);
  buf.writeUInt16LE(bitsPerSample, 34);
  buf.write("data", 36, "ascii");
  buf.writeUInt32LE(dataSize, 40);
  return buf;
}

test("accepts valid 16-bit mono PCM WAV", () => {
  const wav = makePcmWav({ sampleRate: 16000, durationSeconds: 5 });
  const res = validateWavBuffer(wav);
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.sampleRate, 16000);
    assert.equal(res.channels, 1);
    assert.equal(res.bitsPerSample, 16);
    assert.equal(Math.round(res.durationSeconds), 5);
  }
});

test("rejects buffer smaller than 44 bytes", () => {
  const res = validateWavBuffer(Buffer.alloc(20));
  assert.equal(res.ok, false);
});

test("rejects non-RIFF/WAVE header", () => {
  const wav = makePcmWav({ durationSeconds: 5 });
  wav.write("NOPE", 0, "ascii");
  const res = validateWavBuffer(wav);
  assert.equal(res.ok, false);
});

test("rejects non-PCM audio format", () => {
  const wav = makePcmWav({ audioFormat: 3, durationSeconds: 5 });
  const res = validateWavBuffer(wav);
  assert.equal(res.ok, false);
});

test("rejects duration below minSeconds", () => {
  const wav = makePcmWav({ durationSeconds: 2 });
  const res = validateWavBuffer(wav, { minSeconds: 3, maxSeconds: 60 });
  assert.equal(res.ok, false);
});

test("rejects duration above maxSeconds", () => {
  const wav = makePcmWav({ durationSeconds: 12 });
  const res = validateWavBuffer(wav, { minSeconds: 3, maxSeconds: 10 });
  assert.equal(res.ok, false);
});

