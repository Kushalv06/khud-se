class PcmProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Float32Array(2048);
    this.bufferIndex = 0;

    this.port.onmessage = (event) => {
      if (event.data === "flush") {
        this.flush();
      }
    };
  }

  flush() {
    if (this.bufferIndex === 0) {
      return;
    }

    const count = this.bufferIndex;
    const int16 = new Int16Array(count);

    for (let i = 0; i < count; i += 1) {
      const sample = Math.max(-1.0, Math.min(1.0, this.buffer[i]));
      const scaled = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
      int16[i] = Math.max(-32768, Math.min(32767, Math.round(scaled)));
    }

    this.port.postMessage(int16.buffer, [int16.buffer]);
    this.bufferIndex = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0]) {
      return true;
    }

    const channelCount = input.length;
    const frameCount = input[0].length;
    const bufferLength = this.buffer.length;

    for (let i = 0; i < frameCount; i += 1) {
      let sample = input[0][i];
      if (channelCount > 1 && input[1]) {
        let sum = sample;
        let used = 1;
        for (let ch = 1; ch < channelCount; ch += 1) {
          if (input[ch]) {
            sum += input[ch][i];
            used += 1;
          }
        }
        sample = sum / used;
      }

      this.buffer[this.bufferIndex] = sample;
      this.bufferIndex += 1;

      if (this.bufferIndex >= bufferLength) {
        this.flush();
      }
    }

    return true;
  }
}

registerProcessor("pcm-processor", PcmProcessor);
