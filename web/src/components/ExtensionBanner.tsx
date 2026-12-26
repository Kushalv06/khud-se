import { useScrollReveal } from "../hooks/useScrollReveal";
import { PuzzleIcon, WaveformMark } from "./Icons";

export function ExtensionBanner() {
  const { ref, isVisible } = useScrollReveal<HTMLElement>(0.12);

  return (
    <footer
      id="extension"
      ref={ref}
      className={`border-t border-[#E6E3DC] bg-[#F2F0EA]/60 py-16 reveal-section ${
        isVisible ? "is-visible" : ""
      }`}
    >
      <div className="mx-auto max-w-5xl px-5 sm:px-8">
        <div className="khudse-card flex flex-col justify-between gap-6 rounded-[24px] p-6 sm:p-8 lg:flex-row lg:items-center">
          <div className="flex items-start gap-4">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#E8F3EE] text-[#1B4D3E]">
              <PuzzleIcon className="h-5 w-5" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="font-serif text-3xl leading-tight text-[#141517]">
                  Want KhudSe on real checkout pages?
                </h2>
                <span className="rounded-full border border-[#E6E3DC] bg-[#F2F0EA] px-2.5 py-0.5 text-[11px] font-medium text-[#57534E]">
                  Still being built
                </span>
              </div>
              <p className="mt-1 text-sm text-[#57534E]">
                Not available yet. The MV3 Chrome Extension is in progress and
                will detect real cart totals to launch this call before you pay.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[#57534E]">
            {["1. Unzip", "2. Load Unpacked", "3. Pause any cart"].map(
              (step) => (
                <span
                  key={step}
                  className="rounded-full border border-[#E6E3DC] bg-[#F6F5F1] px-3.5 py-1.5 text-[#141517]"
                >
                  {step}
                </span>
              )
            )}
          </div>
        </div>

        <div className="mt-8 flex flex-wrap items-center justify-between gap-4 text-xs text-[#78716C]">
          <div className="flex items-center gap-2 text-[#141517]">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#141517] text-[#FCFBF9]">
              <WaveformMark className="h-3 w-3" />
            </span>
            <span className="font-semibold">KhudSe</span>
            <span className="text-[#78716C]">· Pause before you buy</span>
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

