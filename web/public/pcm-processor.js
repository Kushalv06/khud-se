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
      int16[i] = sample * 0x7fff;
    }

    this.port.postMessage(int16.buffer, [int16.buffer]);
    this.bufferIndex = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0]) {
      return true;
    }

    const channel = input[0];
    const bufferLength = this.buffer.length;

    for (let i = 0; i < channel.length; i += 1) {
      this.buffer[this.bufferIndex] = channel[i];
      this.bufferIndex += 1;

      if (this.bufferIndex >= bufferLength) {
        this.flush();
      }
    }

    return true;
  }
}

registerProcessor("pcm-processor", PcmProcessor);

