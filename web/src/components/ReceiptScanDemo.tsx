import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useI18n } from "../i18n/I18nContext";
import { CheckCircleIcon } from "./Icons";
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
      className="relative h-[196px] w-full overflow-hidden rounded-2xl border border-[#2563EB]/30 bg-gradient-to-br from-[#1D4ED8] via-[#2563EB] to-[#1E40AF] select-none"
      aria-label="super.money UPI receipt scanning preview"
    >
      {/* Top receipt dispenser slot */}
      <div className="mx-auto mt-3 h-2 w-[238px] rounded-full bg-[#172554]/80" />

      {/* Realistic super.money receipt slip */}
      <motion.div
        initial={false}
        animate={
          phase === "extracted"
            ? { y: -6, opacity: 0.52, scale: 0.96 }
            : { y: 0, opacity: 1, scale: 1 }
        }
        transition={{ duration: 0.5, ease: EDITORIAL_EASE }}
        className="relative mx-auto -mt-1 w-[224px] overflow-hidden rounded-t-sm bg-white px-3.5 pb-3 pt-2.5 text-[#0F172A] shadow-[0_14px_32px_-12px_rgba(15,23,42,0.55)]"
        style={{
          clipPath:
            "polygon(0 0, 100% 0, 100% 93%, 95% 100%, 90% 93%, 85% 100%, 80% 93%, 75% 100%, 70% 93%, 65% 100%, 60% 93%, 55% 100%, 50% 93%, 45% 100%, 40% 93%, 35% 100%, 30% 93%, 25% 100%, 20% 93%, 15% 100%, 10% 93%, 5% 100%, 0 93%)",
        }}
      >
        <div className="flex items-start justify-between">
          <div>
            <div className="flex items-center gap-1.5">
              <span className="flex h-3.5 w-3.5 items-center justify-center rounded-[4px] bg-[#2563EB] text-[8px] font-bold text-white">
                S
              </span>
              <span className="text-[10px] font-bold tracking-tight text-[#0F172A]">
                super.money
              </span>
            </div>
            <p className="mt-1.5 text-[9px] font-medium text-[#475569]">
              Payment Successful
            </p>
            <p className="font-mono text-lg font-bold leading-tight tabular-nums text-[#0F172A]">
              ₹480
            </p>
            <p className="text-[8.5px] text-[#64748B]">Dec 28 at 9:42 PM</p>
          </div>

          <span className="mt-2 flex h-7 w-7 items-center justify-center rounded-lg bg-[#16A34A] text-white shadow-xs">
            <svg
              viewBox="0 0 16 16"
              className="h-4 w-4"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="m3.5 8.5 3 3 6-6.5" />
            </svg>
          </span>
        </div>

        <div className="mt-2 border-t border-dashed border-[#CBD5E1] pt-1.5 text-[9px]">
          <p className="truncate font-semibold text-[#0F172A]">
            To: Biryani By Kilo
          </p>
          <p className="truncate font-mono text-[8px] text-[#64748B]">
            biryanibykilo@icici
          </p>
        </div>

        <div className="mt-1.5 flex items-center justify-between border-t border-dashed border-[#CBD5E1] pt-1 text-[7.5px] font-mono text-[#64748B]">
          <span>UPI Ref: 671698534861</span>
          <span>YES BANK</span>
        </div>

        {/* Animated emerald OCR laser sweep */}
        <AnimatePresence>
          {phase === "scan" && !prefersReduced && (
            <motion.div
              key="laser"
              initial={{ top: "10%", opacity: 0.95 }}
              animate={{ top: "86%", opacity: [0.95, 1, 0.9] }}
              exit={{ opacity: 0 }}
              transition={{ duration: 1.35, ease: "easeInOut" }}
              className="pointer-events-none absolute inset-x-0 h-0.5 bg-[#10B981] shadow-[0_0_14px_#34D399,0_0_6px_#34D399]"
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
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white px-3 py-1 text-[11px] font-semibold text-[#0F1412] shadow-lg">
              <span className="h-1.5 w-1.5 rounded-full bg-[#165B46]" />
              <span className="tabular-nums">
                Biryani By Kilo · {t.vault.receiptExtracted}
              </span>
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-[#0F1412] px-3 py-1 text-[10px] font-medium text-[#A7F3D0] shadow-lg">
              <CheckCircleIcon className="h-3 w-3 text-[#34D399]" />
              <span>{t.vault.receiptAdded}</span>
            </span>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="absolute inset-x-0 bottom-0 h-1 bg-[#1E3A8A]">
        <motion.div
          animate={{
            scaleX: phase === "drop" ? 0.25 : phase === "scan" ? 0.68 : 1,
          }}
          transition={{ duration: 0.65, ease: EDITORIAL_EASE }}
          className="h-full origin-left bg-[#34D399]"
        />
      </div>
    </div>
  );
}
