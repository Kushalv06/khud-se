import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useI18n } from "../i18n/I18nContext";
import {
  CheckCircleIcon,
  CursorPointerIcon,
  KhudSeMark,
  PuzzleIcon,
} from "./Icons";
import { EDITORIAL_EASE } from "./MotionPrimitives";

type ExtStep = 0 | 1 | 2 | 3 | 4;

const STEP_DURATIONS: Record<ExtStep, number> = {
  0: 2500,
  1: 2200,
  2: 2400,
  3: 3300,
  4: 3600,
};

const OMNIBOX_TARGET = "chrome://extensions";

interface ExtensionInstallDemoProps {
  replaySignal?: number;
}

function getLocalCenter(
  el: HTMLElement | null,
  root: HTMLElement | null
): { x: number; y: number } | null {
  if (!el || !root) return null;
  let x = el.offsetWidth * 0.5;
  let y = el.offsetHeight * 0.5;
  let cur: HTMLElement | null = el;
  while (cur && cur !== root) {
    x += cur.offsetLeft;
    y += cur.offsetTop;
    cur = cur.offsetParent as HTMLElement | null;
  }
  return cur === root ? { x, y } : null;
}

function ChromeNavIcons() {
  return (
    <div className="flex items-center gap-2 text-[#8FA59E]" aria-hidden="true">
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
  );
}

function FolderGlyph({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" className={className} fill="currentColor" aria-hidden="true">
      <path d="M2.5 5.5A1.5 1.5 0 0 1 4 4h3.4c.4 0 .78.16 1.06.44l1.1 1.06H16A1.5 1.5 0 0 1 17.5 7v7.5A1.5 1.5 0 0 1 16 16H4a1.5 1.5 0 0 1-1.5-1.5v-9Z" />
    </svg>
  );
}

export function ExtensionInstallDemo({
  replaySignal = 0,
}: ExtensionInstallDemoProps) {
  const { t } = useI18n();
  const prefersReduced = useReducedMotion();

  const [step, setStep] = useState<ExtStep>(prefersReduced ? 4 : 0);
  const [runKey, setRunKey] = useState(0);
  const [unzipped, setUnzipped] = useState(false);
  const [typedChars, setTypedChars] = useState(OMNIBOX_TARGET.length);
  const [devModeOn, setDevModeOn] = useState(Boolean(prefersReduced));
  const [showPicker, setShowPicker] = useState(false);
  const [installed, setInstalled] = useState(Boolean(prefersReduced));
  const [showToast, setShowToast] = useState(false);
  const [showPopup, setShowPopup] = useState(Boolean(prefersReduced));
  const [cursorPressing, setCursorPressing] = useState(false);
  const [clickPulse, setClickPulse] = useState<{
    id: number;
    x: number;
    y: number;
  } | null>(null);

  const cameraRef = useRef<HTMLDivElement | null>(null);
  const zipRowRef = useRef<HTMLDivElement | null>(null);
  const omniboxRowRef = useRef<HTMLDivElement | null>(null);
  const devToggleRef = useRef<HTMLDivElement | null>(null);
  const loadBtnRef = useRef<HTMLDivElement | null>(null);
  const selectFolderBtnRef = useRef<HTMLDivElement | null>(null);
  const toolbarPinRef = useRef<HTMLDivElement | null>(null);

  const [cursorPos, setCursorPos] = useState({ x: 240, y: 140 });
  const [cursorVisible, setCursorVisible] = useState(!prefersReduced);
  const pulseIdRef = useRef(1);

  useEffect(() => {
    if (replaySignal > 0 && !prefersReduced) {
      setStep(0);
      setRunKey((k) => k + 1);
    }
  }, [replaySignal, prefersReduced]);

  const moveCursorTo = useCallback(
    (el: HTMLElement | null, fallback: { x: number; y: number }) => {
      const pt = getLocalCenter(el, cameraRef.current);
      setCursorPos(pt ?? fallback);
    },
    []
  );

  const pulseAt = useCallback(
    (el: HTMLElement | null, fallback: { x: number; y: number }) => {
      const pt = getLocalCenter(el, cameraRef.current) ?? fallback;
      setCursorPressing(true);
      window.setTimeout(() => setCursorPressing(false), 160);
      setClickPulse({ id: pulseIdRef.current++, x: pt.x, y: pt.y });
    },
    []
  );

  useLayoutEffect(() => {
    const cam = cameraRef.current;
    if (!cam || prefersReduced) return;
    const w = cam.offsetWidth || 560;
    const h = cam.offsetHeight || 360;

    if (step === 0) {
      setCursorVisible(true);
      moveCursorTo(zipRowRef.current, { x: w * 0.74, y: 112 });
    } else if (step === 1) {
      setCursorVisible(true);
      moveCursorTo(omniboxRowRef.current, { x: w * 0.34, y: 92 });
    } else if (step === 2) {
      setCursorVisible(true);
      moveCursorTo(devToggleRef.current, { x: w * 0.9, y: 94 });
    } else if (step === 3) {
      setCursorVisible(true);
      if (installed) {
        moveCursorTo(toolbarPinRef.current, { x: w * 0.84, y: 50 });
      } else if (showPicker) {
        moveCursorTo(selectFolderBtnRef.current, { x: w * 0.68, y: h * 0.76 });
      } else {
        moveCursorTo(loadBtnRef.current, { x: w * 0.28, y: 132 });
      }
    } else {
      setCursorVisible(true);
      moveCursorTo(toolbarPinRef.current, { x: w * 0.84, y: 50 });
    }
  }, [step, showPicker, installed, prefersReduced, moveCursorTo]);

  useEffect(() => {
    if (prefersReduced) {
      setStep(4);
      setDevModeOn(true);
      setInstalled(true);
      setShowPicker(false);
      setShowToast(false);
      setShowPopup(true);
      return;
    }

    const timers: number[] = [];
    const cam = cameraRef.current;
    const w = cam?.offsetWidth || 560;
    const h = cam?.offsetHeight || 360;
    setClickPulse(null);
    setCursorPressing(false);

    if (step === 0) {
      setUnzipped(false);
      setDevModeOn(false);
      setShowPicker(false);
      setInstalled(false);
      setShowToast(false);
      setShowPopup(false);
      timers.push(
        window.setTimeout(() => {
          pulseAt(zipRowRef.current, { x: w * 0.74, y: 112 });
          setUnzipped(true);
        }, 950)
      );
    } else if (step === 1) {
      setUnzipped(true);
      setDevModeOn(false);
      setShowPicker(false);
      setInstalled(false);
      setShowToast(false);
      setShowPopup(false);
      setTypedChars(0);

      for (let i = 1; i <= OMNIBOX_TARGET.length; i += 1) {
        timers.push(window.setTimeout(() => setTypedChars(i), 140 + i * 52));
      }
      timers.push(
        window.setTimeout(() => {
          pulseAt(omniboxRowRef.current, { x: w * 0.34, y: 92 });
        }, 1500)
      );
    } else if (step === 2) {
      setDevModeOn(false);
      setShowPicker(false);
      setInstalled(false);
      setShowToast(false);
      setShowPopup(false);
      timers.push(
        window.setTimeout(() => {
          pulseAt(devToggleRef.current, { x: w * 0.9, y: 94 });
          setDevModeOn(true);
        }, 900)
      );
    } else if (step === 3) {
      setDevModeOn(true);
      setShowPicker(false);
      setInstalled(false);
      setShowToast(false);
      setShowPopup(false);
      timers.push(
        window.setTimeout(() => {
          pulseAt(loadBtnRef.current, { x: w * 0.28, y: 132 });
        }, 620)
      );
      timers.push(
        window.setTimeout(() => {
          setShowPicker(true);
        }, 760)
      );
      timers.push(
        window.setTimeout(() => {
          pulseAt(selectFolderBtnRef.current, { x: w * 0.68, y: h * 0.76 });
        }, 1820)
      );
      timers.push(
        window.setTimeout(() => {
          setShowPicker(false);
          setInstalled(true);
          setShowToast(true);
        }, 1980)
      );
    } else if (step === 4) {
      setDevModeOn(true);
      setShowPicker(false);
      setInstalled(true);
      setShowToast(false);
      setShowPopup(false);
      timers.push(
        window.setTimeout(() => {
          pulseAt(toolbarPinRef.current, { x: w * 0.84, y: 50 });
        }, 680)
      );
      timers.push(
        window.setTimeout(() => {
          setShowPopup(true);
        }, 820)
      );
    }

    const next = ((step + 1) % 5) as ExtStep;
    timers.push(window.setTimeout(() => setStep(next), STEP_DURATIONS[step]));

    return () => {
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [step, runKey, prefersReduced, pulseAt]);

  const jumpTo = (target: ExtStep) => {
    setStep(target);
    setRunKey((k) => k + 1);
  };

  // Screen-Studio-style smooth camera framing per step (translations kept within zoom margin)
  const cameraPose = prefersReduced
    ? { scale: 1, x: "0%", y: "0%" }
    : step === 0
      ? { scale: 1.08, x: "-3.2%", y: "2.8%" }
      : step === 1
        ? { scale: 1.09, x: "4%", y: "3.5%" }
        : step === 2
          ? { scale: 1.12, x: "-5%", y: "4%" }
          : step === 3 && !showPicker && !installed
            ? { scale: 1.08, x: "3.5%", y: "2.5%" }
            : { scale: 1, x: "0%", y: "0%" };

  const isExtensionsTab = step === 1 || step === 2 || step === 3;
  const omniboxText =
    step === 1
      ? OMNIBOX_TARGET.slice(0, typedChars)
      : isExtensionsTab
        ? OMNIBOX_TARGET
        : "khud-se.vercel.app";

  const stepPills: Array<{ step: ExtStep; label: string }> = [
    { step: 0, label: `1. ${t.extension.step1}` },
    { step: 1, label: `2. ${t.extension.step2}` },
    { step: 2, label: `3. ${t.extension.step3}` },
    { step: 3, label: `4. ${t.extension.step4}` },
    { step: 4, label: `5. ${t.extension.step5}` },
  ];

  return (
    <div className="khudse-stage-stone min-w-0 w-full rounded-[24px] p-3 sm:p-4">
      <div className="relative h-[350px] w-full overflow-hidden rounded-[18px] border border-[#24342E] bg-[#141D1A] shadow-[0_24px_60px_-18px_rgba(11,18,15,0.55)] ring-1 ring-white/10 select-none sm:h-[376px]">
        {/* Camera container (zooms smoothly like Screen Studio) */}
        <motion.div
          ref={cameraRef}
          initial={false}
          animate={cameraPose}
          transition={{ duration: 0.72, ease: EDITORIAL_EASE }}
          className="relative flex h-full w-full flex-col will-change-transform"
        >
          {/* Tier 1: Authentic dark Chrome tab strip with macOS traffic lights */}
          <div className="flex h-8 shrink-0 items-end gap-2 bg-[#111B18] px-3">
            <div className="mb-2 flex items-center gap-1.5" aria-hidden="true">
              <span className="h-2.5 w-2.5 rounded-full border border-[#E0443E] bg-[#FF5F56]" />
              <span className="h-2.5 w-2.5 rounded-full border border-[#DEA123] bg-[#FFBD2E]" />
              <span className="h-2.5 w-2.5 rounded-full border border-[#1AAB29] bg-[#27C93F]" />
            </div>

            <div className="flex min-w-0 items-end gap-1">
              {/* Tab 1: KhudSe */}
              <div
                className={`flex h-7 items-center gap-1.5 rounded-t-lg px-2.5 text-[10.5px] font-medium transition-colors ${
                  !isExtensionsTab
                    ? "bg-[#1C2A25] text-[#F1F5F3]"
                    : "text-[#8FA59E]/80"
                }`}
              >
                <span className="flex h-3.5 w-3.5 items-center justify-center rounded-full bg-[#1B4D3E] text-[#FCFBF9]">
                  <KhudSeMark className="h-2 w-2" />
                </span>
                <span className="max-w-[92px] truncate">KhudSe</span>
                <span className="text-[10px] opacity-55">×</span>
              </div>

              {/* Tab 2: Extensions */}
              <AnimatePresence>
                {(isExtensionsTab || installed) && (
                  <motion.div
                    initial={{ opacity: 0, width: 0 }}
                    animate={{ opacity: 1, width: "auto" }}
                    exit={{ opacity: 0, width: 0 }}
                    transition={{ duration: 0.25, ease: EDITORIAL_EASE }}
                    className={`flex h-7 items-center gap-1.5 overflow-hidden rounded-t-lg px-2.5 text-[10.5px] font-medium ${
                      isExtensionsTab
                        ? "bg-[#1C2A25] text-[#F1F5F3]"
                        : "text-[#8FA59E]/80"
                    }`}
                  >
                    <PuzzleIcon className="h-3 w-3 shrink-0 text-[#6EE7B7]" />
                    <span className="whitespace-nowrap">
                      {step === 1 && typedChars < 8 ? "New tab" : "Extensions"}
                    </span>
                    <span className="text-[10px] opacity-55">×</span>
                  </motion.div>
                )}
              </AnimatePresence>

              <span className="mb-1.5 ml-1 text-xs text-[#8FA59E]/70" aria-hidden="true">
                +
              </span>
            </div>
          </div>

          {/* Tier 2: Authentic Chrome toolbar + pill omnibox + extensions cluster */}
          <div className="relative z-20 flex h-9 shrink-0 items-center gap-2.5 border-b border-white/[0.07] bg-[#1C2A25] px-3">
            <div className="hidden sm:flex">
              <ChromeNavIcons />
            </div>

            {/* Pill omnibox */}
            <div
              className={`flex h-6 min-w-0 flex-1 items-center gap-1.5 rounded-full bg-[#111A17] px-3 font-mono text-[10.5px] transition-all ${
                step === 1
                  ? "text-[#F1F5F3] ring-1 ring-[#34D399]/70"
                  : "text-[#B6C7C1]"
              }`}
            >
              {isExtensionsTab ? (
                <span className="font-sans text-[10px] font-medium text-[#7FC4AF]">
                  Chrome
                </span>
              ) : (
                <svg
                  viewBox="0 0 16 16"
                  className="h-3 w-3 shrink-0 text-[#7FC4AF]"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                >
                  <rect x="3.5" y="7" width="9" height="6" rx="1.5" />
                  <path d="M5.5 7V5.2a2.5 2.5 0 0 1 5 0V7" />
                </svg>
              )}
              <span className="truncate">
                {omniboxText}
                {step === 1 && (
                  <span className="ml-0.5 inline-block h-3 w-0.5 translate-y-0.5 animate-pulse bg-[#34D399]" />
                )}
              </span>
            </div>

            {/* Right toolbar icons */}
            <div className="flex shrink-0 items-center gap-1.5">
              {/* Pinned KhudSe extension icon (appears once installed) */}
              <AnimatePresence>
                {installed && (
                  <motion.div
                    ref={toolbarPinRef}
                    key="pinned-khudse"
                    initial={{ scale: 0.4, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    exit={{ scale: 0.4, opacity: 0 }}
                    transition={{ duration: 0.3, ease: EDITORIAL_EASE }}
                    className={`flex h-6 w-6 items-center justify-center rounded-full bg-[#1B4D3E] text-[#FCFBF9] ${
                      step === 4 ? "ring-2 ring-[#34D399]/75" : ""
                    }`}
                  >
                    <KhudSeMark className="h-3.5 w-3.5" />
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Chrome puzzle icon */}
              <span className="flex h-6 w-6 items-center justify-center rounded-full text-[#9CB2AA]">
                <PuzzleIcon className="h-3.5 w-3.5" />
              </span>

              {/* Chrome downloads icon */}
              <span
                className={`relative flex h-6 w-6 items-center justify-center rounded-full ${
                  step === 0
                    ? "bg-[#34D399]/18 text-[#6EE7B7] ring-1 ring-[#34D399]/40"
                    : "text-[#9CB2AA]"
                }`}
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
                  <path d="M8 2.5v7.5" />
                  <path d="m5 7.5 3 3 3-3" />
                  <path d="M3 13h10" />
                </svg>
                {step === 0 && unzipped && (
                  <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-[#34D399] ring-2 ring-[#1C2A25]" />
                )}
              </span>

              {/* Profile dot */}
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#2B473E] text-[9px] font-semibold text-[#A7F3D0]">
                K
              </span>
            </div>

            {/* Step 1: Omnibox autocomplete dropdown */}
            <AnimatePresence>
              {step === 1 && (
                <motion.div
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.2, ease: EDITORIAL_EASE }}
                  className="absolute left-3 right-3 top-8 z-30 overflow-hidden rounded-xl border border-white/10 bg-[#1B2723] p-1 shadow-[0_18px_38px_-10px_rgba(0,0,0,0.65)] sm:left-12 sm:right-16"
                >
                  <div
                    ref={omniboxRowRef}
                    className="flex items-center gap-2 rounded-lg bg-[#274139] px-2.5 py-1.5 font-mono text-[10.5px] text-[#ECFDF5]"
                  >
                    <PuzzleIcon className="h-3 w-3 shrink-0 text-[#6EE7B7]" />
                    <span>chrome://extensions</span>
                  </div>
                  <div className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 font-mono text-[10px] text-[#8FA59E]">
                    <span className="h-3 w-3 shrink-0 text-center">⌕</span>
                    <span className="truncate">
                      chrome://extensions <span className="font-sans opacity-70">· Google Search</span>
                    </span>
                  </div>
                  <div className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 font-mono text-[10px] text-[#8FA59E]">
                    <span className="h-3 w-3 shrink-0 text-center">⌕</span>
                    <span className="truncate">chrome://extensions-internals</span>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Step 0: Real Chrome Downloads bubble */}
            <AnimatePresence>
              {step === 0 && (
                <motion.div
                  initial={{ opacity: 0, y: -6, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -4, scale: 0.96 }}
                  transition={{ duration: 0.28, ease: EDITORIAL_EASE }}
                  className="absolute right-3 top-10 z-30 w-[228px] max-w-[calc(100%-24px)] rounded-2xl border border-white/12 bg-[#1B2220] p-3 text-left shadow-[0_20px_44px_-12px_rgba(0,0,0,0.7)] sm:w-[246px]"
                >
                  <div
                    ref={zipRowRef}
                    className="flex items-center justify-between gap-2.5 rounded-xl bg-white/[0.06] p-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#EAB308]/15 text-[#FACC15]">
                        <FolderGlyph className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate font-mono text-[11px] font-medium text-[#F1F5F3]">
                          khudse-extension.zip
                        </p>
                        <p className="text-[10px] text-[#8FA59E]">
                          138 KB · Done
                        </p>
                      </div>
                    </div>
                    <CheckCircleIcon className="h-4 w-4 shrink-0 text-[#34D399]" />
                  </div>

                  <AnimatePresence>
                    {unzipped && (
                      <motion.div
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.25, ease: EDITORIAL_EASE }}
                        className="mt-2 flex items-center gap-1.5 rounded-lg border border-[#34D399]/25 bg-[#34D399]/10 px-2.5 py-1.5 text-[10px] font-medium text-[#A7F3D0]"
                      >
                        <FolderGlyph className="h-3 w-3 shrink-0 text-[#34D399]" />
                        <span className="truncate font-mono">
                          Unzipped → khudse-extension/
                        </span>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Step 4: Live miniature replica of the real KhudSe Extension Popup */}
            <AnimatePresence>
              {step === 4 && showPopup && (
                <motion.div
                  initial={{ opacity: 0, y: -8, scale: 0.94 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -6, scale: 0.96 }}
                  transition={{ duration: 0.3, ease: EDITORIAL_EASE }}
                  className="absolute right-3 top-10 z-30 w-[204px] max-w-[calc(100%-24px)] rounded-2xl border border-[#E6E3DC] bg-[#F6F5F1] p-2.5 text-left text-[#141517] shadow-[0_24px_50px_-12px_rgba(0,0,0,0.65)] sm:right-8 sm:w-[216px]"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#1B4D3E] text-[#FCFBF9]">
                        <KhudSeMark className="h-3 w-3" />
                      </span>
                      <div>
                        <p className="text-[10.5px] font-bold leading-tight">
                          KhudSe
                        </p>
                        <p className="text-[8.5px] text-[#78716C]">
                          Active on checkouts
                        </p>
                      </div>
                    </div>
                    <span className="flex h-3.5 w-6 items-center justify-end rounded-full bg-[#1B4D3E] p-0.5">
                      <span className="h-2.5 w-2.5 rounded-full bg-[#FCFBF9]" />
                    </span>
                  </div>

                  <div className="mt-1.5 rounded-xl border border-[#E6E3DC] bg-[#FCFBF9] p-1.5">
                    <div className="flex items-center justify-between gap-1 text-[9px]">
                      <span className="inline-flex items-center gap-1 font-semibold">
                        <span className="h-1.5 w-1.5 rounded-full bg-[#1B4D3E]" />
                        Your Cloned Voice
                      </span>
                      <span className="text-[8px] font-semibold text-[#1B4D3E]">
                        Clone
                      </span>
                    </div>
                    <p className="mt-1 border-t border-[#ECE9E1] pt-1 text-[8.5px] text-[#57534E]">
                      <strong className="font-mono text-[#141517]">
                        ₹1,499
                      </strong>{" "}
                      saved · 1 pause
                    </p>
                  </div>

                  <div className="mt-1.5 rounded-xl border border-[#E6E3DC] bg-[#FCFBF9] p-1.5">
                    <p className="text-[8.5px] font-semibold text-[#57534E]">
                      Only pause above
                    </p>
                    <div className="mt-1 grid grid-cols-4 gap-0.5 rounded-full bg-[#EFECE5] p-0.5 text-center text-[8px] font-semibold">
                      <span className="rounded-full bg-[#FCFBF9] py-0.5 text-[#141517] shadow-xs">
                        All
                      </span>
                      <span className="py-0.5 text-[#57534E]">₹500</span>
                      <span className="py-0.5 text-[#57534E]">₹1k</span>
                      <span className="py-0.5 text-[#57534E]">₹2.5k</span>
                    </div>
                    <div className="mt-1 flex items-center gap-1">
                      <span className="flex-1 rounded-md border border-[#E6E3DC] bg-[#F6F5F1] px-1.5 py-0.5 text-[7.5px] text-[#9C958B]">
                        Custom ₹ (e.g. 100)
                      </span>
                      <span className="rounded-md bg-[#1B4D3E] px-1.5 py-0.5 text-[7.5px] font-semibold text-[#FCFBF9]">
                        Set
                      </span>
                    </div>
                  </div>

                  <div className="mt-1.5 flex items-center justify-between rounded-xl border border-[#E6E3DC] bg-[#FCFBF9] px-2 py-1 text-[8px]">
                    <span className="truncate font-medium text-[#57534E]">
                      Snooze for 1 hour
                    </span>
                    <span className="flex h-3 w-5 items-center rounded-full bg-[#D6D2C9] p-0.5">
                      <span className="h-2 w-2 rounded-full bg-[#FCFBF9]" />
                    </span>
                  </div>

                  <div className="mt-1.5 rounded-full bg-[#141517] py-1.5 text-center text-[8.5px] font-semibold text-[#FCFBF9]">
                    Open KhudSe Dashboard
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Viewport content area */}
          <div className="relative flex-1 overflow-hidden bg-[#171E1C]">
            {!isExtensionsTab ? (
              /* Clean storefront / KhudSe backdrop for Step 0 & Step 4 */
              <div className="flex h-full flex-col items-center justify-center gap-3 bg-[#F6F5F1] px-6 text-center text-[#141517]">
                <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#1B4D3E] text-[#FCFBF9] shadow-[0_12px_28px_-10px_rgba(27,77,62,0.5)]">
                  <KhudSeMark className="h-5 w-5" />
                </span>
                <p className="font-serif text-xl text-[#141517]">
                  {step === 0
                    ? "KhudSe for Chrome"
                    : "Ready on Amazon, Flipkart & Meesho"}
                </p>
                <p className="max-w-xs text-xs text-[#57534E]">
                  {step === 0
                    ? "Downloading khudse-extension.zip (MV3)…"
                    : "Click the pinned KhudSe icon anytime to set your custom ₹ threshold or snooze."}
                </p>
                {step === 0 && (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#141517] px-4 py-1.5 text-[11px] font-semibold text-[#FCFBF9]">
                    <PuzzleIcon className="h-3 w-3 text-[#34D399]" />
                    <span>{t.extension.downloadBtn}</span>
                  </span>
                )}
              </div>
            ) : step === 1 ? (
              /* Step 1: Dark Chrome New Tab while typing chrome://extensions */
              <div className="flex h-full flex-col items-center justify-center bg-[#182420] text-center">
                <p className="font-sans text-3xl font-semibold tracking-tight text-white/85">
                  Chrome
                </p>
                <div className="mt-4 h-7 w-56 rounded-full border border-white/10 bg-white/[0.06]" />
              </div>
            ) : (
              /* Steps 2 & 3: Authentic dark chrome://extensions page */
              <div className="flex h-full flex-col bg-[#161C1A] text-[#E6EEEC]">
                {/* chrome://extensions top header */}
                <div className="flex items-center justify-between gap-3 border-b border-white/[0.07] px-4 py-2.5">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#233831] text-[#6EE7B7]">
                      <PuzzleIcon className="h-3.5 w-3.5" />
                    </span>
                    <span className="truncate text-xs font-semibold tracking-tight">
                      Extensions
                    </span>
                  </div>

                  <div className="hidden max-w-[190px] flex-1 items-center gap-1.5 rounded-full bg-[#222B28] px-3 py-1 text-[10px] text-[#8FA59E] sm:flex">
                    <span>⌕</span>
                    <span>Search extensions</span>
                  </div>

                  <div
                    ref={devToggleRef}
                    className="flex shrink-0 items-center gap-2 text-[10.5px] font-medium text-[#B8CAC4]"
                  >
                    <span>Developer mode</span>
                    <div
                      className={`relative h-4 w-8 rounded-full transition-colors duration-250 ${
                        devModeOn ? "bg-[#34D399]" : "bg-[#3A4642]"
                      }`}
                    >
                      <motion.span
                        animate={{ x: devModeOn ? 17 : 2 }}
                        transition={{ duration: 0.24, ease: EDITORIAL_EASE }}
                        className="absolute top-0.5 block h-3 w-3 rounded-full bg-[#111917] shadow-xs"
                      />
                    </div>
                  </div>
                </div>

                {/* Developer mode toolbar */}
                <AnimatePresence>
                  {devModeOn && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.26, ease: EDITORIAL_EASE }}
                      className="overflow-hidden border-b border-white/[0.07] bg-[#1A2220]"
                    >
                      <div className="flex flex-wrap items-center gap-1.5 px-3 py-2 sm:gap-2 sm:px-4">
                        <div
                          ref={loadBtnRef}
                          className={`whitespace-nowrap rounded-full border px-2.5 py-1 text-[10px] font-medium transition-colors sm:px-3 sm:text-[10.5px] ${
                            step === 3 && !installed
                              ? "border-[#34D399]/70 bg-[#34D399]/15 text-[#A7F3D0]"
                              : "border-white/15 bg-white/[0.04] text-[#D7E3DF]"
                          }`}
                        >
                          Load unpacked
                        </div>
                        <div className="whitespace-nowrap rounded-full border border-white/12 px-2.5 py-1 text-[10px] text-[#8FA59E] sm:px-3 sm:text-[10.5px]">
                          Pack extension
                        </div>
                        <div className="whitespace-nowrap rounded-full border border-white/12 px-2.5 py-1 text-[10px] text-[#8FA59E] sm:px-3 sm:text-[10.5px]">
                          Update
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* Sidebar + All extensions grid */}
                <div className="relative flex min-h-0 flex-1">
                  {/* Left sidebar */}
                  <div className="hidden w-36 shrink-0 flex-col gap-1 border-r border-white/[0.06] p-2.5 text-[10.5px] sm:flex">
                    <div className="flex items-center gap-2 rounded-full bg-[#223B33] px-3 py-1.5 font-medium text-[#A7F3D0]">
                      <PuzzleIcon className="h-3 w-3 shrink-0" />
                      <span>My extensions</span>
                    </div>
                    <div className="px-3 py-1.5 text-[#8FA59E]">
                      Keyboard shortcuts
                    </div>
                  </div>

                  {/* Main grid */}
                  <div className="flex-1 p-4 text-left">
                    <div className="mb-3 flex items-center justify-between text-[10.5px]">
                      <span className="font-medium text-[#9CB2AA]">
                        All extensions
                      </span>
                      <span className="hidden items-center gap-1.5 text-[10px] text-[#7D928B] sm:inline-flex">
                        <span>Pin new extensions to toolbar</span>
                        <span className="inline-flex h-3.5 w-6 items-center justify-end rounded-full bg-[#34D399] p-0.5">
                          <span className="h-2.5 w-2.5 rounded-full bg-[#111917]" />
                        </span>
                      </span>
                    </div>

                    <AnimatePresence mode="wait">
                      {installed ? (
                        <motion.div
                          key="khudse-ext-card"
                          initial={{ opacity: 0, y: 8, scale: 0.97 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          transition={{ duration: 0.32, ease: EDITORIAL_EASE }}
                          className="max-w-[295px] rounded-xl border border-white/10 bg-[#1F2724] p-3.5 shadow-[0_12px_28px_-14px_rgba(0,0,0,0.65)]"
                        >
                          <div className="flex items-start gap-2.5">
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#1B4D3E] text-[#FCFBF9]">
                              <KhudSeMark className="h-4 w-4" />
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-baseline gap-1.5">
                                <p className="truncate text-[11px] font-semibold text-[#F1F5F3]">
                                  KhudSe - Your Inner Voice
                                </p>
                                <span className="font-mono text-[9.5px] text-[#8FA59E]">
                                  1.6.0
                                </span>
                              </div>
                              <p className="mt-1 line-clamp-2 text-[9.5px] leading-relaxed text-[#9CB2AA]">
                                Pauses impulse checkouts on any website and starts
                                a live call in your own inner voice.
                              </p>
                            </div>
                          </div>

                          <div className="mt-3 flex items-center justify-between border-t border-white/[0.06] pt-2.5">
                            <div className="flex items-center gap-1.5 text-[9.5px] font-medium">
                              <span className="rounded-full border border-white/15 px-2.5 py-0.5 text-[#A7F3D0]">
                                Details
                              </span>
                              <span className="rounded-full border border-white/15 px-2.5 py-0.5 text-[#D7E3DF]">
                                Remove
                              </span>
                            </div>
                            <span className="inline-flex h-4 w-7 items-center justify-end rounded-full bg-[#34D399] p-0.5">
                              <span className="h-3 w-3 rounded-full bg-[#111917]" />
                            </span>
                          </div>
                        </motion.div>
                      ) : (
                        <motion.div
                          key="empty-ext-grid"
                          initial={{ opacity: 0.4 }}
                          animate={{ opacity: 1 }}
                          exit={{ opacity: 0 }}
                          className="flex h-28 items-center justify-center rounded-xl border border-dashed border-white/12 bg-white/[0.02] px-4 text-center text-[11px] text-[#7D928B]"
                        >
                          {devModeOn
                            ? "Click Load unpacked → select khudse-extension/"
                            : "Turn on Developer mode to load an unpacked extension"}
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>

                  {/* Step 3: Clean dark native folder picker sheet (zero personal paths) */}
                  <AnimatePresence>
                    {showPicker && (
                      <motion.div
                        key="folder-picker"
                        initial={{ opacity: 0, scale: 0.95, y: 10 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.96, y: 6 }}
                        transition={{ duration: 0.24, ease: EDITORIAL_EASE }}
                        className="absolute inset-x-4 bottom-3 top-3 z-30 mx-auto flex max-w-[360px] flex-col justify-between rounded-xl border border-white/15 bg-[#1B201E] p-3 text-left shadow-[0_24px_54px_-12px_rgba(0,0,0,0.85)]"
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2 text-[10.5px] font-medium text-[#E6EEEC]">
                            <span className="truncate">
                              Select the extension directory
                            </span>
                            <span className="shrink-0 font-mono text-[9.5px] text-[#8FA59E]">
                              Downloads › khudse-extension
                            </span>
                          </div>
                          <div className="mt-2 space-y-1 font-mono text-[10px]">
                            <div className="flex items-center gap-2 rounded-md bg-white/[0.04] px-2 py-1 text-[#D7E3DF]">
                              <FolderGlyph className="h-3.5 w-3.5 text-[#FACC15]" />
                              <span>call</span>
                            </div>
                            <div className="flex items-center gap-2 rounded-md bg-white/[0.04] px-2 py-1 text-[#D7E3DF]">
                              <FolderGlyph className="h-3.5 w-3.5 text-[#FACC15]" />
                              <span>icons</span>
                            </div>
                            <div className="flex items-center gap-2 rounded-md px-2 py-1 text-[#9CB2AA]">
                              <span className="w-3.5 text-center text-[9px] text-[#6EE7B7]">
                                {`{}`}
                              </span>
                              <span>manifest.json</span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center justify-end gap-2 border-t border-white/10 pt-2">
                          <div
                            ref={selectFolderBtnRef}
                            className="rounded-md bg-[#34D399] px-3 py-1 text-[10px] font-semibold text-[#0E1714]"
                          >
                            Select Folder
                          </div>
                          <span className="rounded-md border border-white/15 px-2.5 py-1 text-[10px] text-[#9CB2AA]">
                            Cancel
                          </span>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* Chrome bottom-left "Extension loaded" toast */}
                  <AnimatePresence>
                    {showToast && (
                      <motion.div
                        key="loaded-toast"
                        initial={{ opacity: 0, y: 12 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: 8 }}
                        transition={{ duration: 0.25, ease: EDITORIAL_EASE }}
                        className="absolute bottom-3 left-3 z-30 rounded-lg border border-white/10 bg-[#26312D] px-3 py-1.5 text-[10.5px] font-medium text-[#ECFDF5] shadow-lg"
                      >
                        Extension loaded
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </div>
            )}
          </div>

          {/* Click ripple + pointer cursor inside camera space */}
          {!prefersReduced && (
            <div className="pointer-events-none absolute inset-0 z-40 overflow-hidden">
              <AnimatePresence>
                {clickPulse && (
                  <motion.span
                    key={clickPulse.id}
                    initial={{ scale: 0.35, opacity: 0.9 }}
                    animate={{ scale: 1.9, opacity: 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.45, ease: EDITORIAL_EASE }}
                    style={{ left: clickPulse.x - 14, top: clickPulse.y - 14 }}
                    className="absolute h-7 w-7 rounded-full border-2 border-[#34D399]"
                  />
                )}
              </AnimatePresence>
              <motion.div
                animate={{
                  x: cursorPos.x,
                  y: cursorPos.y,
                  scale: cursorPressing ? 0.86 : 1,
                  opacity: cursorVisible ? 1 : 0,
                }}
                transition={{
                  x: { duration: 0.56, ease: EDITORIAL_EASE },
                  y: { duration: 0.56, ease: EDITORIAL_EASE },
                  scale: { duration: 0.12, ease: "easeOut" },
                  opacity: { duration: 0.2 },
                }}
                className="absolute left-0 top-0 -translate-x-1 -translate-y-1 drop-shadow-[0_4px_10px_rgba(0,0,0,0.45)]"
              >
                <CursorPointerIcon className="h-5 w-5" />
              </motion.div>
            </div>
          )}
        </motion.div>
      </div>

      {/* 5 synced clickable step pills */}
      <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5">
        {stepPills.map((item) => {
          const active = step === item.step;
          return (
            <button
              key={item.step}
              type="button"
              onClick={() => jumpTo(item.step)}
              className={`rounded-full px-3 py-1.5 text-[11px] font-medium transition-all ${
                active
                  ? "bg-[#0F1412] text-[#F3F6F4] shadow-[0_6px_14px_-8px_rgba(15,20,18,0.4)] dark:bg-[#34D399] dark:text-[#090C0B]"
                  : "border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
