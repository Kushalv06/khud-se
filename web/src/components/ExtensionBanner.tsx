import { useState } from "react";
import { useI18n } from "../i18n/I18nContext";
import { Reveal } from "./MotionPrimitives";
import { ExtensionInstallDemo } from "./ExtensionInstallDemo";
import { KhudSeMark, PlayIcon, PuzzleIcon } from "./Icons";

export function ExtensionBanner() {
  const { t } = useI18n();
  const [replaySignal, setReplaySignal] = useState(0);

  return (
    <footer
      id="extension"
      className="border-t border-[#E6E3DC] bg-[#F2F0EA]/60 py-16 sm:py-24"
    >
      <div className="mx-auto max-w-6xl px-5 sm:px-8">
        <div className="grid items-center gap-10 lg:grid-cols-[0.85fr_1.15fr] lg:gap-12">
          {/* Left copy column */}
          <Reveal className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#DCE0E3] bg-[#F4F5F6] px-3 py-1 text-xs font-medium text-[#141517]">
                <PuzzleIcon className="h-3.5 w-3.5 text-[#1B4D3E]" />
                <span>{t.extension.chip}</span>
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E6E3DC] bg-[#FCFBF9] px-2.5 py-1 text-[11px] font-medium text-[#57534E]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#1B4D3E]/70" />
                {t.extension.badge}
              </span>
            </div>

            <h2 className="font-serif text-[2.2rem] font-normal leading-[1.09] tracking-[-0.025em] text-[#141517] sm:text-4xl">
              {t.extension.title}
            </h2>

            <p className="max-w-md text-sm leading-relaxed text-[#57534E] sm:text-base">
              {t.extension.subtitle}
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <a
                href="/khudse-extension.zip"
                download="khudse-extension.zip"
                className="inline-flex items-center gap-2 rounded-full bg-[#141517] px-5 py-2.5 text-sm font-medium text-[#FCFBF9] khudse-pill-shadow transition-colors hover:bg-[#1B4D3E]"
              >
                <PuzzleIcon className="h-3.5 w-3.5 text-[#34D399]" />
                <span>{t.extension.downloadBtn}</span>
              </a>

              <button
                type="button"
                onClick={() => setReplaySignal((n) => n + 1)}
                className="inline-flex items-center gap-2 rounded-full border border-[#E6E3DC] bg-[#FCFBF9] px-5 py-2.5 text-sm font-medium text-[#141517] khudse-pill-shadow transition-colors hover:bg-[#EFECE5]"
              >
                <PlayIcon className="h-3.5 w-3.5 text-[#1B4D3E]" />
                <span>{t.extension.replay}</span>
              </button>
            </div>
          </Reveal>

          {/* Right visual Chrome extension install animation */}
          <Reveal delay={0.1}>
            <ExtensionInstallDemo replaySignal={replaySignal} />
          </Reveal>
        </div>

        {/* Minimal footer bar with Pause-Echo logo */}
        <div className="mt-14 flex flex-wrap items-center justify-between gap-4 border-t border-[#E6E3DC]/80 pt-7 text-xs text-[#78716C]">
          <div className="flex items-center gap-2 text-[#141517]">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#1B4D3E] text-[#FCFBF9]">
              <KhudSeMark className="h-3.5 w-3.5" />
            </span>
            <span className="font-semibold">KhudSe</span>
            <span className="text-[#78716C]">· {t.extension.footerTagline}</span>
          </div>
          <p>
            Built with Sarvam AI · Voice Cloning · Saaras v4 · Bulbul v4 Flash ·
            Prism · EmbeddingGemma 2 · Dictate · Document AI
          </p>
        </div>
      </div>
    </footer>
  );
}
