export class PcmPlayer {
  private readonly audioCtx: AudioContext;
  private readonly activeSources = new Set<AudioBufferSourceNode>();
  private nextStartTime = 0;
  private carryByte: number | null = null;
  private readonly onPlayingChange?: (isPlaying: boolean) => void;

  constructor(
    audioCtx: AudioContext,
    onPlayingChange?: (isPlaying: boolean) => void
  ) {
    this.audioCtx = audioCtx;
    this.onPlayingChange = onPlayingChange;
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
    source.connect(this.audioCtx.destination);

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
    for (const source of this.activeSources) {
      source.onended = null;
      try {
        source.stop();
      } catch {
        // Ignore nodes that have already finished.
      }
      source.disconnect();
    }
    this.activeSources.clear();
    this.nextStartTime = 0;
    this.carryByte = null;

    if (wasPlaying) {
      this.onPlayingChange?.(false);
    }
  }
}

