class PcmProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Float32Array(2048);
    this.bufferIndex = 0;
    this.frameSamples = new Float32Array(128);

    // Opt-in near-field gate (default off so Voice Studio & Goal Dictate stay untouched).
    this.gateEnabled = false;
    this.muted = false;
    this.mode = "normal";
    this.noiseFloor = 0.004;
    this.gateOpen = false;
    this.hangoverLeft = 0;
    this.currentGain = 0.0;

    this.port.onmessage = (event) => {
      if (event.data === "flush") {
        this.flush();
        return;
      }
      if (
        event.data &&
        typeof event.data === "object" &&
        event.data.type === "config"
      ) {
        if (typeof event.data.gateEnabled === "boolean") {
          this.gateEnabled = event.data.gateEnabled;
        }
        if (typeof event.data.muted === "boolean") {
          this.muted = event.data.muted;
          if (this.muted) {
            this.gateOpen = false;
            this.hangoverLeft = 0;
            this.currentGain = 0.0;
          }
        }
        if (event.data.mode === "normal" || event.data.mode === "noisy") {
          this.mode = event.data.mode;
        }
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

    if (this.muted) {
      for (let i = 0; i < frameCount; i += 1) {
        this.buffer[this.bufferIndex] = 0;
        this.bufferIndex += 1;

        if (this.bufferIndex >= bufferLength) {
          this.flush();
        }
      }
      return true;
    }

    if (this.frameSamples.length < frameCount) {
      this.frameSamples = new Float32Array(frameCount);
    }

    let sumSquares = 0;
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
      this.frameSamples[i] = sample;
      sumSquares += sample * sample;
    }

    let gain = 1.0;
    if (this.gateEnabled && frameCount > 0) {
      const rms = Math.sqrt(sumSquares / frameCount);
      const isNoisy = this.mode === "noisy";
      const minOpenRms = isNoisy ? 0.035 : 0.015;
      const floorMultiplier = isNoisy ? 3.2 : 2.6;
      const hangoverMs = isNoisy ? 300 : 360;

      // Scale block counts and smoothing by actual AudioContext sampleRate
      // so 48 kHz devices get the same wall-clock hangover as 16 kHz devices.
      const sr = typeof sampleRate === "number" && sampleRate > 0 ? sampleRate : 16000;
      const blockMs = (frameCount / sr) * 1000;
      const hangoverFrames = Math.max(1, Math.round(hangoverMs / blockMs));
      const openThreshold = Math.max(minOpenRms, this.noiseFloor * floorMultiplier);

      if (rms >= openThreshold) {
        this.gateOpen = true;
        this.hangoverLeft = hangoverFrames;
      } else if (this.hangoverLeft > 0) {
        this.hangoverLeft -= 1;
      } else {
        this.gateOpen = false;
        const adaptAlpha = 1 - Math.pow(0.985, blockMs / 8);
        const nextFloor =
          this.noiseFloor * (1 - adaptAlpha) + rms * adaptAlpha;
        this.noiseFloor = Math.max(0.002, Math.min(0.025, nextFloor));
      }

      const targetGain = this.gateOpen ? 1.0 : 0.0;
      const baseCoeff = targetGain > this.currentGain ? 0.45 : 0.15;
      const smoothCoeff = 1 - Math.pow(1 - baseCoeff, blockMs / 8);
      this.currentGain += (targetGain - this.currentGain) * smoothCoeff;
      if (this.currentGain < 0.0001) {
        this.currentGain = 0.0;
      } else if (this.currentGain > 0.9999) {
        this.currentGain = 1.0;
      }
      gain = this.currentGain;
    }

    for (let i = 0; i < frameCount; i += 1) {
      this.buffer[this.bufferIndex] = this.frameSamples[i] * gain;
      this.bufferIndex += 1;

      if (this.bufferIndex >= bufferLength) {
        this.flush();
      }
    }

    return true;
  }
}

registerProcessor("pcm-processor", PcmProcessor);
