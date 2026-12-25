const TARGET_SAMPLE_RATE = 16000;

export class Pcm16Downsampler {
  private readonly ratio: number;
  private position = 0;

  constructor(inputSampleRate: number) {
    this.ratio = inputSampleRate / TARGET_SAMPLE_RATE;
  }

  process(input: Int16Array): Int16Array {
    if (input.length === 0 || this.ratio === 1) {
      return input;
    }

    if (this.ratio < 1) {
      return input;
    }

    const estimatedLength = Math.floor((input.length - this.position) / this.ratio) + 1;
    if (estimatedLength <= 0) {
      this.position -= input.length;
      return new Int16Array(0);
    }

    const output = new Int16Array(estimatedLength);
    let outIndex = 0;

    while (this.position < input.length) {
      const idx = Math.floor(this.position);
      const nextIdx = Math.min(idx + 1, input.length - 1);
      const frac = this.position - idx;
      const sample = input[idx] + (input[nextIdx] - input[idx]) * frac;
      output[outIndex] = Math.max(-32768, Math.min(32767, Math.round(sample)));
      outIndex += 1;
      this.position += this.ratio;
    }

    this.position -= input.length;
    return outIndex === output.length ? output : output.subarray(0, outIndex);
  }
}

