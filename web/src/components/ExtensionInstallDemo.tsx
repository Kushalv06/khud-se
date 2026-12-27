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

type ExtStep = 0 | 1 | 2 | 3;

const STEP_DURATIONS: Record<ExtStep, number> = {
  0: 2200,
  1: 2200,
  2: 2200,
  3: 2400,
};

interface ExtensionInstallDemoProps {
  replaySignal?: number;
}

export function ExtensionInstallDemo({
  replaySignal = 0,
}: ExtensionInstallDemoProps) {
  const { t } = useI18n();
  const prefersReduced = useReducedMotion();
  const [step, setStep] = useState<ExtStep>(prefersReduced ? 3 : 0);
  const [runKey, setRunKey] = useState(0);
  const [devModeOn, setDevModeOn] = useState(prefersReduced ?? false);
  const [installed, setInstalled] = useState(prefersReduced ?? false);
  const [showPicker, setShowPicker] = useState(false);
  const [downloadChip, setDownloadChip] = useState(false);
  const [clickPulse, setClickPulse] = useState<{
    id: number;
    x: number;
    y: number;
  } | null>(null);

  const frameRef = useRef<HTMLDivElement | null>(null);
  const downloadBtnRef = useRef<HTMLDivElement | null>(null);
  const devToggleRef = useRef<HTMLDivElement | null>(null);
  const loadBtnRef = useRef<HTMLDivElement | null>(null);
  const [cursorPos, setCursorPos] = useState({ x: 0, y: 0 });
  const [cursorVisible, setCursorVisible] = useState(false);
  const pulseIdRef = useRef(1);

  useEffect(() => {
    if (replaySignal > 0 && !prefersReduced) {
      setStep(0);
      setRunKey((k) => k + 1);
    }
  }, [replaySignal, prefersReduced]);

  const measureCenter = useCallback((el: HTMLElement | null) => {
    const frame = frameRef.current;
    if (!frame || !el) return null;
    const fr = frame.getBoundingClientRect();
    const er = el.getBoundingClientRect();
    return {
      x: er.left - fr.left + er.width * 0.5,
      y: er.top - fr.top + er.height * 0.5,
    };
  }, []);

  const syncCursor = useCallback(
    (s: ExtStep) => {
      const frame = frameRef.current;
      if (!frame) return;
      const fr = frame.getBoundingClientRect();

      if (s === 0) {
        setCursorVisible(true);
        const pt = measureCenter(downloadBtnRef.current);
        setCursorPos(pt ?? { x: fr.width * 0.5, y: fr.height * 0.62 });
      } else if (s === 1) {
        setCursorVisible(true);
        setCursorPos({ x: fr.width * 0.45, y: 20 });
      } else if (s === 2) {
        setCursorVisible(true);
        const pt = measureCenter(devToggleRef.current);
        setCursorPos(pt ?? { x: fr.width * 0.85, y: 74 });
      } else {
        setCursorVisible(!installed);
        const pt = measureCenter(loadBtnRef.current);
        setCursorPos(pt ?? { x: fr.width * 0.18, y: 118 });
      }
    },
    [measureCenter, installed]
  );

  useLayoutEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    syncCursor(step);
    const ro = new ResizeObserver(() => syncCursor(step));
    ro.observe(frame);
    return () => ro.disconnect();
  }, [step, syncCursor]);

  useEffect(() => {
    if (prefersReduced) {
      setStep(3);
      setDevModeOn(true);
      setInstalled(true);
      setShowPicker(false);
      return;
    }

    const timers: number[] = [];
    setClickPulse(null);

    if (step === 0) {
      setDevModeOn(false);
      setInstalled(false);
      setShowPicker(false);
      setDownloadChip(false);
      timers.push(
        window.setTimeout(() => {
          const pt = measureCenter(downloadBtnRef.current);
          if (pt) setClickPulse({ id: pulseIdRef.current++, x: pt.x, y: pt.y });
          setDownloadChip(true);
        }, 950)
      );
    } else if (step === 1) {
      setDevModeOn(false);
      setInstalled(false);
      setShowPicker(false);
      setDownloadChip(true);
    } else if (step === 2) {
      setDevModeOn(false);
      setInstalled(false);
      setShowPicker(false);
      setDownloadChip(false);
      timers.push(
        window.setTimeout(() => {
          const pt = measureCenter(devToggleRef.current);
          if (pt) setClickPulse({ id: pulseIdRef.current++, x: pt.x, y: pt.y });
          setDevModeOn(true);
        }, 850)
      );
    } else if (step === 3) {
      setDevModeOn(true);
      setInstalled(false);
      setShowPicker(false);
      timers.push(
        window.setTimeout(() => {
          const pt = measureCenter(loadBtnRef.current);
          if (pt) setClickPulse({ id: pulseIdRef.current++, x: pt.x, y: pt.y });
          setShowPicker(true);
        }, 620)
      );
      timers.push(
        window.setTimeout(() => {
          setShowPicker(false);
          setInstalled(true);
        }, 1480)
      );
    }

    const next = ((step + 1) % 4) as ExtStep;
    timers.push(
      window.setTimeout(() => setStep(next), STEP_DURATIONS[step])
    );

    return () => {
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [step, runKey, prefersReduced, measureCenter]);

  const jumpTo = (target: ExtStep) => {
    setStep(target);
    setRunKey((k) => k + 1);
  };

  const stepLabels: Array<{ step: ExtStep; label: string }> = [
    { step: 0, label: `1. ${t.extension.step1}` },
    { step: 1, label: `2. ${t.extension.step2}` },
    { step: 2, label: `3. ${t.extension.step3}` },
    { step: 3, label: `4. ${t.extension.step4}` },
  ];

  return (
    <div className="khudse-stage-stone rounded-[24px] p-3 sm:p-4">
      <div
        ref={frameRef}
        className="khudse-browser relative h-[300px] w-full overflow-hidden rounded-[18px] select-none sm:h-[320px]"
      >
        {/* Chrome top bar */}
        <div className="flex h-10 items-center justify-between gap-2 border-b border-[#E2E4E6] bg-[#EFF1F3] px-3.5">
          <div className="flex items-center gap-1.5" aria-hidden="true">
            <span className="h-2.5 w-2.5 rounded-full bg-[#CBD0D5]" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#CBD0D5]" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#CBD0D5]" />
          </div>

          <div className="max-w-[220px] flex-1 truncate rounded-md border border-[#E0E2E5] bg-[#FCFBF9] px-3 py-0.5 text-center font-mono text-[11px] text-[#57534E]">
            {step === 0 ? "khudse.app / extension" : "chrome://extensions"}
          </div>

          <div className="flex w-8 items-center justify-end">
            <AnimatePresence>
              {installed && (
                <motion.span
                  key="toolbar-icon"
                  initial={{ scale: 0.4, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.4, opacity: 0 }}
                  transition={{ duration: 0.35, ease: EDITORIAL_EASE }}
                  className="flex h-6 w-6 items-center justify-center rounded-full bg-[#1B4D3E] text-[#FCFBF9] ring-4 ring-[#34D399]/30"
                  aria-hidden="true"
                >
                  <KhudSeMark className="h-3.5 w-3.5" />
                </motion.span>
              )}
            </AnimatePresence>
          </div>
        </div>

        {/* Body */}
        <div className="relative h-[calc(100%-2.5rem)] bg-[#FCFBF9] p-4 sm:p-5">
          {step === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
              <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#E8F3EE] text-[#1B4D3E]">
                <KhudSeMark className="h-5 w-5" />
              </span>
              <p className="font-serif text-xl text-[#141517]">
                KhudSe for Chrome
              </p>
              <div
                ref={downloadBtnRef}
                className="inline-flex items-center gap-2 rounded-full bg-[#141517] px-5 py-2.5 text-xs font-semibold text-[#FCFBF9] shadow-[0_8px_20px_-8px_rgba(20,21,23,0.35)]"
              >
                <PuzzleIcon className="h-3.5 w-3.5 text-[#34D399]" />
                <span>{t.extension.downloadBtn}</span>
              </div>
              <AnimatePresence>
                {downloadChip && (
                  <motion.div
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.3, ease: EDITORIAL_EASE }}
                    className="absolute bottom-3 left-3 inline-flex items-center gap-2 rounded-lg border border-[#E2E4E6] bg-[#F4F5F6] px-3 py-1.5 text-[11px] font-medium text-[#141517]"
                  >
                    <CheckCircleIcon className="h-3.5 w-3.5 text-[#1B4D3E]" />
                    <span className="font-mono">khudse-ext.zip</span>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          ) : (
            <div className="flex h-full flex-col gap-3">
              {/* chrome://extensions header */}
              <div className="flex items-center justify-between border-b border-[#EAECED] pb-2.5">
                <div className="flex items-center gap-2">
                  <PuzzleIcon className="h-4 w-4 text-[#57534E]" />
                  <span className="text-xs font-semibold text-[#141517]">
                    Extensions
                  </span>
                </div>

                <div
                  ref={devToggleRef}
                  className="flex items-center gap-2 text-[11px] font-medium text-[#57534E]"
                >
                  <span>Developer mode</span>
                  <div
                    className={`relative h-5 w-9 rounded-full transition-colors duration-250 ${
                      devModeOn ? "bg-[#1B4D3E]" : "bg-[#CBD0D5]"
                    }`}
                  >
                    <motion.span
                      animate={{ x: devModeOn ? 16 : 2 }}
                      transition={{ duration: 0.25, ease: EDITORIAL_EASE }}
                      className="absolute top-0.5 block h-4 w-4 rounded-full bg-white shadow-sm"
                    />
                  </div>
                </div>
              </div>

              {/* Developer toolbar row */}
              <AnimatePresence>
                {devModeOn && (
                  <motion.div
                    initial={{ opacity: 0, y: -8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.28, ease: EDITORIAL_EASE }}
                    className="flex flex-wrap items-center gap-2"
                  >
                    <div
                      ref={loadBtnRef}
                      className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        step === 3 && !installed
                          ? "border-[#1B4D3E] bg-[#E8F3EE] text-[#1B4D3E]"
                          : "border-[#D6D9DD] bg-[#F5F6F7] text-[#141517]"
                      }`}
                    >
                      Load unpacked
                    </div>
                    <div className="rounded-md border border-[#E2E4E6] bg-[#FCFBF9] px-2.5 py-1 text-[11px] text-[#78716C]">
                      Pack extension
                    </div>
                    <div className="rounded-md border border-[#E2E4E6] bg-[#FCFBF9] px-2.5 py-1 text-[11px] text-[#78716C]">
                      Update
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Grid area */}
              <div className="relative flex flex-1 items-center justify-center rounded-xl border border-dashed border-[#DFE2E6] bg-[#F7F8F9] p-3">
                <AnimatePresence mode="wait">
                  {installed ? (
                    <motion.div
                      key="ext-card"
                      initial={{ opacity: 0, scale: 0.94, y: 6 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      transition={{ duration: 0.35, ease: EDITORIAL_EASE }}
                      className="flex w-full max-w-[260px] items-center justify-between gap-3 rounded-xl border border-[#DCE6E0] bg-[#FCFBF9] p-3.5 shadow-[0_10px_24px_-12px_rgba(27,77,62,0.22)]"
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#1B4D3E] text-[#FCFBF9]">
                          <KhudSeMark className="h-4 w-4" />
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-[#141517]">
                            KhudSe · Inner Voice
                          </p>
                          <p className="text-[10px] text-[#57534E]">v1.0 · MV3</p>
                        </div>
                      </div>
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#E8F3EE] px-2 py-0.5 text-[10px] font-semibold text-[#1B4D3E]">
                        <span className="h-1.5 w-1.5 rounded-full bg-[#1B4D3E]" />
                        {t.extension.activeLabel}
                      </span>
                    </motion.div>
                  ) : (
                    <motion.p
                      key="empty-grid"
                      initial={{ opacity: 0.5 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      className="text-[11px] text-[#78716C]"
                    >
                      {devModeOn ? "Select khudse-extension/" : "No unpacked extensions yet"}
                    </motion.p>
                  )}
                </AnimatePresence>

                {/* Mini folder picker sheet */}
                <AnimatePresence>
                  {showPicker && (
                    <motion.div
                      key="folder-picker"
                      initial={{ opacity: 0, scale: 0.94, y: 10 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.96, y: 6 }}
                      transition={{ duration: 0.25, ease: EDITORIAL_EASE }}
                      className="absolute inset-x-4 bottom-3 rounded-xl border border-[#CBD0D5] bg-[#FCFBF9] p-3 shadow-[0_14px_30px_-10px_rgba(20,21,23,0.28)]"
                    >
                      <p className="text-[10px] font-medium text-[#78716C]">
                        Select extension folder
                      </p>
                      <div className="mt-1.5 flex items-center justify-between rounded-lg bg-[#E8F3EE] px-2.5 py-1.5 text-[11px] font-mono font-medium text-[#1B4D3E]">
                        <span>khudse-extension/</span>
                        <CheckCircleIcon className="h-3.5 w-3.5 text-[#1B4D3E]" />
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          )}
        </div>

        {/* Click ripple + ref-tracked cursor */}
        {!prefersReduced && (
          <div className="pointer-events-none absolute inset-0 z-30 overflow-hidden">
            <AnimatePresence>
              {clickPulse && (
                <motion.span
                  key={clickPulse.id}
                  initial={{ scale: 0.35, opacity: 0.85 }}
                  animate={{ scale: 1.8, opacity: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.45, ease: EDITORIAL_EASE }}
                  style={{ left: clickPulse.x - 14, top: clickPulse.y - 14 }}
                  className="absolute h-7 w-7 rounded-full border-2 border-[#1B4D3E]"
                />
              )}
            </AnimatePresence>
            <motion.div
              animate={{
                x: cursorPos.x,
                y: cursorPos.y,
                opacity: cursorVisible ? 1 : 0,
              }}
              transition={{ duration: 0.58, ease: EDITORIAL_EASE }}
              className="absolute left-0 top-0 -translate-x-1 -translate-y-1 drop-shadow-[0_3px_8px_rgba(20,21,23,0.26)]"
            >
              <CursorPointerIcon className="h-5 w-5" />
            </motion.div>
          </div>
        )}
      </div>

      {/* 4 synced clickable step pills */}
      <div className="mt-3 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
        {stepLabels.map((item) => {
          const active = step === item.step;
          return (
            <button
              key={item.step}
              type="button"
              onClick={() => jumpTo(item.step)}
              className={`rounded-full px-2.5 py-1.5 text-[11px] font-medium transition-all ${
                active
                  ? "bg-[#141517] text-[#FCFBF9] shadow-[0_6px_14px_-8px_rgba(20,21,23,0.4)]"
                  : "border border-[#D7DCDE] bg-[#FCFBF9]/80 text-[#57534E] hover:bg-[#FCFBF9] hover:text-[#141517]"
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

