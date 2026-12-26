export type AiMood = "CALM" | "SKEPTICAL" | "URGENT";

export interface TurnPlaybackSnapshot {
  turnId: number | null;
  started: boolean;
  elapsedSeconds: number;
  bufferedSeconds: number;
  scheduledSeconds: number;
  isPlaying: boolean;
}

const MOOD_GAIN: Record<AiMood, number> = {
  CALM: 1.0,
  SKEPTICAL: 1.08,
  URGENT: 1.2,
};

const PRE_ROLL_SECONDS = 0.12;
const PRE_ROLL_SAFETY_MS = 150;

interface QueuedPcmChunk {
  floatSamples: Float32Array<ArrayBuffer>;
  sampleRate: number;
  duration: number;
}

export class PcmPlayer {
  private readonly audioCtx: AudioContext;
  private readonly compressor: DynamicsCompressorNode;
  private readonly analyser: AnalyserNode;
  private readonly timeDomainData: Uint8Array<ArrayBuffer>;
  private readonly activeSources = new Set<AudioBufferSourceNode>();
  private turnGain: GainNode | null = null;
  private baseGain = MOOD_GAIN.CALM;
  private nextStartTime = 0;
  private carryByte: number | null = null;
  private preRollQueue: QueuedPcmChunk[] = [];
  private preRollDuration = 0;
  private preRollTimer: number | null = null;
  private turnPlaybackStarted = false;
  private activeTurnId: number | null = null;
  private turnBufferedSeconds = 0;
  private turnScheduledSeconds = 0;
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

    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.65;

    compressor.connect(analyser);
    analyser.connect(audioCtx.destination);
    this.compressor = compressor;
    this.analyser = analyser;
    this.timeDomainData = new Uint8Array(new ArrayBuffer(analyser.fftSize));
  }

  getAudioLevel(): number {
    if (this.audioCtx.state !== "running" || this.activeSources.size === 0) {
      return 0;
    }
    this.analyser.getByteTimeDomainData(this.timeDomainData);
    let sumSquares = 0;
    const len = this.timeDomainData.length;
    for (let i = 0; i < len; i += 1) {
      const normalized = (this.timeDomainData[i] - 128) / 128;
      sumSquares += normalized * normalized;
    }
    const rms = Math.sqrt(sumSquares / len);
    return Math.max(0, Math.min(1, rms * 2.8));
  }

  private getOrCreateTurnGain(): GainNode {
    if (!this.turnGain) {
      const gain = this.audioCtx.createGain();
      gain.gain.value = this.baseGain;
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

  private clearPreRollTimer(): void {
    if (this.preRollTimer !== null) {
      window.clearTimeout(this.preRollTimer);
      this.preRollTimer = null;
    }
  }

  private scheduleChunk(chunk: QueuedPcmChunk): void {
    if (this.audioCtx.state === "closed") {
      return;
    }

    const buffer = this.audioCtx.createBuffer(
      1,
      chunk.floatSamples.length,
      chunk.sampleRate
    );
    buffer.copyToChannel(chunk.floatSamples, 0);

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
      if (this.activeSources.size === 0 && this.preRollQueue.length === 0) {
        // Keep turnPlaybackStarted true within the same turn so a brief jitter
        // hiccup never forces the next chunk back into the 120ms pre-roll.
        this.onPlayingChange?.(false);
      }
    };

    const now = this.audioCtx.currentTime;
    const startAt = this.nextStartTime > now ? this.nextStartTime : now + 0.04;
    source.start(startAt);
    this.nextStartTime = startAt + buffer.duration;
    this.turnScheduledSeconds += buffer.duration;
  }

  startTurn(turnId: number): void {
    if (this.activeTurnId === turnId) {
      return;
    }
    this.activeTurnId = turnId;
    this.turnPlaybackStarted = false;
    this.nextStartTime = 0;
    this.carryByte = null;
    this.turnBufferedSeconds = 0;
    this.turnScheduledSeconds = 0;
  }

  getTurnPlaybackSnapshot(): TurnPlaybackSnapshot {
    if (this.audioCtx.state === "closed" || this.activeTurnId === null) {
      return {
        turnId: null,
        started: false,
        elapsedSeconds: 0,
        bufferedSeconds: 0,
        scheduledSeconds: 0,
        isPlaying: false,
      };
    }

    const activePlaying = this.activeSources.size > 0;
    let elapsedSeconds = 0;
    if (this.turnPlaybackStarted) {
      if (activePlaying) {
        const remaining = Math.max(0, this.nextStartTime - this.audioCtx.currentTime);
        elapsedSeconds = Math.max(0, this.turnScheduledSeconds - remaining);
      } else {
        elapsedSeconds = this.turnScheduledSeconds;
      }
    }

    return {
      turnId: this.activeTurnId,
      started: this.turnPlaybackStarted,
      elapsedSeconds,
      bufferedSeconds: this.turnBufferedSeconds,
      scheduledSeconds: this.turnScheduledSeconds,
      isPlaying: activePlaying || this.preRollQueue.length > 0,
    };
  }

  flushPreRoll(): void {
    this.clearPreRollTimer();
    if (this.preRollQueue.length === 0) {
      return;
    }

    this.turnPlaybackStarted = true;
    const queued = this.preRollQueue;
    this.preRollQueue = [];
    this.preRollDuration = 0;

    for (const chunk of queued) {
      this.scheduleChunk(chunk);
    }
  }

  setMood(mood: AiMood): void {
    this.baseGain = MOOD_GAIN[mood];
    this.rampCurrentGain(this.baseGain, 0.04);
  }

  enqueueBase64Pcm16(base64: string, sampleRate = 24000): void {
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
    const floatSamples = new Float32Array(new ArrayBuffer(sampleCount * 4));
    for (let i = 0; i < sampleCount; i += 1) {
      floatSamples[i] = view.getInt16(i * 2, true) / 32768;
    }

    const chunk: QueuedPcmChunk = {
      floatSamples,
      sampleRate,
      duration: sampleCount / sampleRate,
    };
    this.turnBufferedSeconds += chunk.duration;

    if (this.turnPlaybackStarted) {
      this.scheduleChunk(chunk);
      return;
    }

    this.preRollQueue.push(chunk);
    this.preRollDuration += chunk.duration;

    if (this.preRollDuration >= PRE_ROLL_SECONDS) {
      this.flushPreRoll();
    } else if (this.preRollTimer === null) {
      // Safety flush ensures short utterances (< 120ms) never stay trapped in pre-roll.
      this.preRollTimer = window.setTimeout(() => {
        this.flushPreRoll();
      }, PRE_ROLL_SAFETY_MS);
    }
  }

  isPlaying(): boolean {
    return this.activeSources.size > 0 || this.preRollQueue.length > 0;
  }

  stopImmediately(): void {
    const wasPlaying = this.activeSources.size > 0 || this.preRollQueue.length > 0;
    const sourcesToStop = Array.from(this.activeSources);
    const fadingGain = this.turnGain;

    this.clearPreRollTimer();
    this.preRollQueue = [];
    this.preRollDuration = 0;
    this.turnPlaybackStarted = false;
    this.activeTurnId = null;
    this.turnBufferedSeconds = 0;
    this.turnScheduledSeconds = 0;
    this.activeSources.clear();
    this.turnGain = null;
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
      // Clean 18ms fade-out prevents both pops and harsh abrupt cutoffs on barge-in.
      const now = this.audioCtx.currentTime;
      const stopAt = now + 0.022;
      fadingGain.gain.cancelScheduledValues(now);
      fadingGain.gain.setValueAtTime(fadingGain.gain.value, now);
      fadingGain.gain.linearRampToValueAtTime(0.0001, now + 0.018);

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
      }, 45);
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
