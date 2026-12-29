import { useState } from "react";
import { useI18n } from "../i18n/I18nContext";
import { Reveal } from "./MotionPrimitives";
import { ExtensionInstallDemo } from "./ExtensionInstallDemo";
import { KhudSeMark, PlayIcon, PuzzleIcon } from "./Icons";
import { scrollToSection } from "./Navbar";

const SARVAM_STACK = [
  "Voice Cloning",
  "Saaras v4 STT",
  "Bulbul v4 Flash",
  "Sarvam 105B",
  "Sarvam Prism",
  "Token Factory (optional)",
  "Dictate",
  "Document AI",
  "EmbeddingGemma 2 (Sarvam API)",
] as const;

export function ExtensionSection() {
  const { t } = useI18n();
  const [replaySignal, setReplaySignal] = useState(0);

  return (
    <section
      id="extension"
      className="py-12 sm:py-16"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-8">
        <div className="grid items-center gap-10 lg:grid-cols-[0.85fr_1.15fr] lg:gap-12">
          <Reveal className="min-w-0 space-y-5 text-center lg:text-left">
            <div className="flex flex-wrap items-center justify-center gap-2 lg:justify-start">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 text-xs font-medium text-[var(--text-primary)]">
                <PuzzleIcon className="h-3.5 w-3.5 text-[#165B46] dark:text-[#34D399]" />
                <span>{t.extension.chip}</span>
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#C4D9CE] bg-[#E8F3EE] px-2.5 py-1 text-[11px] font-medium text-[#165B46] dark:border-[#243B32] dark:bg-[#14251E] dark:text-[#34D399]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />
                {t.extension.badge}
              </span>
            </div>

            <h2 className="font-serif text-[2.1rem] font-normal leading-[1.09] tracking-[-0.025em] text-[var(--text-primary)] sm:text-4xl">
              {t.extension.title}
            </h2>

            <p className="mx-auto max-w-md text-sm leading-relaxed text-[var(--text-muted)] sm:text-base lg:mx-0">
              {t.extension.subtitle}
            </p>

            <div className="flex flex-wrap items-center justify-center gap-3 pt-1 lg:justify-start">
              <a
                href="/khudse-extension.zip"
                download="khudse-extension.zip"
                className="inline-flex items-center gap-2 rounded-full bg-[#0F1412] px-5 py-2.5 text-sm font-medium text-[#F3F6F4] khudse-pill-shadow transition-colors hover:bg-[#165B46] dark:bg-[#34D399] dark:text-[#090C0B] dark:hover:bg-[#6EE7B7]"
              >
                <PuzzleIcon className="h-3.5 w-3.5 text-[#34D399] dark:text-[#090C0B]" />
                <span>{t.extension.downloadBtn}</span>
              </a>

              <button
                type="button"
                onClick={() => setReplaySignal((n) => n + 1)}
                className="inline-flex items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-2.5 text-sm font-medium text-[var(--text-primary)] khudse-pill-shadow transition-colors hover:bg-[var(--bg-subtle)]"
              >
                <PlayIcon className="h-3.5 w-3.5 text-[#165B46] dark:text-[#34D399]" />
                <span>{t.extension.replay}</span>
              </button>
            </div>
          </Reveal>

          <Reveal delay={0.1} className="min-w-0 w-full">
            <ExtensionInstallDemo replaySignal={replaySignal} />
          </Reveal>
        </div>
      </div>
    </section>
  );
}

export function SiteFooter() {
  const { t } = useI18n();

  return (
    <footer className="relative overflow-hidden border-t border-white/10 bg-[#09090B] text-[#F3F6F4]">
      <div className="mx-auto max-w-6xl px-5 pb-10 pt-14 sm:px-8">
        <div className="flex flex-col justify-between gap-8 border-b border-white/10 pb-10 md:flex-row md:items-start">
          <div className="space-y-3">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#165B46] text-[#F3F6F4]">
                <KhudSeMark className="h-4 w-4" />
              </span>
              <span className="text-base font-semibold tracking-tight">
                KhudSe
              </span>
              <span className="text-xs text-white/55">
                · {t.extension.footerTagline}
              </span>
            </div>
            <p className="max-w-sm text-xs leading-relaxed text-white/65">
              Real-time multilingual inner-voice pause layer for Indian
              checkouts, engineered end-to-end on Sarvam AI.
            </p>
          </div>

          <div className="flex flex-wrap gap-x-6 gap-y-2 text-xs font-medium text-white/75">
            {[
              { id: "how-it-works", label: "How it works" },
              { id: "extension", label: "Extension" },
              { id: "playground", label: "Playground" },
              { id: "voice-studio", label: "Voice Studio" },
              { id: "features", label: "Features" },
              { id: "benchmarks", label: "Stats" },
            ].map((item) => (
              <a
                key={item.id}
                href={`#${item.id}`}
                onClick={(e) => {
                  e.preventDefault();
                  scrollToSection(item.id);
                }}
                className="hover:text-white"
              >
                {item.label}
              </a>
            ))}
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 text-[11px] text-white/60">
          <div className="flex flex-wrap gap-1.5">
            {SARVAM_STACK.map((item) => (
              <span
                key={item}
                className="rounded-full border border-white/12 bg-white/[0.05] px-2.5 py-0.5 font-mono text-[10.5px] text-white/80"
              >
                {item}
              </span>
            ))}
          </div>
          <span className="font-mono text-[11px] text-white/50">
            Chrome MV3 · 12 Indian Languages
          </span>
        </div>

        {/* Single-line display wordmark that never wraps "AI" onto a second line */}
        <div className="mt-10 select-none overflow-hidden text-center" aria-hidden="true">
          <p
            className="whitespace-nowrap font-sans font-bold uppercase leading-none tracking-[-0.035em] text-transparent bg-clip-text bg-gradient-to-b from-[#ECFDF5] via-[#6EE7B7]/80 to-[#165B46]/35"
            style={{ fontSize: "clamp(1.25rem, 6.1vw, 5.2rem)" }}
          >
            POWERED BY SARVAM AI
          </p>
        </div>
      </div>
    </footer>
  );
}
