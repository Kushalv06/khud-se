import { useEffect, useId, useRef, type MutableRefObject } from "react";
import type { AiMood, PcmPlayer } from "../lib/pcmPlayer";

interface LiveEnergyBarProps {
  mood: AiMood;
  progress: number;
  threshold: number;
  isAiSpeaking: boolean;
  isUserSpeaking: boolean;
  playerRef: MutableRefObject<PcmPlayer | null>;
  micAnalyserRef: MutableRefObject<AnalyserNode | null>;
}

interface Palette {
  c1: [number, number, number];
  c2: [number, number, number];
  c3: [number, number, number];
}

const MOOD_PALETTES: Record<AiMood, Palette> = {
  CALM: {
    c1: [52, 211, 153], // #34D399 jade
    c2: [13, 148, 136], // #0D9488 teal
    c3: [110, 231, 183], // #6EE7B7 mint highlight
  },
  SKEPTICAL: {
    c1: [96, 165, 250], // #60A5FA cobalt
    c2: [79, 70, 229], // #4F46E5 indigo
    c3: [147, 197, 253], // #93C5FD sky highlight
  },
  URGENT: {
    c1: [251, 113, 133], // #FB7185 rose
    c2: [225, 29, 72], // #E11D48 crimson
    c3: [253, 164, 175], // #FDA4AF coral highlight
  },
};

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function rgbStr(c: [number, number, number], a: number): string {
  return `rgba(${Math.round(c[0])}, ${Math.round(c[1])}, ${Math.round(
    c[2]
  )}, ${a})`;
}

export function LiveEnergyBar({
  mood,
  progress,
  threshold,
  isAiSpeaking,
  isUserSpeaking,
  playerRef,
  micAnalyserRef,
}: LiveEnergyBarProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const micBufferRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const reducedRedrawRef = useRef<(() => void) | null>(null);
  const stateRef = useRef({
    mood,
    progress,
    threshold,
    isAiSpeaking,
    isUserSpeaking,
    playerRef,
    micAnalyserRef,
  });
  stateRef.current = {
    mood,
    progress,
    threshold,
    isAiSpeaking,
    isUserSpeaking,
    playerRef,
    micAnalyserRef,
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;

    let rafId = 0;
    let lastTs = performance.now();
    let t = 0;
    let smoothProgress = Math.max(0, Math.min(1, stateRef.current.progress / 100));
    let smoothEnergy = 0;
    let c1: [number, number, number] = [...MOOD_PALETTES[stateRef.current.mood].c1];
    let c2: [number, number, number] = [...MOOD_PALETTES[stateRef.current.mood].c2];
    let c3: [number, number, number] = [...MOOD_PALETTES[stateRef.current.mood].c3];

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const nextW = Math.round(rect.width * dpr);
      const nextH = Math.round(rect.height * dpr);
      if (canvas.width !== nextW || canvas.height !== nextH) {
        canvas.width = nextW;
        canvas.height = nextH;
      }
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const render = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      if (!reducedMotion) {
        t += dt;
      }

      const s = stateRef.current;
      const targetPal = MOOD_PALETTES[s.mood];
      const colorRate = Math.min(1, dt * 4.2);
      for (let i = 0; i < 3; i += 1) {
        c1[i] = lerp(c1[i], targetPal.c1[i], colorRate);
        c2[i] = lerp(c2[i], targetPal.c2[i], colorRate);
        c3[i] = lerp(c3[i], targetPal.c3[i], colorRate);
      }

      const targetProgress = Math.max(0, Math.min(1, s.progress / 100));
      smoothProgress = lerp(smoothProgress, targetProgress, Math.min(1, dt * 3.8));

      // Read live audio amplitudes directly in RAF (0 React re-renders/sec).
      const aiLevel = s.playerRef.current?.getAudioLevel() ?? 0;
      let micLevel = 0;
      const analyser = s.micAnalyserRef.current;
      if (analyser) {
        if (
          !micBufferRef.current ||
          micBufferRef.current.length !== analyser.fftSize
        ) {
          micBufferRef.current = new Uint8Array(new ArrayBuffer(analyser.fftSize));
        }
        analyser.getByteTimeDomainData(micBufferRef.current);
        let sum = 0;
        const buf = micBufferRef.current;
        for (let i = 0; i < buf.length; i += 1) {
          const n = (buf[i] - 128) / 128;
          sum += n * n;
        }
        micLevel = Math.max(0, Math.min(1, Math.sqrt(sum / buf.length) * 3.6));
      }

      const activeEnergy = s.isAiSpeaking
        ? Math.max(aiLevel, 0.22)
        : s.isUserSpeaking
          ? Math.max(micLevel, 0.18)
          : Math.max(aiLevel, micLevel) * 0.45;
      smoothEnergy = lerp(smoothEnergy, activeEnergy, Math.min(1, dt * 11));

      const w = canvas.width;
      const h = canvas.height;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const padX = 10 * dpr;
      const trackW = Math.max(10, w - padX * 2);
      const midY = h / 2;

      ctx.clearRect(0, 0, w, h);

      // 1. Hairline full track (taut, razor-sharp baseline)
      const trackGrad = ctx.createLinearGradient(padX, midY, padX + trackW, midY);
      trackGrad.addColorStop(0, "rgba(255,255,255,0.06)");
      trackGrad.addColorStop(0.15, "rgba(255,255,255,0.16)");
      trackGrad.addColorStop(0.85, "rgba(255,255,255,0.16)");
      trackGrad.addColorStop(1, "rgba(255,255,255,0.06)");
      ctx.strokeStyle = trackGrad;
      ctx.lineWidth = 1.5 * dpr;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(padX, midY);
      ctx.lineTo(padX + trackW, midY);
      ctx.stroke();

      // 2. Live subtle voice ripple across the whole track while talking
      if (!reducedMotion && smoothEnergy > 0.03) {
        const waveAmp = (1.5 + smoothEnergy * 5.2) * dpr;
        ctx.save();
        ctx.beginPath();
        const steps = 72;
        for (let i = 0; i <= steps; i += 1) {
          const u = i / steps;
          const x = padX + u * trackW;
          const env = Math.sin(u * Math.PI);
          const y =
            midY +
            Math.sin(u * 15 - t * 9.5) * waveAmp * env * 0.65 +
            Math.sin(u * 29 + t * 13.0) * waveAmp * env * 0.35;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = rgbStr(c1, 0.22 + smoothEnergy * 0.32);
        ctx.lineWidth = 1.25 * dpr;
        ctx.stroke();
        ctx.restore();
      }

      // 3. Subtle threshold tick notch (no number, just a quiet horizon mark)
      const thresholdNorm = Math.max(0.05, Math.min(0.95, s.threshold / 100));
      const tx = padX + thresholdNorm * trackW;
      const reachedThreshold = smoothProgress >= thresholdNorm - 0.005;
      ctx.strokeStyle = reachedThreshold
        ? rgbStr(c3, 0.9)
        : "rgba(255,255,255,0.34)";
      ctx.lineWidth = 1.5 * dpr;
      ctx.beginPath();
      ctx.moveTo(tx, midY - 6 * dpr);
      ctx.lineTo(tx, midY + 6 * dpr);
      ctx.stroke();

      // 4. Filled sharp energy line matching the orb's live color
      const fillSpan = Math.max(
        (s.isAiSpeaking || s.isUserSpeaking ? 0.08 : 0.025) * trackW,
        smoothProgress * trackW
      );
      const fillEndX = Math.min(padX + trackW, padX + fillSpan);

      const lineGrad = ctx.createLinearGradient(padX, midY, fillEndX, midY);
      lineGrad.addColorStop(0, rgbStr(c2, 0.78));
      lineGrad.addColorStop(0.65, rgbStr(c1, 0.98));
      lineGrad.addColorStop(1, rgbStr(c3, 1));

      // Soft colored light bleed underneath the razor line
      ctx.save();
      ctx.strokeStyle = rgbStr(c1, 0.28 + smoothEnergy * 0.3);
      ctx.lineWidth = (5 + smoothEnergy * 4) * dpr;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(padX, midY);
      ctx.lineTo(fillEndX, midY);
      ctx.stroke();
      ctx.restore();

      // Razor-sharp core line (with crisp living pulse when speaking)
      ctx.save();
      ctx.strokeStyle = lineGrad;
      ctx.lineWidth = (2.2 + smoothEnergy * 1.1) * dpr;
      ctx.lineCap = "round";
      ctx.beginPath();
      if (!reducedMotion && smoothEnergy > 0.04) {
        const segs = 48;
        const fillAmp = (0.7 + smoothEnergy * 2.8) * dpr;
        for (let i = 0; i <= segs; i += 1) {
          const u = i / segs;
          const x = padX + u * (fillEndX - padX);
          const env = Math.sin(u * Math.PI);
          const y = midY + Math.sin(u * 16 - t * 11.2) * fillAmp * env;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
      } else {
        ctx.moveTo(padX, midY);
        ctx.lineTo(fillEndX, midY);
      }
      ctx.stroke();
      ctx.restore();

      // 5. Crisp glowing spark bead right at the active edge
      ctx.save();
      const beadR = (2.6 + smoothEnergy * 1.5) * dpr;
      const beadGlow = ctx.createRadialGradient(
        fillEndX,
        midY,
        0,
        fillEndX,
        midY,
        beadR * 3.2
      );
      beadGlow.addColorStop(0, rgbStr(c3, 0.85));
      beadGlow.addColorStop(0.45, rgbStr(c1, 0.35 + smoothEnergy * 0.25));
      beadGlow.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = beadGlow;
      ctx.beginPath();
      ctx.arc(fillEndX, midY, beadR * 3.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#FFFFFF";
      ctx.beginPath();
      ctx.arc(fillEndX, midY, beadR * 0.72, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      if (!reducedMotion) {
        rafId = window.requestAnimationFrame(render);
      }
    };

    reducedRedrawRef.current = reducedMotion
      ? () => {
          const targetPal = MOOD_PALETTES[stateRef.current.mood];
          c1 = [...targetPal.c1];
          c2 = [...targetPal.c2];
          c3 = [...targetPal.c3];
          smoothProgress = Math.max(
            0,
            Math.min(1, stateRef.current.progress / 100)
          );
          render(performance.now());
        }
      : null;

    rafId = window.requestAnimationFrame(render);
    return () => {
      reducedRedrawRef.current = null;
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, []);

  useEffect(() => {
    reducedRedrawRef.current?.();
  }, [mood, progress, threshold]);

  return (
    <canvas
      ref={canvasRef}
      className="block h-7 w-full"
      aria-label={`Live call resonance ${Math.round(progress)} percent`}
      role="img"
    />
  );
}

const BLOB_SHAPES = [
  // Organic soft pebble 1
  "M22 4.5C29.8 4.2 36.2 10.6 36.8 18.8C37.4 27 31.6 35.4 22.8 35.8C13.9 36.2 5.4 30.2 4.4 21.6C3.4 13 13.1 4.9 22 4.5Z",
  // Organic droplet pebble 2
  "M20.2 3.8C27.6 3.5 34.4 9.8 36 17.8C37.6 25.8 33.4 34.6 24.4 35.8C15.2 37 6.8 31.8 5 23.4C3.2 15 11.8 4.1 20.2 3.8Z",
  // Organic soft pebble 3
  "M21.4 4.2C29.4 4.8 36.8 11.4 36.4 20.2C36 28.8 29.6 35.8 20.4 36C11.4 36.2 4.2 29.2 4.2 20.4C4.2 11.6 12.6 3.5 21.4 4.2Z",
  // Organic soft pebble 4
  "M19.8 4.6C28.4 3.6 35.8 10.2 36.6 19.2C37.4 28.2 30.6 35.6 21.6 36C12.8 36.4 4.6 29.8 4.4 20.8C4.2 12 11.2 5.6 19.8 4.6Z",
] as const;

const MOOD_BLOB_COLORS: Record<
  AiMood,
  { top: string; bottom: string; rim: string; label: string }
> = {
  CALM: {
    top: "#6EE7B7",
    bottom: "#0D9488",
    rim: "rgba(167, 243, 208, 0.36)",
    label: "text-[#A7F3D0]",
  },
  SKEPTICAL: {
    top: "#93C5FD",
    bottom: "#4F46E5",
    rim: "rgba(191, 219, 254, 0.38)",
    label: "text-[#BFDBFE]",
  },
  URGENT: {
    top: "#FDA4AF",
    bottom: "#E11D48",
    rim: "rgba(254, 205, 211, 0.38)",
    label: "text-[#FECDD3]",
  },
};

interface LiquidBlobMeterProps {
  mood: AiMood;
  label: string;
  description: string;
  value: number;
  variant: 0 | 1 | 2 | 3;
}

export function LiquidBlobMeter({
  mood,
  label,
  description,
  value,
  variant,
}: LiquidBlobMeterProps) {
  const uid = useId().replace(/:/g, "");
  const clipId = `blob-clip-${uid}`;
  const gradId = `blob-grad-${uid}`;
  const path = BLOB_SHAPES[variant];
  const palette = MOOD_BLOB_COLORS[mood];
  const clamped = Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0;
  // 0% stays empty (y=38); any fill >= 1% rises visibly from y=31 up to y=2
  const liquidTopY = clamped <= 0 ? 38 : 31 - ((clamped - 1) / 99) * 29;
  const isStrong = clamped >= 70;
  const isStarted = clamped >= 1;

  return (
    <div
      className="flex flex-col items-center gap-1.5"
      title={description}
      aria-label={`${label}: ${clamped} percent`}
    >
      <div
        className="relative flex h-9 w-9 items-center justify-center transition-transform duration-500 ease-out"
        style={{
          transform: isStrong ? "scale(1.06)" : "scale(1)",
        }}
      >
        <svg
          viewBox="0 0 40 40"
          className="h-9 w-9 overflow-visible"
          aria-hidden="true"
        >
          <defs>
            <clipPath id={clipId}>
              <path d={path} />
            </clipPath>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={palette.top} />
              <stop offset="100%" stopColor={palette.bottom} />
            </linearGradient>
          </defs>

          {/* Subtle translucent empty shell */}
          <path d={path} fill="rgba(255,255,255,0.05)" />

          {/* Rising liquid fill matching the orb's mood palette */}
          <g clipPath={`url(#${clipId})`}>
            <g
              style={{
                transform: `translateY(${liquidTopY}px)`,
                transition: "transform 700ms cubic-bezier(0.22, 1, 0.36, 1)",
              }}
            >
              {/* Soft curved meniscus crest */}
              <path
                d="M0 1.5 Q10 -1.2 20 1.5 T40 1.5 L40 44 L0 44 Z"
                fill={`url(#${gradId})`}
                opacity={isStarted ? 0.94 : 0}
              />
              {/* Delicate bright shimmer along the liquid crest */}
              {clamped >= 1 && clamped < 98 && (
                <path
                  d="M2 1.8 Q12 -0.6 22 1.8 T38 1.8"
                  fill="none"
                  stroke="rgba(255,255,255,0.55)"
                  strokeWidth="1.2"
                />
              )}
            </g>
            {/* Tiny dewdrop specular highlight */}
            <ellipse
              cx="14.5"
              cy="12.5"
              rx="4.2"
              ry="2.2"
              transform="rotate(-32 14.5 12.5)"
              fill="rgba(255,255,255,0.28)"
            />
          </g>

          {/* Delicate rim stroke */}
          <path
            d={path}
            fill="none"
            stroke={isStrong ? palette.rim : "rgba(255,255,255,0.2)"}
            strokeWidth="1.15"
            className="transition-colors duration-500"
          />
        </svg>
      </div>

      <span
        className={`text-[11px] font-medium tracking-[0.01em] transition-colors duration-500 ${
          isStrong
            ? palette.label
            : isStarted
              ? "text-white/75"
              : "text-white/45"
        }`}
      >
        {label}
      </span>
    </div>
  );
}

const LIVE_BAR_WEIGHTS = [
  0.42, 0.72, 0.56, 0.92, 0.68, 1.0, 0.82, 0.96, 0.66, 0.88, 0.54, 0.76, 0.44,
  0.6,
] as const;

interface LiveVoiceBarsProps {
  mood: AiMood;
  isAiSpeaking: boolean;
  isUserSpeaking: boolean;
  micMuted?: boolean;
  playerRef: MutableRefObject<PcmPlayer | null>;
  micAnalyserRef: MutableRefObject<AnalyserNode | null>;
}

export function LiveVoiceBars({
  mood,
  isAiSpeaking,
  isUserSpeaking,
  micMuted = false,
  playerRef,
  micAnalyserRef,
}: LiveVoiceBarsProps) {
  const barRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const micBufferRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const stateRef = useRef({
    isAiSpeaking,
    isUserSpeaking,
    micMuted,
    playerRef,
    micAnalyserRef,
  });
  stateRef.current = {
    isAiSpeaking,
    isUserSpeaking,
    micMuted,
    playerRef,
    micAnalyserRef,
  };

  useEffect(() => {
    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;

    if (reducedMotion) {
      barRefs.current.forEach((el, idx) => {
        if (!el) return;
        const w = LIVE_BAR_WEIGHTS[idx] ?? 0.5;
        el.style.transform = `scaleY(${(0.24 + w * 0.25).toFixed(3)})`;
      });
      return;
    }

    let rafId = 0;
    let lastTs = performance.now();
    let t = 0;
    let smoothLevel = 0.08;

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      t += dt;

      const s = stateRef.current;
      const aiLevel = s.playerRef.current?.getAudioLevel() ?? 0;

      let micLevel = 0;
      const analyser = s.micAnalyserRef.current;
      if (analyser && !s.micMuted) {
        if (
          !micBufferRef.current ||
          micBufferRef.current.length !== analyser.fftSize
        ) {
          micBufferRef.current = new Uint8Array(
            new ArrayBuffer(analyser.fftSize)
          );
        }
        analyser.getByteTimeDomainData(micBufferRef.current);
        let sum = 0;
        const buf = micBufferRef.current;
        for (let i = 0; i < buf.length; i += 1) {
          const n = (buf[i] - 128) / 128;
          sum += n * n;
        }
        micLevel = Math.max(0, Math.min(1, Math.sqrt(sum / buf.length) * 3.8));
      }

      const rawTarget = s.micMuted
        ? 0.04
        : s.isUserSpeaking
          ? Math.max(micLevel, 0.34)
          : s.isAiSpeaking
            ? Math.max(aiLevel, 0.32)
            : Math.max(aiLevel, micLevel) * 0.35 + 0.08;

      smoothLevel += (rawTarget - smoothLevel) * Math.min(1, dt * 14);

      const active = (s.isAiSpeaking || s.isUserSpeaking) && !s.micMuted;
      for (let i = 0; i < LIVE_BAR_WEIGHTS.length; i += 1) {
        const el = barRefs.current[i];
        if (!el) continue;
        const weight = LIVE_BAR_WEIGHTS[i];
        const wave = active
          ? 0.5 +
            0.5 * Math.sin(t * 9.5 + i * 0.72) * 0.65 +
            0.35 * (0.5 + 0.5 * Math.cos(t * 14.2 - i * 1.15))
          : 0.5 + 0.5 * Math.sin(t * 2.2 + i * 0.5);
        const scale = Math.max(
          0.14,
          Math.min(1, 0.14 + smoothLevel * weight * (0.45 + wave * 0.85))
        );
        el.style.transform = `scaleY(${scale.toFixed(3)})`;
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  const barColorClass = micMuted
    ? "bg-white/20"
    : isUserSpeaking
      ? "bg-[#38BDF8]"
      : isAiSpeaking
        ? mood === "URGENT"
          ? "bg-[#FB7185]"
          : mood === "SKEPTICAL"
            ? "bg-[#60A5FA]"
            : "bg-[#34D399]"
        : mood === "URGENT"
          ? "bg-[#FB7185]/35"
          : mood === "SKEPTICAL"
            ? "bg-[#60A5FA]/35"
            : "bg-[#34D399]/35";

  return (
    <div
      className="flex h-9 items-center justify-center gap-1.5 sm:h-10 sm:gap-2"
      aria-hidden="true"
    >
      {LIVE_BAR_WEIGHTS.map((_, idx) => (
        <span
          key={idx}
          ref={(node) => {
            barRefs.current[idx] = node;
          }}
          style={{ transform: "scaleY(0.2)" }}
          className={`h-full w-1.5 origin-center rounded-full transition-colors duration-300 ${barColorClass}`}
        />
      ))}
    </div>
  );
}
