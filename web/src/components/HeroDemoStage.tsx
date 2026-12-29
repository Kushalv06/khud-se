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
const ORB_PAD_HALF = Math.round(ORB_BASE_SIZE * 1.48) / 2;
const CORNER_SCALE = 0.63;
const HERO_VOICE_BARS = [10, 20, 14, 26, 18, 28, 14, 22, 16, 24, 12, 18] as const;
const CORNER_GAZE = { x: -0.72, y: 0.56 } as const;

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

    const insetX = sr.width < 520 ? 36 : 30;
    const cornerX = sr.right - or.left - insetX;
    const cornerY = sr.top - or.top + 32;
    setOrbCornerPt({ x: cornerX, y: cornerY });

    const anchor = orbAnchorRef.current;
    if (anchor) {
      const ar = anchor.getBoundingClientRect();
      setOrbCenterPt({
        x: ar.left - or.left + ar.width / 2,
        y: ar.top - or.top + ar.height / 2,
      });
    } else {
      setOrbCenterPt({
        x: sr.left - or.left + sr.width / 2,
        y: sr.top - or.top + 68 + (sr.height - 68) * 0.36,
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
  const activeStepIdx = isOverlayActive ? (phase === "saved" ? 2 : 1) : 0;

  const orbTarget = isOverlayActive ? orbCenterPt : orbCornerPt;
  const orbTargetScale = isOverlayActive ? 1 : CORNER_SCALE;

  return (
    <div id="how-it-works" className="mx-auto mt-8 max-w-4xl sm:mt-9">
      <div
        ref={outerRef}
        className="khudse-stage-sage relative overflow-hidden rounded-[28px] p-3 sm:p-5"
      >
        <div
          ref={stageRef}
          className="khudse-browser relative mx-auto h-[492px] w-full overflow-hidden rounded-[20px] ring-1 ring-black/8 dark:ring-white/10 select-none sm:h-[460px]"
        >
          {/* Realistic 2-tier macOS Chrome header (68px total) */}
          <div className="relative z-20 shrink-0 select-none">
            <div className="flex h-8 items-end gap-2.5 bg-[#E6E5E0] px-3.5 dark:bg-[#141417]">
              <div className="mb-2 flex items-center gap-1.5" aria-hidden="true">
                <span className="h-2.5 w-2.5 rounded-full border border-[#E0443E] bg-[#FF5F56]" />
                <span className="h-2.5 w-2.5 rounded-full border border-[#DEA123] bg-[#FFBD2E]" />
                <span className="h-2.5 w-2.5 rounded-full border border-[#1AAB29] bg-[#27C93F]" />
              </div>
              <div className="flex h-7 max-w-[220px] items-center gap-2 rounded-t-lg bg-[#FFFFFF] px-3 text-[11px] font-medium text-[#0F1412] shadow-[0_-1px_0_rgba(0,0,0,0.04)] dark:bg-[#1B1B20] dark:text-[#FAFAFA]">
                <span className="h-2 w-2 shrink-0 rounded-full bg-[#165B46] dark:bg-[#34D399]" />
                <span className="truncate">
                  {isProductMode
                    ? "Pulse ANC Earbuds · QuickCart"
                    : "QuickCart · Browse"}
                </span>
                <span className="text-[11px] text-[#78827E]">×</span>
              </div>
              <span className="mb-1.5 text-xs text-[#78827E]" aria-hidden="true">
                +
              </span>
            </div>

            <div className="flex h-9 items-center gap-2.5 border-b border-[#DEDCD5] bg-[#FFFFFF] px-3.5 dark:border-[#26262C] dark:bg-[#1B1B20]">
              <div
                className="flex items-center gap-2 text-[#78827E]"
                aria-hidden="true"
              >
                <svg
                  viewBox="0 0 16 16"
                  className="h-3.5 w-3.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M10 3.5 5.5 8 10 12.5" />
                </svg>
                <svg
                  viewBox="0 0 16 16"
                  className="h-3.5 w-3.5 opacity-45"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M6 3.5 10.5 8 6 12.5" />
                </svg>
                <svg
                  viewBox="0 0 16 16"
                  className="h-3.5 w-3.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.55"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M12.5 8a4.5 4.5 0 1 1-1.3-3.2L13 6.5" />
                  <path d="M13 3.5v3h-3" />
                </svg>
              </div>

              <div className="flex h-6 min-w-0 flex-1 items-center gap-1.5 rounded-full bg-[#EFEFE9] px-3 font-mono text-[11px] text-[#47524E] dark:bg-[#111114] dark:text-[#A1A1AA]">
                <svg
                  viewBox="0 0 16 16"
                  className="h-3 w-3 shrink-0 text-[#6B7571]"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                >
                  <rect x="3.5" y="7" width="9" height="6" rx="1.5" />
                  <path d="M5.5 7V5.2a2.5 2.5 0 0 1 5 0V7" />
                </svg>
                <span className="truncate">
                  {isProductMode
                    ? "quickcart.app/item/pulse-anc"
                    : "quickcart.app/browse"}
                </span>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                <svg
                  viewBox="0 0 20 20"
                  className="hidden h-3.5 w-3.5 text-[#57625E] dark:text-[#8FA09A] sm:block"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M10 3.5a2 2 0 1 1 2 2h2.5a1 1 0 0 1 1 1V9a2 2 0 1 0 0 4v2.5a1 1 0 0 1-1 1H12a2 2 0 1 1-4 0H5.5a1 1 0 0 1-1-1V13a2 2 0 1 0 0-4V6.5a1 1 0 0 1 1-1H8a2 2 0 0 1 2-2Z" />
                </svg>
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full transition-all duration-300 ${
                    isOverlayActive
                      ? "bg-[#165B46] text-[#F3F6F4] ring-4 ring-[#34D399]/25"
                      : "bg-[#E6E5E0] text-[#47524E] dark:bg-[#26262C] dark:text-[#A1A1AA]"
                  }`}
                  aria-hidden="true"
                >
                  <KhudSeMark className="h-3.5 w-3.5" />
                </span>
              </div>
            </div>
          </div>

          {/* Storefront Browse & Product Detail */}
          <div className="relative h-[424px] overflow-hidden bg-[#FFFFFF] dark:bg-[#121215] sm:h-[392px]">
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
              <div className="rounded-2xl border border-[#E2E0D8] bg-[#FFFFFF] p-2.5 dark:border-[#26262C] dark:bg-[#18181D] sm:p-3">
                <div className="aspect-[120/76] w-full overflow-hidden rounded-xl bg-[#F4EBE1] dark:bg-[#202026]">
                  <img
                    src={truffleBowlImg}
                    alt="Artisan Truffle Bowl"
                    className="h-full w-full object-cover"
                    loading="eager"
                    decoding="sync"
                  />
                </div>
                <p className="mt-2 truncate text-xs font-semibold text-[#0F1412] dark:text-[#FAFAFA] sm:text-sm">
                  Artisan Truffle Bowl
                </p>
                <p className="mt-0.5 text-[11px] text-[#6B7571] dark:text-[#A1A1AA]">
                  <span className="font-mono font-medium tabular-nums text-[#0F1412] dark:text-[#FAFAFA]">
                    ₹480
                  </span>{" "}
                  · 4.8 ★ · 22 mins
                </p>
              </div>

              <motion.div
                ref={card2Ref}
                animate={
                  phase === "select_card"
                    ? { y: -4, scale: 1.015 }
                    : { y: 0, scale: 1 }
                }
                transition={{ duration: 0.35, ease: EDITORIAL_EASE }}
                className={`rounded-2xl border bg-[#FFFFFF] p-2.5 transition-shadow duration-300 dark:bg-[#18181D] sm:p-3 ${
                  phase === "select_card"
                    ? "border-[#165B46] ring-2 ring-[#165B46]/25 shadow-[0_14px_30px_-14px_rgba(22,91,70,0.3)] dark:border-[#34D399] dark:ring-[#34D399]/25"
                    : "border-[#E2E0D8] dark:border-[#26262C]"
                }`}
              >
                <div className="aspect-[120/76] w-full overflow-hidden rounded-xl bg-[#E5EDE9] dark:bg-[#202026]">
                  <img
                    src={pulseEarbudsImg}
                    alt="Pulse ANC Earbuds"
                    className="h-full w-full object-cover"
                    loading="eager"
                    decoding="sync"
                  />
                </div>
                <p className="mt-2 truncate text-xs font-semibold text-[#0F1412] dark:text-[#FAFAFA] sm:text-sm">
                  Pulse ANC Earbuds
                </p>
                <p className="mt-0.5 text-[11px] text-[#6B7571] dark:text-[#A1A1AA]">
                  <span className="font-mono font-medium tabular-nums text-[#0F1412] dark:text-[#FAFAFA]">
                    ₹1,499
                  </span>{" "}
                  · 4.7 ★ · Flash deal
                </p>
              </motion.div>

              <div className="rounded-2xl border border-[#E2E0D8] bg-[#FFFFFF] p-2.5 dark:border-[#26262C] dark:bg-[#18181D] sm:p-3">
                <div className="aspect-[120/76] w-full overflow-hidden rounded-xl bg-[#ECEBE6] dark:bg-[#202026]">
                  <img
                    src={cloudstepRunnersImg}
                    alt="Cloudstep Runners"
                    className="h-full w-full object-cover"
                    loading="eager"
                    decoding="sync"
                  />
                </div>
                <p className="mt-2 truncate text-xs font-semibold text-[#0F1412] dark:text-[#FAFAFA] sm:text-sm">
                  Cloudstep Runners
                </p>
                <p className="mt-0.5 text-[11px] text-[#6B7571] dark:text-[#A1A1AA]">
                  <span className="font-mono font-medium tabular-nums text-[#0F1412] dark:text-[#FAFAFA]">
                    ₹3,499
                  </span>{" "}
                  · 4.9 ★ · 2 left
                </p>
              </div>

              <div className="rounded-2xl border border-[#E2E0D8] bg-[#FFFFFF] p-2.5 dark:border-[#26262C] dark:bg-[#18181D] sm:p-3">
                <div className="aspect-[120/76] w-full overflow-hidden rounded-xl bg-[#E9EFE7] dark:bg-[#202026]">
                  <img
                    src={matchaBrewImg}
                    alt="Matcha Cold Brew Pack"
                    className="h-full w-full object-cover"
                    loading="eager"
                    decoding="sync"
                  />
                </div>
                <p className="mt-2 truncate text-xs font-semibold text-[#0F1412] dark:text-[#FAFAFA] sm:text-sm">
                  Matcha Cold Brew Pack
                </p>
                <p className="mt-0.5 text-[11px] text-[#6B7571] dark:text-[#A1A1AA]">
                  <span className="font-mono font-medium tabular-nums text-[#0F1412] dark:text-[#FAFAFA]">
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
              className="absolute inset-0 grid h-full grid-cols-1 items-center gap-3 p-4 sm:grid-cols-[1.08fr_1fr] sm:gap-5 sm:p-9"
              style={{ pointerEvents: isProductMode ? "auto" : "none" }}
            >
              <div className="mx-auto aspect-[120/76] w-full max-w-[230px] overflow-hidden rounded-2xl border border-[#D8D6CE] bg-[#E5EDE9] dark:border-[#26262C] dark:bg-[#18181D] sm:max-w-[320px]">
                <img
                  src={pulseEarbudsImg}
                  alt="Pulse ANC Earbuds"
                  className="h-full w-full object-cover"
                  loading="eager"
                  decoding="sync"
                />
              </div>

              <div className="space-y-3 text-left sm:space-y-4">
                <span className="inline-block rounded-full bg-[#EFEFE9] px-2.5 py-0.5 text-[11px] font-medium text-[#47524E] dark:bg-[#1A1A1F] dark:text-[#A1A1AA]">
                  Flash deal · Ends tonight
                </span>
                <h3 className="font-serif text-2xl leading-tight text-[#0F1412] dark:text-[#FAFAFA] sm:text-3xl">
                  Pulse ANC Earbuds
                </h3>
                <p className="text-xs leading-relaxed text-[#47524E] dark:text-[#A1A1AA] sm:text-sm">
                  Matte Charcoal · 36h battery · Same day delivery
                </p>
                <div className="flex items-baseline gap-2.5">
                  <span className="font-mono text-2xl font-semibold tabular-nums text-[#0F1412] dark:text-[#FAFAFA]">
                    ₹1,499
                  </span>
                  <span className="font-mono text-xs tabular-nums text-[#6B7571] line-through">
                    ₹2,999
                  </span>
                </div>

                <motion.div
                  ref={buyBtnRef}
                  animate={
                    phase === "click_buy" ? { scale: 0.95 } : { scale: 1 }
                  }
                  transition={{ duration: 0.16, ease: EDITORIAL_EASE }}
                  className="inline-flex w-full items-center justify-center rounded-full bg-[#165B46] px-6 py-3 text-sm font-semibold text-[#F3F6F4] shadow-[0_10px_24px_-10px_rgba(22,91,70,0.45)] sm:w-auto"
                >
                  {t.hero.demoBuyNow}
                </motion.div>
              </div>
            </motion.div>

            {/* Dark frosted intercept backdrop */}
            <AnimatePresence>
              {isOverlayActive && (
                <motion.div
                  key="intercept-overlay"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.42, ease: EDITORIAL_EASE }}
                  className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2.5 bg-[#09090B]/88 px-6 text-center backdrop-blur-md"
                >
                  <div
                    ref={orbAnchorRef}
                    className="h-[116px] w-[116px] shrink-0"
                    aria-hidden="true"
                  />

                  <div
                    className="flex h-7 items-center justify-center gap-1.5"
                    aria-hidden="true"
                  >
                    {HERO_VOICE_BARS.map((height, idx) => (
                      <motion.span
                        key={idx}
                        animate={
                          prefersReduced
                            ? { scaleY: 0.35 }
                            : phase === "intercept"
                              ? { scaleY: [0.28, 1, 0.42, 0.88, 0.28] }
                              : { scaleY: 0.22 }
                        }
                        transition={{
                          duration: phase === "intercept" ? 1.05 : 0.35,
                          delay: phase === "intercept" ? idx * 0.055 : 0,
                          repeat: phase === "intercept" ? Infinity : 0,
                          ease: "easeInOut",
                        }}
                        style={{ height }}
                        className={`w-1 origin-center rounded-full transition-colors duration-300 ${
                          phase === "intercept"
                            ? "bg-[#34D399]"
                            : "bg-[#34D399]/40"
                        }`}
                      />
                    ))}
                  </div>

                  <motion.p
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      duration: 0.42,
                      delay: 0.22,
                      ease: EDITORIAL_EASE,
                    }}
                    className="max-w-md text-balance font-serif text-xl leading-snug text-[#F3F6F4] sm:text-2xl"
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
                    className="absolute h-8 w-8 rounded-full border-2 border-[#165B46] dark:border-[#34D399]"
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
                className="absolute left-0 top-0 -translate-x-1 -translate-y-1 drop-shadow-[0_3px_8px_rgba(15,20,18,0.3)]"
              >
                <CursorPointerIcon className="h-5 w-5" />
              </motion.div>
            </div>
          )}
        </div>

        {/* Single persistent VoiceOrbCanvas gliding from top-right corner to overlay center */}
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
              lookTarget={isOverlayActive ? null : CORNER_GAZE}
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
                    ? "bg-[#0F1412] text-[#F3F6F4] shadow-[0_6px_16px_-8px_rgba(15,20,18,0.45)] dark:bg-[#34D399] dark:text-[#09090B]"
                    : "border border-[#C4D9CE] bg-white/85 text-[#47524E] hover:bg-white hover:text-[#0F1412] dark:border-[#26262C] dark:bg-[#121215]/85 dark:text-[#A1A1AA] dark:hover:bg-[#1A1A1F] dark:hover:text-[#FAFAFA]"
                }`}
              >
                {active && (
                  <span className="h-1.5 w-1.5 rounded-full bg-[#34D399] dark:bg-[#09090B]" />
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
