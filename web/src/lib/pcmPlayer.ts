export type AiMood = "CALM" | "SKEPTICAL" | "URGENT";

const MOOD_GAIN: Record<AiMood, number> = {
  CALM: 1.0,
  SKEPTICAL: 1.08,
  URGENT: 1.2,
};

const DUCK_GAIN = 0.15;

export class PcmPlayer {
  private readonly audioCtx: AudioContext;
  private readonly compressor: DynamicsCompressorNode;
  private readonly activeSources = new Set<AudioBufferSourceNode>();
  private turnGain: GainNode | null = null;
  private baseGain = MOOD_GAIN.CALM;
  private isDucked = false;
  private nextStartTime = 0;
  private carryByte: number | null = null;
  private readonly onPlayingChange?: (isPlaying: boolean) => void;

  constructor(
    audioCtx: AudioContext,
    onPlayingChange?: (isPlaying: boolean) => void
  ) {
    this.audioCtx = audioCtx;
    this.onPlayingChange = onPlayingChange;

    // DynamicsCompressor prevents clipping/harshness when URGENT gain boosts voice.
    const compressor = audioCtx.createDynamicsCompressor();
    compressor.threshold.value = -16;
    compressor.knee.value = 18;
    compressor.ratio.value = 6;
    compressor.attack.value = 0.005;
    compressor.release.value = 0.12;
    compressor.connect(audioCtx.destination);
    this.compressor = compressor;
  }

  private getOrCreateTurnGain(): GainNode {
    if (!this.turnGain) {
      const gain = this.audioCtx.createGain();
      gain.gain.value = this.isDucked ? DUCK_GAIN : this.baseGain;
      gain.connect(this.compressor);
      this.turnGain = gain;
    }
    return this.turnGain;
  }

  private rampCurrentGain(target: number, durationSeconds: number): void {
    if (!this.turnGain || this.audioCtx.state === "closed") {
      return;
    }
    const now = this.audioCtx.currentTime;
    const param = this.turnGain.gain;
    param.cancelScheduledValues(now);
    param.setValueAtTime(param.value, now);
    param.linearRampToValueAtTime(target, now + durationSeconds);
  }

  setMood(mood: AiMood): void {
    this.baseGain = MOOD_GAIN[mood];
    if (!this.isDucked) {
      this.rampCurrentGain(this.baseGain, 0.04);
    }
  }

  setDucked(ducked: boolean): void {
    if (this.isDucked === ducked) {
      return;
    }
    this.isDucked = ducked;
    this.rampCurrentGain(ducked ? DUCK_GAIN : this.baseGain, 0.035);
  }

  enqueueBase64Pcm16(base64: string, sampleRate = 22050): void {
    if (this.audioCtx.state === "closed" || base64.length === 0) {
      return;
    }

    const binary = atob(base64);
    const hasCarry = this.carryByte !== null;
    const totalBytes = binary.length + (hasCarry ? 1 : 0);
    const usableBytes = totalBytes - (totalBytes % 2);

    if (usableBytes === 0) {
      if (binary.length === 1) {
        this.carryByte = binary.charCodeAt(0);
      }
      return;
    }

    const pcmBytes = new Uint8Array(usableBytes);
    let writeOffset = 0;
    if (this.carryByte !== null) {
      pcmBytes[0] = this.carryByte;
      writeOffset = 1;
      this.carryByte = null;
    }

    const copyCount = usableBytes - writeOffset;
    for (let i = 0; i < copyCount; i += 1) {
      pcmBytes[writeOffset + i] = binary.charCodeAt(i);
    }

    if (totalBytes % 2 === 1) {
      this.carryByte = binary.charCodeAt(binary.length - 1);
    }

    const sampleCount = usableBytes / 2;
    const view = new DataView(pcmBytes.buffer);
    const floatSamples = new Float32Array(sampleCount);
    for (let i = 0; i < sampleCount; i += 1) {
      floatSamples[i] = view.getInt16(i * 2, true) / 32768;
    }

    const buffer = this.audioCtx.createBuffer(1, sampleCount, sampleRate);
    buffer.copyToChannel(floatSamples, 0);

    const source = this.audioCtx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.getOrCreateTurnGain());

    const wasEmpty = this.activeSources.size === 0;
    this.activeSources.add(source);
    if (wasEmpty) {
      this.onPlayingChange?.(true);
    }

    source.onended = () => {
      source.disconnect();
      this.activeSources.delete(source);
      if (this.activeSources.size === 0) {
        this.onPlayingChange?.(false);
      }
    };

    const now = this.audioCtx.currentTime;
    const startAt = this.nextStartTime > now ? this.nextStartTime : now + 0.02;
    source.start(startAt);
    this.nextStartTime = startAt + buffer.duration;
  }

  isPlaying(): boolean {
    return this.activeSources.size > 0;
  }

  stopImmediately(): void {
    const wasPlaying = this.activeSources.size > 0;
    const sourcesToStop = Array.from(this.activeSources);
    const fadingGain = this.turnGain;

    this.activeSources.clear();
    this.turnGain = null;
    this.isDucked = false;
    this.nextStartTime = 0;
    this.carryByte = null;

    if (wasPlaying) {
      this.onPlayingChange?.(false);
    }

    if (sourcesToStop.length === 0) {
      fadingGain?.disconnect();
      return;
    }

    if (fadingGain && this.audioCtx.state !== "closed") {
      // Short 8ms fade-out prevents audible speaker pops when cutting audio mid-wave.
      const now = this.audioCtx.currentTime;
      const stopAt = now + 0.01;
      fadingGain.gain.cancelScheduledValues(now);
      fadingGain.gain.setValueAtTime(fadingGain.gain.value, now);
      fadingGain.gain.linearRampToValueAtTime(0.0001, now + 0.008);

      for (const source of sourcesToStop) {
        source.onended = null;
        try {
          source.stop(stopAt);
        } catch {
          // Ignore nodes that have already finished.
        }
      }

      window.setTimeout(() => {
        for (const source of sourcesToStop) {
          source.disconnect();
        }
        fadingGain.disconnect();
      }, 25);
      return;
    }

    for (const source of sourcesToStop) {
      source.onended = null;
      try {
        source.stop();
      } catch {
        // Ignore nodes that have already finished.
      }
      source.disconnect();
    }
    fadingGain?.disconnect();
  }
}
