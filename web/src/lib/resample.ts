const TARGET_SAMPLE_RATE = 16000;

export class Pcm16Downsampler {
  private readonly ratio: number;
  private position = 0;
  private carry: number[] = [];

  constructor(inputSampleRate: number) {
    this.ratio = inputSampleRate / TARGET_SAMPLE_RATE;
  }

  process(input: Int16Array): Int16Array {
    if (input.length === 0 || this.ratio === 1) {
      return input;
    }

    const totalLength = this.carry.length + input.length;
    const combined = new Float32Array(totalLength);
    for (let i = 0; i < this.carry.length; i += 1) {
      combined[i] = this.carry[i];
    }
    for (let i = 0; i < input.length; i += 1) {
      combined[this.carry.length + i] = input[i];
    }

    // Linearly upsample lower-rate mics (e.g. 8 kHz / 11.025 kHz Bluetooth SCO/HFP)
    // so Sarvam STT configured for 16 kHz receives accurate 1x-speed audio.
    if (this.ratio < 1) {
      if (totalLength < 2) {
        this.carry = Array.from(combined);
        return new Int16Array(0);
      }

      const maxOutputs = Math.floor((totalLength - 1 - this.position) / this.ratio) + 1;
      if (maxOutputs <= 0) {
        this.carry = Array.from(combined);
        return new Int16Array(0);
      }

      const output = new Int16Array(maxOutputs);
      let outIndex = 0;
      let cursor = this.position;

      while (cursor <= totalLength - 1 && outIndex < maxOutputs) {
        const leftIdx = Math.floor(cursor);
        const rightIdx = Math.min(leftIdx + 1, totalLength - 1);
        const frac = cursor - leftIdx;
        const sample = combined[leftIdx] * (1 - frac) + combined[rightIdx] * frac;
        output[outIndex] = Math.max(-32768, Math.min(32767, Math.round(sample)));
        outIndex += 1;
        cursor += this.ratio;
      }

      const consumed = Math.min(Math.floor(cursor), totalLength - 1);
      this.position = cursor - consumed;
      this.carry = Array.from(combined.subarray(consumed));
      return outIndex === output.length ? output : output.subarray(0, outIndex);
    }

    const maxOutputs = Math.floor((totalLength - this.position) / this.ratio);
    if (maxOutputs <= 0) {
      this.carry = Array.from(combined);
      return new Int16Array(0);
    }

    const output = new Int16Array(maxOutputs);
    let outIndex = 0;
    let cursor = this.position;

    // Boxcar anti-aliasing average over each downsampling window [cursor, cursor + ratio).
    while (cursor + this.ratio <= totalLength && outIndex < maxOutputs) {
      const windowStart = cursor;
      const windowEnd = cursor + this.ratio;
      const firstIdx = Math.floor(windowStart);
      const lastIdx = Math.min(Math.ceil(windowEnd) - 1, totalLength - 1);

      let weightedSum = 0;
      let totalWeight = 0;

      for (let i = firstIdx; i <= lastIdx; i += 1) {
        const segStart = Math.max(i, windowStart);
        const segEnd = Math.min(i + 1, windowEnd);
        const weight = segEnd - segStart;
        if (weight > 0) {
          weightedSum += combined[i] * weight;
          totalWeight += weight;
        }
      }

      const avg = totalWeight > 0 ? weightedSum / totalWeight : combined[firstIdx];
      output[outIndex] = Math.max(-32768, Math.min(32767, Math.round(avg)));
      outIndex += 1;
      cursor += this.ratio;
    }

    const consumed = Math.floor(cursor);
    this.position = cursor - consumed;
    this.carry =
      consumed < totalLength ? Array.from(combined.subarray(consumed)) : [];

    return outIndex === output.length ? output : output.subarray(0, outIndex);
  }
}
