import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useI18n } from "../i18n/I18nContext";
import { VoiceOrbCanvas } from "./VoiceOrbCanvas";
import { CheckCircleIcon, CursorPointerIcon, KhudSeMark } from "./Icons";
import { EDITORIAL_EASE } from "./MotionPrimitives";
import truffleBowlImg from "../assets/demo/truffle-bowl.webp";
import pulseEarbudsImg from "../assets/demo/pulse-earbuds.webp";
import cloudstepRunnersImg from "../assets/demo/cloudstep-runners.webp";
import matchaBrewImg from "../assets/demo/matcha-brew.webp";

const DEMO_IMAGES = [
  truffleBowlImg,
  pulseEarbudsImg,
  cloudstepRunnersImg,
  matchaBrewImg,
] as const;

type DemoPhase =
  | "browse"
  | "select_card"
  | "product_view"
  | "click_buy"
  | "intercept"
  | "saved";

const PHASE_TIMINGS: Array<{ phase: DemoPhase; duration: number }> = [
  { phase: "browse", duration: 1800 },
  { phase: "select_card", duration: 1200 },
  { phase: "product_view", duration: 800 },
  { phase: "click_buy", duration: 700 },
  { phase: "intercept", duration: 2200 },
  { phase: "saved", duration: 1800 },
];

const ORB_BASE_SIZE = 108;
// Canvas padSize is Math.round(size * 1.48) inside VoiceOrbCanvas
const ORB_PAD_HALF = Math.round(ORB_BASE_SIZE * 1.48) / 2;
const CORNER_SCALE = 0.63; // ~68px visual sphere while perched on top-right corner

export function HeroDemoStage() {
  const { t } = useI18n();
  const prefersReduced = useReducedMotion();
  const [phase, setPhase] = useState<DemoPhase>(
    prefersReduced ? "intercept" : "browse"
  );
  const [runKey, setRunKey] = useState(0);
  const [clickPulse, setClickPulse] = useState<{
    id: number;
    x: number;
    y: number;
  } | null>(null);

  const outerRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const card2Ref = useRef<HTMLDivElement | null>(null);
  const buyBtnRef = useRef<HTMLDivElement | null>(null);
  const orbAnchorRef = useRef<HTMLDivElement | null>(null);
  const [cursorPos, setCursorPos] = useState<{ x: number; y: number }>({
    x: 0,
    y: 0,
  });
  const [cursorVisible, setCursorVisible] = useState(true);
  const [orbCornerPt, setOrbCornerPt] = useState<{ x: number; y: number }>({
    x: 0,
    y: 0,
  });
  const [orbCenterPt, setOrbCenterPt] = useState<{ x: number; y: number }>({
    x: 0,
    y: 0,
  });
  const pulseCounterRef = useRef(1);

  // Pre-decode all 4 WebP assets once on mount so every loop paints instantaneously
  useEffect(() => {
    for (const src of DEMO_IMAGES) {
      const img = new Image();
      img.src = src;
      if (typeof img.decode === "function") {
        void img.decode().catch(() => {});
      }
    }
  }, []);

  const measureRelativeCenter = useCallback(
    (el: HTMLElement | null): { x: number; y: number } | null => {
      const stage = stageRef.current;
      if (!stage || !el) return null;
      const sr = stage.getBoundingClientRect();
      const er = el.getBoundingClientRect();
      return {
        x: er.left - sr.left + er.width * 0.56,
        y: er.top - sr.top + er.height * 0.56,
      };
    },
    []
  );

  const measureOrbTargets = useCallback(() => {
    const outer = outerRef.current;
    const stage = stageRef.current;
    if (!outer || !stage) return;
    const or = outer.getBoundingClientRect();
    const sr = stage.getBoundingClientRect();

    // Resting corner spot: cleanly perched on top-right edge of the browser frame
    const cornerX = sr.right - or.left - 8;
    const cornerY = sr.top - or.top + 6;
    setOrbCornerPt({ x: cornerX, y: cornerY });

    // Center spot inside the dark intercept overlay (matched to orb slot above caption)
    const anchor = orbAnchorRef.current;
    if (anchor) {
      const ar = anchor.getBoundingClientRect();
      setOrbCenterPt({
        x: ar.left - or.left + ar.width / 2,
        y: ar.top - or.top + ar.height / 2,
      });
    } else {
      // Fallback matching flex center inside the 420px content area (below 40px chrome)
      setOrbCenterPt({
        x: sr.left - or.left + sr.width / 2,
        y: sr.top - or.top + 40 + (sr.height - 40) * 0.36,
      });
    }
  }, []);

  const updateCursorForPhase = useCallback(
    (nextPhase: DemoPhase) => {
      const stage = stageRef.current;
      if (!stage) return;
      const sr = stage.getBoundingClientRect();

      if (nextPhase === "browse") {
        setCursorVisible(true);
        setCursorPos({ x: sr.width * 0.78, y: sr.height * 0.74 });
        return;
      }
      if (nextPhase === "select_card") {
        setCursorVisible(true);
        const pt = measureRelativeCenter(card2Ref.current);
        if (pt) setCursorPos(pt);
        else setCursorPos({ x: sr.width * 0.72, y: sr.height * 0.42 });
        return;
      }
      if (nextPhase === "product_view") {
        setCursorVisible(true);
        setCursorPos({ x: sr.width * 0.55, y: sr.height * 0.5 });
        return;
      }
      if (nextPhase === "click_buy") {
        setCursorVisible(true);
        const pt = measureRelativeCenter(buyBtnRef.current);
        if (pt) setCursorPos(pt);
        else setCursorPos({ x: sr.width * 0.68, y: sr.height * 0.76 });
        return;
      }
      setCursorVisible(false);
      setCursorPos({ x: sr.width * 0.72, y: sr.height * 0.84 });
    },
    [measureRelativeCenter]
  );

  useLayoutEffect(() => {
    updateCursorForPhase(phase);
    measureOrbTargets();
    const outer = outerRef.current;
    if (!outer) return;
    const ro = new ResizeObserver(() => {
      updateCursorForPhase(phase);
      measureOrbTargets();
    });
    ro.observe(outer);
    return () => ro.disconnect();
  }, [phase, updateCursorForPhase, measureOrbTargets]);

  useEffect(() => {
    if (prefersReduced) {
      setPhase("intercept");
      return;
    }

    const startIndex = PHASE_TIMINGS.findIndex((p) => p.phase === phase);
    const active = PHASE_TIMINGS[startIndex >= 0 ? startIndex : 0];
    const nextPhase =
      PHASE_TIMINGS[(startIndex + 1) % PHASE_TIMINGS.length].phase;

    const advanceTimer = window.setTimeout(() => {
      setPhase(nextPhase);
    }, active.duration);

    let rippleTimer: number | null = null;
    if (phase === "select_card") {
      rippleTimer = window.setTimeout(() => {
        const pt = measureRelativeCenter(card2Ref.current);
        if (pt) {
          setClickPulse({ id: pulseCounterRef.current++, x: pt.x, y: pt.y });
        }
      }, 650);
    } else if (phase === "click_buy") {
      rippleTimer = window.setTimeout(() => {
        const pt = measureRelativeCenter(buyBtnRef.current);
        if (pt) {
          setClickPulse({ id: pulseCounterRef.current++, x: pt.x, y: pt.y });
        }
      }, 360);
    }

    return () => {
      window.clearTimeout(advanceTimer);
      if (rippleTimer !== null) window.clearTimeout(rippleTimer);
    };
  }, [phase, runKey, prefersReduced, measureRelativeCenter]);

  const jumpTo = (target: DemoPhase) => {
    setClickPulse(null);
    setPhase(target);
    setRunKey((k) => k + 1);
  };

  const isProductMode =
    phase === "product_view" ||
    phase === "click_buy" ||
    phase === "intercept" ||
    phase === "saved";
  const isOverlayActive = phase === "intercept" || phase === "saved";
  const activeStepIdx = isOverlayActive
    ? phase === "saved"
      ? 2
      : 1
    : 0;

  const orbTarget = isOverlayActive ? orbCenterPt : orbCornerPt;
  const orbTargetScale = isOverlayActive ? 1 : CORNER_SCALE;

  return (
    <div id="how-it-works" className="mx-auto mt-10 max-w-4xl sm:mt-12">
      <div
        ref={outerRef}
        className="khudse-stage-sage relative rounded-[28px] p-3 sm:p-5"
      >
        {/* Fixed-height inner browser window (zero layout shift) */}
        <div
          ref={stageRef}
          className="khudse-browser relative mx-auto h-[460px] w-full overflow-hidden rounded-[20px] select-none"
        >
          {/* Browser chrome */}
          <div className="relative z-20 flex h-10 items-center justify-between border-b border-[#E6E3DC] bg-[#F4F2EC] px-4">
            <div className="flex items-center gap-1.5" aria-hidden="true">
              <span className="h-2.5 w-2.5 rounded-full bg-[#D6D2C9]" />
              <span className="h-2.5 w-2.5 rounded-full bg-[#D6D2C9]" />
              <span className="h-2.5 w-2.5 rounded-full bg-[#D6D2C9]" />
            </div>

            <div className="truncate rounded-md border border-[#E6E3DC] bg-[#FCFBF9] px-3 py-0.5 font-mono text-[11px] text-[#57534E]">
              {isProductMode
                ? "quickcart.app / item / pulse-anc"
                : "quickcart.app / browse"}
            </div>

            <span
              className={`flex h-6 w-6 items-center justify-center rounded-full transition-all duration-300 ${
                isOverlayActive
                  ? "bg-[#1B4D3E] text-[#FCFBF9] ring-4 ring-[#34D399]/25"
                  : "bg-[#E6E3DC]/70 text-[#57534E]"
              }`}
              aria-hidden="true"
            >
              <KhudSeMark className="h-3.5 w-3.5" />
            </span>
          </div>

          {/* Storefront Browse & Product Detail stay permanently mounted (cross-fade only, zero image re-mount/re-decode) */}
          <div className="relative h-[420px] overflow-hidden bg-[#FCFBF9]">
            <motion.div
              initial={false}
              animate={{
                opacity: isProductMode ? 0 : 1,
                scale: isProductMode ? 0.985 : 1,
                y: isProductMode ? -16 : phase === "browse" ? -28 : -16,
              }}
              transition={{ duration: 0.45, ease: EDITORIAL_EASE }}
              aria-hidden={isProductMode}
              className="absolute inset-0 grid grid-cols-2 gap-3 p-4 sm:gap-4 sm:p-6"
              style={{ pointerEvents: isProductMode ? "none" : "auto" }}
            >
              {/* Item 1 */}
              <div className="rounded-2xl border border-[#EAE7DF] bg-[#FCFBF9] p-2.5 sm:p-3">
                <div className="aspect-[120/76] w-full overflow-hidden rounded-xl bg-[#F4EBE1]">
                  <img
                    src={truffleBowlImg}
                    alt="Artisan Truffle Bowl"
                    className="h-full w-full object-cover"
                    loading="eager"
                    decoding="sync"
                  />
                </div>
                <p className="mt-2 truncate text-xs font-semibold text-[#141517] sm:text-sm">
                  Artisan Truffle Bowl
                </p>
                <p className="mt-0.5 text-[11px] text-[#78716C]">
                  <span className="font-mono font-medium tabular-nums text-[#141517]">
                    ₹480
                  </span>{" "}
                  · 4.8 ★ · 22 mins
                </p>
              </div>

              {/* Item 2 (Target) */}
              <motion.div
                ref={card2Ref}
                animate={
                  phase === "select_card"
                    ? { y: -4, scale: 1.015 }
                    : { y: 0, scale: 1 }
                }
                transition={{ duration: 0.35, ease: EDITORIAL_EASE }}
                className={`rounded-2xl border bg-[#FCFBF9] p-2.5 transition-shadow duration-300 sm:p-3 ${
                  phase === "select_card"
                    ? "border-[#1B4D3E]/60 ring-2 ring-[#1B4D3E]/25 shadow-[0_14px_30px_-14px_rgba(27,77,62,0.28)]"
                    : "border-[#EAE7DF]"
                }`}
              >
                <div className="aspect-[120/76] w-full overflow-hidden rounded-xl bg-[#E5EDE9]">
                  <img
                    src={pulseEarbudsImg}
                    alt="Pulse ANC Earbuds"
                    className="h-full w-full object-cover"
                    loading="eager"
                    decoding="sync"
                  />
                </div>
                <p className="mt-2 truncate text-xs font-semibold text-[#141517] sm:text-sm">
                  Pulse ANC Earbuds
                </p>
                <p className="mt-0.5 text-[11px] text-[#78716C]">
                  <span className="font-mono font-medium tabular-nums text-[#141517]">
                    ₹1,499
                  </span>{" "}
                  · 4.7 ★ · Flash deal
                </p>
              </motion.div>

              {/* Item 3 */}
              <div className="rounded-2xl border border-[#EAE7DF] bg-[#FCFBF9] p-2.5 sm:p-3">
                <div className="aspect-[120/76] w-full overflow-hidden rounded-xl bg-[#ECEBE6]">
                  <img
                    src={cloudstepRunnersImg}
                    alt="Cloudstep Runners"
                    className="h-full w-full object-cover"
                    loading="eager"
                    decoding="sync"
                  />
                </div>
                <p className="mt-2 truncate text-xs font-semibold text-[#141517] sm:text-sm">
                  Cloudstep Runners
                </p>
                <p className="mt-0.5 text-[11px] text-[#78716C]">
                  <span className="font-mono font-medium tabular-nums text-[#141517]">
                    ₹3,499
                  </span>{" "}
                  · 4.9 ★ · 2 left
                </p>
              </div>

              {/* Item 4 */}
              <div className="rounded-2xl border border-[#EAE7DF] bg-[#FCFBF9] p-2.5 sm:p-3">
                <div className="aspect-[120/76] w-full overflow-hidden rounded-xl bg-[#E9EFE7]">
                  <img
                    src={matchaBrewImg}
                    alt="Matcha Cold Brew Pack"
                    className="h-full w-full object-cover"
                    loading="eager"
                    decoding="sync"
                  />
                </div>
                <p className="mt-2 truncate text-xs font-semibold text-[#141517] sm:text-sm">
                  Matcha Cold Brew Pack
                </p>
                <p className="mt-0.5 text-[11px] text-[#78716C]">
                  <span className="font-mono font-medium tabular-nums text-[#141517]">
                    ₹620
                  </span>{" "}
                  · 4.6 ★ · Same day
                </p>
              </div>
            </motion.div>

            <motion.div
              initial={false}
              animate={{
                opacity: isProductMode ? 1 : 0,
                y: isProductMode ? 0 : 12,
                scale: isProductMode ? 1 : 0.99,
              }}
              transition={{ duration: 0.38, ease: EDITORIAL_EASE }}
              aria-hidden={!isProductMode}
              className="absolute inset-0 grid h-full grid-cols-1 items-center gap-5 p-6 sm:grid-cols-[1.08fr_1fr] sm:p-9"
              style={{ pointerEvents: isProductMode ? "auto" : "none" }}
            >
              <div className="mx-auto aspect-[120/76] w-full max-w-[320px] overflow-hidden rounded-2xl border border-[#E6E3DC] bg-[#E5EDE9]">
                <img
                  src={pulseEarbudsImg}
                  alt="Pulse ANC Earbuds"
                  className="h-full w-full object-cover"
                  loading="eager"
                  decoding="sync"
                />
              </div>

              <div className="space-y-3 text-left sm:space-y-4">
                <span className="inline-block rounded-full bg-[#F2F0EA] px-2.5 py-0.5 text-[11px] font-medium text-[#57534E]">
                  Flash deal · Ends tonight
                </span>
                <h3 className="font-serif text-2xl leading-tight text-[#141517] sm:text-3xl">
                  Pulse ANC Earbuds
                </h3>
                <p className="text-xs leading-relaxed text-[#57534E] sm:text-sm">
                  Matte Charcoal · 36h battery · Same day delivery
                </p>
                <div className="flex items-baseline gap-2.5">
                  <span className="font-mono text-2xl font-semibold tabular-nums text-[#141517]">
                    ₹1,499
                  </span>
                  <span className="font-mono text-xs tabular-nums text-[#78716C] line-through">
                    ₹2,999
                  </span>
                </div>

                <motion.div
                  ref={buyBtnRef}
                  animate={
                    phase === "click_buy" ? { scale: 0.95 } : { scale: 1 }
                  }
                  transition={{ duration: 0.16, ease: EDITORIAL_EASE }}
                  className="inline-flex w-full items-center justify-center rounded-full bg-[#1B4D3E] px-6 py-3 text-sm font-semibold text-[#FCFBF9] shadow-[0_10px_24px_-10px_rgba(27,77,62,0.45)] sm:w-auto"
                >
                  {t.hero.demoBuyNow}
                </motion.div>
              </div>
            </motion.div>

            {/* Dark frosted intercept backdrop (holds an empty anchor slot where the single flying orb lands) */}
            <AnimatePresence>
              {isOverlayActive && (
                <motion.div
                  key="intercept-overlay"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.42, ease: EDITORIAL_EASE }}
                  className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-[#0B0D10]/84 px-6 text-center backdrop-blur-md"
                >
                  {/* Invisible landing pad sized to match the full-size gliding orb */}
                  <div
                    ref={orbAnchorRef}
                    className="h-[132px] w-[132px] shrink-0"
                    aria-hidden="true"
                  />

                  <motion.p
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      duration: 0.42,
                      delay: 0.22,
                      ease: EDITORIAL_EASE,
                    }}
                    className="max-w-md text-balance font-serif text-xl leading-snug text-[#FCFBF9] sm:text-2xl"
                  >
                    “{t.hero.demoCaption}”
                  </motion.p>

                  <div className="h-9">
                    <AnimatePresence>
                      {phase === "saved" && (
                        <motion.div
                          initial={{ opacity: 0, y: 10, scale: 0.96 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          exit={{ opacity: 0, y: 6 }}
                          transition={{ duration: 0.34, ease: EDITORIAL_EASE }}
                          className="inline-flex items-center gap-2 rounded-full border border-[#34D399]/35 bg-[#34D399]/14 px-4 py-1.5 text-xs font-medium text-[#A7F3D0]"
                        >
                          <CheckCircleIcon className="h-4 w-4 text-[#34D399]" />
                          <span>{t.hero.demoSavedPill}</span>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Click ripple + ref-tracked macOS cursor */}
          {!prefersReduced && (
            <div className="pointer-events-none absolute inset-0 z-30 overflow-hidden">
              <AnimatePresence>
                {clickPulse && (
                  <motion.span
                    key={clickPulse.id}
                    initial={{ scale: 0.35, opacity: 0.85 }}
                    animate={{ scale: 1.85, opacity: 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.48, ease: EDITORIAL_EASE }}
                    style={{ left: clickPulse.x - 16, top: clickPulse.y - 16 }}
                    className="absolute h-8 w-8 rounded-full border-2 border-[#1B4D3E]"
                  />
                )}
              </AnimatePresence>

              <motion.div
                animate={{
                  x: cursorPos.x,
                  y: cursorPos.y,
                  opacity: cursorVisible ? 1 : 0,
                }}
                transition={{ duration: 0.65, ease: EDITORIAL_EASE }}
                className="absolute left-0 top-0 -translate-x-1 -translate-y-1 drop-shadow-[0_3px_8px_rgba(20,21,23,0.28)]"
              >
                <CursorPointerIcon className="h-5 w-5" />
              </motion.div>
            </div>
          )}
        </div>

        {/* Single persistent VoiceOrbCanvas that smoothly glides & grows from top-right corner to overlay center */}
        {orbTarget.x > 0 && (
          <motion.div
            initial={false}
            animate={{
              x: orbTarget.x - ORB_PAD_HALF,
              y: orbTarget.y - ORB_PAD_HALF,
              scale: orbTargetScale,
            }}
            transition={{
              duration: prefersReduced ? 0 : 0.72,
              ease: EDITORIAL_EASE,
            }}
            style={{ transformOrigin: "center center" }}
            className="pointer-events-none absolute left-0 top-0 z-40"
            aria-hidden="true"
          >
            <VoiceOrbCanvas
              mode={isOverlayActive ? "call" : "hero"}
              mood="CALM"
              aiLevel={phase === "intercept" ? 0.54 : 0.1}
              micLevel={0}
              isAiSpeaking={phase === "intercept"}
              isUserSpeaking={false}
              size={ORB_BASE_SIZE}
            />
          </motion.div>
        )}

        {/* 3 synced clickable micro-pills */}
        <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2 sm:mt-4">
          {[
            { label: t.hero.step1, target: "select_card" as DemoPhase },
            { label: t.hero.step2, target: "intercept" as DemoPhase },
            { label: t.hero.step3, target: "saved" as DemoPhase },
          ].map((step, idx) => {
            const active = activeStepIdx === idx;
            return (
              <button
                key={step.label}
                type="button"
                onClick={() => jumpTo(step.target)}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition-all ${
                  active
                    ? "bg-[#141517] text-[#FCFBF9] shadow-[0_6px_16px_-8px_rgba(20,21,23,0.45)]"
                    : "border border-[#D8E2DC] bg-[#FCFBF9]/80 text-[#57534E] hover:bg-[#FCFBF9] hover:text-[#141517]"
                }`}
              >
                {active && (
                  <span className="h-1.5 w-1.5 rounded-full bg-[#34D399]" />
                )}
                <span>{step.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
