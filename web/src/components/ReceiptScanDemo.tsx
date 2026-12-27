import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useI18n } from "../i18n/I18nContext";
import { CheckCircleIcon, ReceiptIcon } from "./Icons";
import { EDITORIAL_EASE } from "./MotionPrimitives";

type ScanPhase = "drop" | "scan" | "extracted";

const SCAN_TIMINGS: Array<{ phase: ScanPhase; duration: number }> = [
  { phase: "drop", duration: 1300 },
  { phase: "scan", duration: 1500 },
  { phase: "extracted", duration: 2200 },
];

export function ReceiptScanDemo() {
  const { t } = useI18n();
  const prefersReduced = useReducedMotion();
  const [phase, setPhase] = useState<ScanPhase>(
    prefersReduced ? "extracted" : "drop"
  );

  useEffect(() => {
    if (prefersReduced) {
      setPhase("extracted");
      return;
    }

    const idx = SCAN_TIMINGS.findIndex((p) => p.phase === phase);
    const active = SCAN_TIMINGS[idx >= 0 ? idx : 0];
    const next = SCAN_TIMINGS[(idx + 1) % SCAN_TIMINGS.length].phase;
    const timer = window.setTimeout(() => setPhase(next), active.duration);
    return () => window.clearTimeout(timer);
  }, [phase, prefersReduced]);

  return (
    <div
      className="khudse-stage-amber relative h-[172px] w-full overflow-hidden rounded-2xl select-none"
      aria-label="Receipt scanning preview"
    >
      {/* Receipt card dropping into center frame */}
      <motion.div
        initial={false}
        animate={
          phase === "drop"
            ? { y: 0, opacity: 1, scale: 1 }
            : phase === "scan"
              ? { y: 0, opacity: 1, scale: 1 }
              : { y: -4, opacity: 0.55, scale: 0.96 }
        }
        transition={{ duration: 0.55, ease: EDITORIAL_EASE }}
        className="absolute left-1/2 top-4 w-[212px] -translate-x-1/2 overflow-hidden rounded-xl border border-[#E6E0D3] bg-[#FCFBF9] p-3.5 shadow-[0_12px_28px_-14px_rgba(20,21,23,0.18)]"
      >
        <div className="flex items-center justify-between text-[11px] font-medium text-[#57534E]">
          <span className="inline-flex items-center gap-1.5 text-[#141517]">
            <ReceiptIcon className="h-3.5 w-3.5 text-[#1B4D3E]" />
            Cafe Bistro
          </span>
          <span className="rounded-full bg-[#F2F0EA] px-1.5 py-0.5 text-[10px] font-mono text-[#57534E]">
            UPI
          </span>
        </div>

        <p className="mt-2 font-mono text-xl font-semibold tabular-nums text-[#141517]">
          ₹480
        </p>
        <p className="mt-0.5 text-[10px] text-[#78716C]">
          Paid via UPI · Today, 9:42 PM
        </p>

        <div className="mt-2.5 space-y-1.5 border-t border-dashed border-[#E6E3DC] pt-2">
          <div className="h-1.5 w-3/4 rounded-full bg-[#EAE7DF]" />
          <div className="h-1.5 w-1/2 rounded-full bg-[#EAE7DF]" />
        </div>

        {/* Emerald horizontal laser sweep */}
        <AnimatePresence>
          {phase === "scan" && !prefersReduced && (
            <motion.div
              key="laser"
              initial={{ top: "14%", opacity: 0.9 }}
              animate={{ top: "86%", opacity: [0.95, 1, 0.9] }}
              exit={{ opacity: 0 }}
              transition={{ duration: 1.35, ease: "easeInOut" }}
              className="pointer-events-none absolute inset-x-0 h-0.5 bg-[#1B4D3E] shadow-[0_0_12px_#34D399,0_0_4px_#34D399]"
            />
          )}
        </AnimatePresence>
      </motion.div>

      {/* Extracted pills popping in cleanly */}
      <AnimatePresence>
        {phase === "extracted" && (
          <motion.div
            key="extracted-pills"
            initial={{ opacity: 0, y: 10, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6 }}
            transition={{ duration: 0.35, ease: EDITORIAL_EASE }}
            className="absolute inset-x-3 bottom-4 flex flex-col items-center gap-1.5"
          >
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E6E3DC] bg-[#FCFBF9] px-3 py-1 text-[11px] font-semibold text-[#141517] shadow-[0_8px_20px_-10px_rgba(20,21,23,0.2)]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#1B4D3E]" />
              <span className="tabular-nums">{t.vault.receiptExtracted}</span>
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-[#1B4D3E] px-3 py-1 text-[10px] font-medium text-[#FCFBF9] shadow-[0_8px_18px_-8px_rgba(27,77,62,0.45)]">
              <CheckCircleIcon className="h-3 w-3 text-[#34D399]" />
              <span>{t.vault.receiptAdded}</span>
            </span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Subtle ticking bottom bar */}
      <div className="absolute inset-x-0 bottom-0 h-1 bg-[#E6DDD0]">
        <motion.div
          animate={{
            scaleX: phase === "drop" ? 0.25 : phase === "scan" ? 0.68 : 1,
          }}
          transition={{ duration: 0.65, ease: EDITORIAL_EASE }}
          className="h-full origin-left bg-[#1B4D3E]"
        />
      </div>
    </div>
  );
}

