import { useEffect, useRef, type MutableRefObject } from "react";
import type { AiMood, PcmPlayer } from "../lib/pcmPlayer";

export interface VoiceOrbCanvasProps {
  mode: "hero" | "call";
  mood: AiMood;
  aiLevel?: number;
  micLevel?: number;
  playerRef?: MutableRefObject<PcmPlayer | null>;
  micAnalyserRef?: MutableRefObject<AnalyserNode | null>;
  isAiSpeaking: boolean;
  isUserSpeaking: boolean;
  lookTarget?: { x: number; y: number } | null;
  size?: number;
  className?: string;
}

interface Palette {
  c1: [number, number, number];
  c2: [number, number, number];
  c3: [number, number, number];
  rim: string;
  glow: string;
  ring: string;
  spark: string;
}

const PALETTES: Record<"hero" | AiMood, Palette> = {
  // Jewel-toned translucent glass tailored to KhudSe's #F6F5F1 + #1B4D3E world
  hero: {
    c1: [16, 185, 129], // luminous emerald-jade
    c2: [14, 116, 144], // deep cyan-teal
    c3: [27, 77, 62], // deep forest emerald
    rim: "rgba(255, 255, 255, 0.92)",
    glow: "rgba(20, 110, 90, 0.24)",
    ring: "rgba(27, 77, 62, 0.18)",
    spark: "#D4A853",
  },
  CALM: {
    c1: [52, 211, 153], // #34D399 jade
    c2: [13, 148, 136], // #0D9488 teal
    c3: [14, 165, 233], // sky glass edge
    rim: "rgba(209, 250, 229, 0.95)",
    glow: "rgba(52, 211, 153, 0.42)",
    ring: "rgba(52, 211, 153, 0.48)",
    spark: "#F3CF7A",
  },
  SKEPTICAL: {
    c1: [96, 165, 250], // #60A5FA cobalt
    c2: [79, 70, 229], // #4F46E5 steel indigo
    c3: [56, 189, 248], // icy cyan
    rim: "rgba(219, 234, 254, 0.95)",
    glow: "rgba(96, 165, 250, 0.44)",
    ring: "rgba(96, 165, 250, 0.5)",
    spark: "#E2E8F0",
  },
  URGENT: {
    c1: [251, 113, 133], // #FB7185 rose
    c2: [225, 29, 72], // #E11D48 crimson
    c3: [253, 164, 175], // coral glass edge
    rim: "rgba(255, 228, 230, 0.95)",
    glow: "rgba(251, 113, 133, 0.48)",
    ring: "rgba(251, 113, 133, 0.55)",
    spark: "#FDE68A",
  },
};

interface Particle {
  angle: number;
  dist: number;
  size: number;
  speed: number;
  phase: number;
  depth: number;
  yJitter: number;
}

function createParticles(count: number): Particle[] {
  const list: Particle[] = [];
  for (let i = 0; i < count; i += 1) {
    // Deterministic seeded-feel distribution for balanced sparkle dust
    const s1 = Math.sin(i * 12.9898) * 43758.5453;
    const s2 = Math.sin(i * 78.233) * 24634.6345;
    const s3 = Math.sin(i * 39.425) * 17321.1234;
    const r1 = s1 - Math.floor(s1);
    const r2 = s2 - Math.floor(s2);
    const r3 = s3 - Math.floor(s3);
    list.push({
      angle: r1 * Math.PI * 2,
      dist: 0.25 + r2 * 0.92,
      size: 0.7 + r3 * 1.65,
      speed: 0.08 + r3 * 0.22,
      phase: r2 * Math.PI * 2,
      depth: 0.4 + r1 * 0.6,
      yJitter: (r3 - 0.5) * 0.25,
    });
  }
  return list;
}

const PARTICLES = createParticles(110);

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function rgbStr(c: [number, number, number], a: number): string {
  return `rgba(${Math.round(c[0])}, ${Math.round(c[1])}, ${Math.round(
    c[2]
  )}, ${a})`;
}

export function VoiceOrbCanvas({
  mode,
  mood,
  aiLevel = 0,
  micLevel = 0,
  playerRef,
  micAnalyserRef,
  isAiSpeaking,
  isUserSpeaking,
  lookTarget = null,
  size = 250,
  className = "",
}: VoiceOrbCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const micBufferRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const stateRef = useRef({
    mode,
    mood,
    aiLevel,
    micLevel,
    playerRef,
    micAnalyserRef,
    isAiSpeaking,
    isUserSpeaking,
    lookTarget,
  });
  stateRef.current = {
    mode,
    mood,
    aiLevel,
    micLevel,
    playerRef,
    micAnalyserRef,
    isAiSpeaking,
    isUserSpeaking,
    lookTarget,
  };

  // Global mouse target normalized to -1..1 relative to the orb center
  const pointerTargetRef = useRef({ x: 0, y: 0 });

  useEffect(() => {
    if (mode !== "hero" || lookTarget) {
      pointerTargetRef.current = { x: 0, y: 0 };
      return;
    }

    const handlePointerMove = (e: PointerEvent) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = (e.clientX - cx) / Math.max(220, window.innerWidth * 0.42);
      const dy = (e.clientY - cy) / Math.max(220, window.innerHeight * 0.42);
      pointerTargetRef.current = {
        x: Math.max(-1, Math.min(1, dx)),
        y: Math.max(-1, Math.min(1, dy)),
      };
    };

    const handlePointerLeave = () => {
      pointerTargetRef.current = { x: 0, y: 0 };
    };

    window.addEventListener("pointermove", handlePointerMove, { passive: true });
    document.addEventListener("pointerleave", handlePointerLeave);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      document.removeEventListener("pointerleave", handlePointerLeave);
    };
  }, [mode, lookTarget]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const padSize = Math.round(size * 1.48);
    canvas.width = Math.round(padSize * dpr);
    canvas.height = Math.round(padSize * dpr);

    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;

    let rafId = 0;
    let t = 0;
    let lastTs = performance.now();
    let lookX = 0;
    let lookY = 0;
    let energy = 0;
    let nextBlinkAt = 2.8;
    let blinkAmount = 0; // 0 = open, 1 = closed
    let curEyeW = size * 0.5 * dpr * 0.155;
    let curEyeH = size * 0.5 * dpr * 0.31;
    let curEyeCorner = 0.5; // 0.5 = pill/round, lower = crisp rounded rectangle

    const startPalette =
      mode === "hero" ? PALETTES.hero : PALETTES[mood];
    let c1: [number, number, number] = [...startPalette.c1];
    let c2: [number, number, number] = [...startPalette.c2];
    let c3: [number, number, number] = [...startPalette.c3];

    const render = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      if (!reducedMotion) {
        t += dt;
      }

      const s = stateRef.current;
      const targetPalette = s.mode === "hero" ? PALETTES.hero : PALETTES[s.mood];
      const colorRate = Math.min(1, dt * 4);
      for (let i = 0; i < 3; i += 1) {
        c1[i] = lerp(c1[i], targetPalette.c1[i], colorRate);
        c2[i] = lerp(c2[i], targetPalette.c2[i], colorRate);
        c3[i] = lerp(c3[i], targetPalette.c3[i], colorRate);
      }

      // Sample live audio directly inside the canvas RAF loop (0 React re-renders/sec).
      const liveAiLevel = s.playerRef
        ? (s.playerRef.current?.getAudioLevel() ?? 0)
        : s.aiLevel;
      let liveMicLevel = s.micLevel;
      if (s.micAnalyserRef) {
        const analyser = s.micAnalyserRef.current;
        if (analyser) {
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
          liveMicLevel = Math.max(
            0,
            Math.min(1, Math.sqrt(sum / buf.length) * 3.4)
          );
        } else {
          liveMicLevel = 0;
        }
      }

      // Smooth voice energy
      const rawEnergy = s.isAiSpeaking
        ? Math.max(liveAiLevel, 0.2)
        : s.isUserSpeaking
          ? Math.max(liveMicLevel, 0.16)
          : Math.max(liveAiLevel, liveMicLevel) * 0.5;
      energy = lerp(energy, rawEnergy, Math.min(1, dt * 10));

      // Fixed lookTarget (e.g. parked Hero corner orb) wins over cursor tracking; calls stay centered
      const trackRate = Math.min(1, dt * 6.5);
      const targetLookX = s.lookTarget
        ? s.lookTarget.x
        : s.mode === "hero"
          ? pointerTargetRef.current.x
          : 0;
      const targetLookY = s.lookTarget
        ? s.lookTarget.y
        : s.mode === "hero"
          ? pointerTargetRef.current.y
          : 0;
      lookX = lerp(lookX, targetLookX, trackRate);
      lookY = lerp(lookY, targetLookY, trackRate);

      // Natural blinking cycle
      if (!reducedMotion) {
        if (t >= nextBlinkAt) {
          const blinkPhase = (t - nextBlinkAt) / 0.19;
          if (blinkPhase < 1) {
            blinkAmount = Math.sin(blinkPhase * Math.PI);
          } else {
            blinkAmount = 0;
            nextBlinkAt = t + 2.8 + Math.random() * 2.6;
          }
        }
      }

      const w = canvas.width;
      const h = canvas.height;
      const cx = w / 2 + lookX * w * 0.018;
      const cy = h / 2 + lookY * h * 0.018;
      const baseR = (size * 0.455) * dpr;
      const r = baseR * (1 + energy * (s.mode === "call" ? 0.065 : 0.025));

      ctx.clearRect(0, 0, w, h);

      // 1. Soft contact shadow (hero mode) / atmospheric glow (call mode)
      if (s.mode === "hero") {
        const shadowGrad = ctx.createRadialGradient(
          cx,
          cy + r * 1.18,
          r * 0.1,
          cx,
          cy + r * 1.18,
          r * 0.92
        );
        shadowGrad.addColorStop(0, "rgba(27, 77, 62, 0.16)");
        shadowGrad.addColorStop(1, "rgba(27, 77, 62, 0)");
        ctx.save();
        ctx.scale(1, 1);
        ctx.fillStyle = shadowGrad;
        ctx.beginPath();
        ctx.ellipse(cx, cy + r * 1.16, r * 0.78, r * 0.14, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else {
        const auraGrad = ctx.createRadialGradient(cx, cy, r * 0.4, cx, cy, r * 1.6);
        auraGrad.addColorStop(0, rgbStr(c1, 0.34 + energy * 0.28));
        auraGrad.addColorStop(0.55, rgbStr(c2, 0.14 + energy * 0.18));
        auraGrad.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = auraGrad;
        ctx.beginPath();
        ctx.arc(cx, cy, r * 1.6, 0, Math.PI * 2);
        ctx.fill();
      }

      // 2. Subtle expanding acoustic pulse rings
      const speedMult =
        s.mood === "URGENT" ? 1.7 : s.mood === "SKEPTICAL" ? 1.2 : 0.85;
      for (let i = 0; i < 2; i += 1) {
        const phase = (t * 0.32 * speedMult + i * 0.5) % 1;
        const ringR = r * (1.06 + phase * (0.48 + energy * 0.18));
        const ringAlpha =
          (1 - phase) *
          (s.mode === "hero" ? 0.15 : 0.22 + energy * 0.42);
        ctx.strokeStyle = rgbStr(c1, ringAlpha);
        ctx.lineWidth = (s.mode === "hero" ? 1.1 : 1.5) * dpr;
        ctx.beginPath();
        ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
        ctx.stroke();
      }

      // 3. Back sparkle dust particles (subtle floating champagne/gold specks)
      for (const p of PARTICLES) {
        if (p.depth >= 0.7) continue;
        const px =
          cx +
          Math.cos(p.angle + t * p.speed * 0.45) * r * (0.85 + p.dist * 0.52) -
          lookX * p.depth * r * 0.12;
        const py =
          cy +
          Math.sin(p.angle + t * p.speed * 0.45) * r * (0.72 + p.dist * 0.46) +
          Math.sin(t * 0.9 + p.phase) * 5 * dpr -
          lookY * p.depth * r * 0.12;
        const twinkle = 0.28 + 0.55 * (0.5 + 0.5 * Math.sin(t * 2.1 + p.phase));
        ctx.fillStyle = targetPalette.spark;
        ctx.globalAlpha = twinkle * (s.mode === "hero" ? 0.45 : 0.65);
        ctx.beginPath();
        ctx.arc(px, py, p.size * dpr, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // 4. Clipped glossy 3D glass sphere body
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.clip();

      // Base crystalline sphere gradient
      const baseGrad = ctx.createRadialGradient(
        cx - r * 0.28,
        cy - r * 0.34,
        r * 0.08,
        cx + r * 0.12,
        cy + r * 0.18,
        r * 1.15
      );
      baseGrad.addColorStop(0, rgbStr(c3, s.mode === "hero" ? 0.96 : 0.92));
      baseGrad.addColorStop(0.55, rgbStr(c2, 0.95));
      baseGrad.addColorStop(1, rgbStr(c1, 0.96));
      ctx.fillStyle = baseGrad;
      ctx.fillRect(cx - r, cy - r, r * 2, r * 2);

      // Swirling internal iridescent silk lobes
      const lobe1X = cx + Math.cos(t * 0.65 * speedMult) * r * 0.36 - lookX * r * 0.14;
      const lobe1Y = cy + Math.sin(t * 0.52 * speedMult) * r * 0.28 - lookY * r * 0.14;
      const lobe1 = ctx.createRadialGradient(lobe1X, lobe1Y, 0, lobe1X, lobe1Y, r * 0.85);
      lobe1.addColorStop(0, rgbStr(c1, 0.88));
      lobe1.addColorStop(0.55, rgbStr(c1, 0.28));
      lobe1.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = lobe1;
      ctx.fillRect(cx - r, cy - r, r * 2, r * 2);

      const lobe2X = cx + Math.sin(t * 0.55 * speedMult + 1.8) * r * 0.42 + lookX * r * 0.12;
      const lobe2Y = cy + Math.cos(t * 0.48 * speedMult + 0.9) * r * 0.34 + lookY * r * 0.12;
      const lobe2 = ctx.createRadialGradient(lobe2X, lobe2Y, 0, lobe2X, lobe2Y, r * 0.78);
      lobe2.addColorStop(0, "rgba(255, 255, 255, 0.58)");
      lobe2.addColorStop(0.45, rgbStr(c3, 0.32));
      lobe2.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = lobe2;
      ctx.fillRect(cx - r, cy - r, r * 2, r * 2);

      // Diagonal liquid ribbon sweep (echoing studio glass refraction)
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-0.42 + Math.sin(t * 0.38) * 0.12 + lookX * 0.14);
      const ribbonGrad = ctx.createLinearGradient(-r, -r * 0.6, r, r * 0.6);
      ribbonGrad.addColorStop(0, "rgba(255,255,255,0)");
      ribbonGrad.addColorStop(0.38, "rgba(255,255,255,0.22)");
      ribbonGrad.addColorStop(0.52, rgbStr(c1, 0.25 + energy * 0.2));
      ribbonGrad.addColorStop(0.68, "rgba(255,255,255,0.06)");
      ribbonGrad.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = ribbonGrad;
      ctx.beginPath();
      ctx.ellipse(0, -r * 0.08, r * 1.15, r * 0.52, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Internal golden/champagne sparkle dust floating inside the sphere
      for (const p of PARTICLES) {
        if (p.depth < 0.7) continue;
        const px =
          cx +
          Math.cos(p.angle * 1.3 + t * p.speed * 0.35) * r * (0.18 + (p.dist % 0.72)) +
          lookX * r * 0.12;
        const py =
          cy +
          Math.sin(p.angle * 1.1 + t * p.speed * 0.3) * r * (0.18 + (p.dist % 0.72)) +
          p.yJitter * r +
          lookY * r * 0.12;
        const twinkle = 0.35 + 0.6 * (0.5 + 0.5 * Math.sin(t * 2.5 + p.phase));
        ctx.fillStyle = targetPalette.spark;
        ctx.globalAlpha = twinkle * 0.78;
        ctx.beginPath();
        ctx.arc(px, py, p.size * 0.9 * dpr, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // 5. Symmetrical geometric eyes (follow cursor on home, stay locked forward in call)
      const isThinking = s.mode === "call" && !s.isAiSpeaking && !s.isUserSpeaking;
      const thinkDriftX = 0;
      const thinkDriftY = isThinking ? -0.02 + Math.cos(t * 0.7) * 0.015 : 0;
      const eyeOffsetX = (lookX + thinkDriftX) * r * 0.28;
      const eyeOffsetY = (lookY + thinkDriftY) * r * 0.2;
      const eyeSpacing = r * (0.215 - Math.abs(lookX) * 0.025);
      const voicePulse = s.isAiSpeaking
        ? 1 + energy * 0.18
        : s.isUserSpeaking
          ? 1.07
          : 1;

      // Both eyes ALWAYS keep identical shape & size - clean geometric morphing:
      // - Default/CALM: classic vertically elongated rounded bar
      // - SKEPTICAL (blue): flat horizontal crisp bar (sharp corners, focused squint)
      // - URGENT (crimson): compact sharp-edged alert block
      // - Listening (user speaking): slightly rounder attentive shape
      let targetW = r * 0.155;
      let targetH = r * 0.31;
      let targetCorner = 0.5; // ratio of min(w, h)

      if (s.mode === "call") {
        if (s.mood === "SKEPTICAL") {
          targetW = r * 0.21;
          targetH = r * 0.115;
          targetCorner = 0.22;
        } else if (s.mood === "URGENT") {
          targetW = r * 0.15;
          targetH = r * 0.205;
          targetCorner = 0.2;
        } else if (s.isUserSpeaking) {
          targetW = r * 0.18;
          targetH = r * 0.23;
          targetCorner = 0.46;
        }
      }

      const morphRate = Math.min(1, dt * 8.5);
      curEyeW = lerp(curEyeW, targetW * (s.isAiSpeaking ? 1 + energy * 0.08 : 1), morphRate);
      curEyeH = lerp(curEyeH, targetH * voicePulse, morphRate);
      curEyeCorner = lerp(curEyeCorner, targetCorner, morphRate);

      const eyeH = Math.max(r * 0.04, curEyeH * (1 - blinkAmount * 0.88));
      const cornerR = Math.min(curEyeW, eyeH) * curEyeCorner;

      // Soft drop shadow behind eyes for floating-inside-glass depth
      ctx.save();
      ctx.shadowColor =
        s.mood === "URGENT"
          ? "rgba(120, 12, 36, 0.34)"
          : s.mood === "SKEPTICAL"
            ? "rgba(25, 45, 110, 0.32)"
            : "rgba(10, 35, 30, 0.28)";
      ctx.shadowBlur = 12 * dpr;
      ctx.fillStyle = "#FFFFFF";

      for (const side of [-1, 1] as const) {
        const ex = cx + eyeOffsetX + side * eyeSpacing;
        const ey = cy + eyeOffsetY - r * 0.03;
        // Subtle 3D foreshortening on the far eye only when cursor is far sideways
        const persp = 1 - Math.max(0, side * lookX) * 0.12;
        const ew = curEyeW * persp;
        ctx.save();
        ctx.translate(ex, ey);
        ctx.beginPath();
        ctx.roundRect(-ew / 2, -eyeH / 2, ew, eyeH, cornerR);
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();

      // 6. Crisp studio glass curved reflections (top-left crescent & bottom-right arc)
      const topGloss = ctx.createLinearGradient(
        cx - r * 0.65,
        cy - r * 0.85,
        cx + r * 0.2,
        cy - r * 0.05
      );
      topGloss.addColorStop(0, "rgba(255, 255, 255, 0.72)");
      topGloss.addColorStop(0.55, "rgba(255, 255, 255, 0.14)");
      topGloss.addColorStop(1, "rgba(255, 255, 255, 0)");
      ctx.fillStyle = topGloss;
      ctx.beginPath();
      ctx.ellipse(
        cx - r * 0.24,
        cy - r * 0.44,
        r * 0.56,
        r * 0.34,
        -0.55,
        0,
        Math.PI * 2
      );
      ctx.fill();

      // Bottom-right secondary crisp glass reflection
      ctx.strokeStyle = "rgba(255, 255, 255, 0.48)";
      ctx.lineWidth = r * 0.05;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.88, 0.25, 1.25);
      ctx.stroke();

      // Inner Fresnel rim light
      const rimGrad = ctx.createRadialGradient(cx, cy, r * 0.72, cx, cy, r);
      rimGrad.addColorStop(0, "rgba(255,255,255,0)");
      rimGrad.addColorStop(0.86, "rgba(255,255,255,0.12)");
      rimGrad.addColorStop(1, targetPalette.rim);
      ctx.fillStyle = rimGrad;
      ctx.fillRect(cx - r, cy - r, r * 2, r * 2);

      // Tiny crisp specular dot
      ctx.fillStyle = "rgba(255, 255, 255, 0.88)";
      ctx.beginPath();
      ctx.ellipse(
        cx - r * 0.44,
        cy - r * 0.46,
        r * 0.09,
        r * 0.045,
        -0.7,
        0,
        Math.PI * 2
      );
      ctx.fill();

      ctx.restore();

      // Outer razor-clean hairline glass border
      ctx.strokeStyle =
        s.mode === "hero"
          ? "rgba(255, 255, 255, 0.72)"
          : "rgba(255, 255, 255, 0.36)";
      ctx.lineWidth = 1.2 * dpr;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();

      if (!reducedMotion) {
        rafId = window.requestAnimationFrame(render);
      }
    };

    rafId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafId);
  }, [size, mode]);

  const padSize = Math.round(size * 1.48);

  return (
    <canvas
      ref={canvasRef}
      style={{ width: padSize, height: padSize }}
      className={`block pointer-events-none select-none ${className}`}
      aria-hidden="true"
    />
  );
}
