import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { VOICE_LANGUAGE_OPTIONS } from "../lib/languages";
import { useI18n } from "../i18n/I18nContext";
import { EDITORIAL_EASE, Reveal } from "./MotionPrimitives";
import hyderabadiBiryaniImg from "../assets/demo/hyderabadi-biryani.webp";
import cloudstepRunnersImg from "../assets/demo/cloudstep-runners.webp";
import velvetMakeupKitImg from "../assets/demo/velvet-makeup-kit.webp";
import { CheckCircleIcon, PhoneCallIcon, VaultIcon } from "./Icons";

export type VoiceMode = "clone" | "bulbul";

export interface VerdictBannerState {
  outcome: "unlocked" | "vaulted";
  convictionScore: number;
  threshold: number;
  savedAmount: number;
  vaultUntil?: string;
  reason?: "mindful_unlock" | "decided_to_skip" | "manual_vault" | "max_turns";
  item: string;
}

interface PresetScenario {
  id: string;
  pillLabel: string;
  storeName: string;
  item: string;
  subtitle: string;
  badge: string;
  domain: string;
  mrp: number;
  itemTotal: number;
  fees: number;
  price: number;
  image: string;
  imageAlt: string;
}

const PRESETS: PresetScenario[] = [
  {
    id: "biryani",
    pillLabel: "Late-Night Biryani · ₹480",
    storeName: "QuickBite Express",
    item: "Royal Hyderabadi Biryani + Drink",
    subtitle: "Serves 1 · Raita, salan & chilled lime soda",
    badge: "Arriving in 24 mins",
    domain: "checkout.delivery/cart",
    mrp: 560,
    itemTotal: 420,
    fees: 60,
    price: 480,
    image: hyderabadiBiryaniImg,
    imageAlt: "Royal Hyderabadi Biryani and chilled drink",
  },
  {
    id: "sneakers",
    pillLabel: "Limited Sneakers · ₹3,499",
    storeName: "SneakerDrop India",
    item: "Limited Cloudstep Sneakers",
    subtitle: "Size UK 9 · Chalk White & Emerald Suede",
    badge: "Only 2 pairs left",
    domain: "sneakerdrop.store/bag",
    mrp: 4999,
    itemTotal: 3299,
    fees: 200,
    price: 3499,
    image: cloudstepRunnersImg,
    imageAlt: "Limited Cloudstep Sneakers",
  },
  {
    id: "makeup",
    pillLabel: "Velvet Glow Kit · ₹1,899",
    storeName: "BeautyBar Studio",
    item: "Velvet Matte Lip & Glow Kit",
    subtitle: "Shade Rose Dusk · 3-piece collector box",
    badge: "Limited edition set",
    domain: "beautybar.shop/checkout",
    mrp: 2499,
    itemTotal: 1799,
    fees: 100,
    price: 1899,
    image: velvetMakeupKitImg,
    imageAlt: "Velvet Matte Lip and Glow Makeup Kit",
  },
];

interface CheckoutPlaygroundProps {
  hasClonedVoice: boolean;
  activeSpeakerName?: string | null;
  startLang: string;
  voiceMode: VoiceMode;
  isCallActive: boolean;
  error: string | null;
  lastVerdict: VerdictBannerState | null;
  onStartLangChange: (lang: string) => void;
  onVoiceModeChange: (mode: VoiceMode) => void;
  onPlaceOrder: (payload: { item: string; price: number }) => void;
  onClearVerdict: () => void;
}

export function CheckoutPlayground({
  hasClonedVoice,
  activeSpeakerName,
  startLang,
  voiceMode,
  isCallActive,
  error,
  lastVerdict,
  onStartLangChange,
  onVoiceModeChange,
  onPlaceOrder,
  onClearVerdict,
}: CheckoutPlaygroundProps) {
  const { t } = useI18n();
  const [selectedId, setSelectedId] = useState<string>(PRESETS[0].id);

  // Preload all 3 studio photos so preset switching is instantaneous
  useEffect(() => {
    for (const p of PRESETS) {
      const img = new Image();
      img.src = p.image;
      if (typeof img.decode === "function") {
        void img.decode().catch(() => {});
      }
    }
  }, []);

  const preset = PRESETS.find((p) => p.id === selectedId) ?? PRESETS[0];

  return (
    <section
      id="playground"
      className="relative overflow-hidden py-10 sm:py-14"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-8 lg:max-w-7xl">
        <div className="grid items-center gap-8 lg:grid-cols-[1.12fr_0.98fr] lg:gap-14 xl:gap-16">
          {/* Right editorial column on desktop, first on mobile */}
          <Reveal className="order-1 min-w-0 space-y-5 text-center sm:space-y-6 lg:order-2 lg:text-left">
            <p className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#165B46] dark:text-[#34D399]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#10B981] animate-pulse" />
              <span>{t.playground.chip}</span>
            </p>

            <h2 className="font-serif text-[2.2rem] font-normal leading-[1.07] tracking-[-0.025em] text-[var(--text-primary)] sm:text-5xl">
              {t.playground.titleLine1}
              <br />
              <span className="text-[var(--text-muted)]">
                {t.playground.titleLine2}
              </span>
            </h2>

            <p className="mx-auto max-w-md text-sm leading-relaxed text-[var(--text-muted)] sm:text-base lg:mx-0 lg:max-w-lg">
              {t.playground.subtitle}
            </p>

            <ul className="mx-auto max-w-md space-y-2.5 pt-1 text-left text-sm lg:mx-0 lg:max-w-lg">
              {[
                t.playground.bullet1,
                t.playground.bullet2,
                t.playground.bullet3,
              ].map((line) => (
                <li key={line} className="flex items-start gap-2.5">
                  <CheckCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-[#165B46] dark:text-[#34D399]" />
                  <span className="leading-snug text-[var(--text-muted)]">
                    {line}
                  </span>
                </li>
              ))}
            </ul>

            <div className="flex flex-wrap items-center justify-center gap-2 pt-1 text-xs font-medium text-[var(--text-muted)] lg:justify-start">
              <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 text-[var(--text-primary)]">
                {t.playground.flow1}
              </span>
              <span className="text-[var(--text-faint)]" aria-hidden="true">
                ›
              </span>
              <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 text-[var(--text-primary)]">
                {t.playground.flow2}
              </span>
              <span className="text-[var(--text-faint)]" aria-hidden="true">
                ›
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#0F1412] px-3 py-1 text-[#F3F6F4] dark:bg-[#34D399] dark:text-[#09090B]">
                <PhoneCallIcon className="h-3 w-3 text-[#34D399] dark:text-[#09090B]" />
                <span>{t.playground.flow3}</span>
              </span>
            </div>

            {/* 3 Scenario switcher pills */}
            <div className="space-y-2 pt-1">
              <p className="text-[11px] font-medium text-[var(--text-faint)]">
                Choose a checkout scenario
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 lg:justify-start">
                {PRESETS.map((p) => {
                  const active = selectedId === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      disabled={isCallActive}
                      onClick={() => {
                        setSelectedId(p.id);
                        onClearVerdict();
                      }}
                      className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-2 text-xs font-medium transition-all disabled:opacity-60 ${
                        active
                          ? "border-[#0F1412] bg-[#0F1412] text-[#F3F6F4] khudse-pill-shadow dark:border-[#34D399] dark:bg-[#34D399] dark:text-[#09090B]"
                          : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]"
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          active
                            ? "bg-[#34D399] dark:bg-[#09090B]"
                            : "bg-[var(--border-strong)]"
                        }`}
                      />
                      <span className="tabular-nums">{p.pillLabel}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </Reveal>

          {/* Left realistic checkout window on desktop, second on mobile */}
          <Reveal
            delay={0.08}
            className="khudse-stage-sage order-2 min-w-0 w-full rounded-[26px] p-2.5 sm:rounded-[28px] sm:p-4 lg:order-1"
          >
            <div className="khudse-browser overflow-hidden rounded-[20px] ring-1 ring-black/6 dark:ring-white/10">
              {/* Realistic macOS Chrome bar */}
              <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[#EFEFE9] px-3.5 py-2 dark:bg-[#17171C] sm:px-4">
                <div className="flex items-center gap-1.5" aria-hidden="true">
                  <span className="h-2.5 w-2.5 rounded-full border border-[#E0443E] bg-[#FF5F56]" />
                  <span className="h-2.5 w-2.5 rounded-full border border-[#DEA123] bg-[#FFBD2E]" />
                  <span className="h-2.5 w-2.5 rounded-full border border-[#1AAB29] bg-[#27C93F]" />
                </div>
                <div className="flex max-w-[260px] flex-1 items-center justify-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 font-mono text-[10.5px] text-[var(--text-muted)] sm:text-[11px]">
                  <svg
                    viewBox="0 0 16 16"
                    className="h-3 w-3 shrink-0 opacity-70"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    aria-hidden="true"
                  >
                    <rect x="3.5" y="7" width="9" height="6" rx="1.5" />
                    <path d="M5.5 7V5.2a2.5 2.5 0 0 1 5 0V7" />
                  </svg>
                  <span className="truncate">{preset.domain}</span>
                </div>
                <span className="hidden rounded-full bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--text-muted)] sm:inline-block">
                  1 item
                </span>
              </div>

              <div className="space-y-3 p-4 sm:space-y-3.5 sm:p-5">
                {lastVerdict && !isCallActive && (
                  <div
                    className={`flex flex-wrap items-start justify-between gap-3 rounded-2xl border p-3 text-sm animate-caption-rise ${
                      lastVerdict.outcome === "unlocked"
                        ? "border-[#10B981]/35 bg-[#E8F3EE] text-[#104535] dark:bg-[#10B981]/12 dark:text-[#A7F3D0]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-primary)]"
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      {lastVerdict.outcome === "unlocked" ? (
                        <CheckCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-[#165B46] dark:text-[#34D399]" />
                      ) : (
                        <VaultIcon className="mt-0.5 h-4 w-4 shrink-0 text-[#165B46] dark:text-[#34D399]" />
                      )}
                      <div>
                        <p className="text-xs font-semibold sm:text-sm">
                          {lastVerdict.outcome === "unlocked"
                            ? "Order Unlocked: Buy Mindfully"
                            : `Paused in 24h Cool-Off Vault · +₹${lastVerdict.savedAmount.toLocaleString("en-IN")} Saved`}
                        </p>
                        <p className="mt-0.5 text-xs opacity-80">
                          {lastVerdict.item} · Awareness{" "}
                          <span className="font-mono tabular-nums">
                            {lastVerdict.convictionScore}% /{" "}
                            {lastVerdict.threshold}%
                          </span>
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={onClearVerdict}
                      className="shrink-0 rounded-full border border-current/25 px-3 py-1 text-xs font-medium hover:bg-black/5 dark:hover:bg-white/10"
                    >
                      Try Another
                    </button>
                  </div>
                )}

                {/* Large Studio Product Showcase (2:1 so Place Order stays above the fold) */}
                <AnimatePresence mode="wait">
                  <motion.div
                    key={preset.id}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.24, ease: EDITORIAL_EASE }}
                    className="space-y-3"
                  >
                    <div className="relative aspect-[2/1] w-full overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]">
                      <img
                        src={preset.image}
                        alt={preset.imageAlt}
                        className="h-full w-full object-cover"
                        loading="eager"
                        decoding="async"
                      />
                      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/55 via-black/15 to-transparent" />
                      <div className="absolute left-3 top-3 flex items-center gap-1.5 rounded-full bg-[#09090B]/75 px-2.5 py-1 text-[10.5px] font-medium text-white backdrop-blur-md">
                        <span className="h-1.5 w-1.5 rounded-full bg-[#34D399]" />
                        <span>{preset.storeName}</span>
                      </div>
                      <span className="absolute bottom-2.5 left-3 rounded-full bg-white/92 px-2.5 py-0.5 text-[10.5px] font-semibold text-[#0F1412] shadow-sm">
                        {preset.badge}
                      </span>
                      <span className="absolute bottom-2.5 right-3 rounded-full bg-[#09090B]/80 px-2.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-white backdrop-blur-md">
                        Qty 1
                      </span>
                    </div>

                    {/* Product details + MRP / selling price */}
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <h3 className="text-base font-semibold tracking-tight text-[var(--text-primary)] sm:text-lg">
                          {preset.item}
                        </h3>
                        <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                          {preset.subtitle}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-mono text-lg font-bold tabular-nums text-[var(--text-primary)]">
                          ₹{preset.price.toLocaleString("en-IN")}
                        </p>
                        <p className="font-mono text-[11px] tabular-nums text-[var(--text-faint)] line-through">
                          ₹{preset.mrp.toLocaleString("en-IN")}
                        </p>
                      </div>
                    </div>
                  </motion.div>
                </AnimatePresence>

                {/* Bill breakdown */}
                <div className="space-y-1.5 border-t border-[var(--border-subtle)] pt-3 text-xs sm:text-sm">
                  <div className="flex items-center justify-between text-[var(--text-muted)]">
                    <span>{t.playground.itemTotal}</span>
                    <span className="font-mono tabular-nums text-[var(--text-primary)]">
                      ₹{preset.itemTotal.toLocaleString("en-IN")}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[var(--text-muted)]">
                    <span>{t.playground.deliveryFees}</span>
                    <span className="font-mono tabular-nums text-[var(--text-primary)]">
                      ₹{preset.fees.toLocaleString("en-IN")}
                    </span>
                  </div>
                  <div className="flex items-center justify-between border-t border-dashed border-[var(--border-subtle)] pt-2 text-sm font-semibold text-[var(--text-primary)] sm:text-[15px]">
                    <span>{t.playground.grandTotal}</span>
                    <span className="font-mono tabular-nums">
                      ₹{preset.price.toLocaleString("en-IN")}
                    </span>
                  </div>
                </div>

                {/* Compact call setup row */}
                <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-[var(--border-subtle)] pt-3">
                  <label className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
                    <span className="sr-only">Starting language</span>
                    <select
                      disabled={isCallActive}
                      value={startLang}
                      onChange={(e) => onStartLangChange(e.target.value)}
                      className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] focus:border-[#10B981] focus:outline-none disabled:opacity-60"
                    >
                      {VOICE_LANGUAGE_OPTIONS.map((opt) => (
                        <option key={opt.code} value={opt.code}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <div className="inline-flex rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-0.5 text-[11px] font-medium">
                    <button
                      type="button"
                      disabled={isCallActive}
                      onClick={() => onVoiceModeChange("clone")}
                      className={`rounded-full px-3 py-1 transition-all ${
                        voiceMode === "clone"
                          ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm"
                          : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {t.playground.clonedVoice}
                    </button>
                    <button
                      type="button"
                      disabled={isCallActive}
                      onClick={() => onVoiceModeChange("bulbul")}
                      className={`rounded-full px-3 py-1 transition-all ${
                        voiceMode === "bulbul"
                          ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm"
                          : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {t.playground.bulbulVoice}
                    </button>
                  </div>
                </div>

                {voiceMode === "bulbul" ? (
                  <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                    <span>
                      Voice:{" "}
                      <span className="font-medium text-[var(--text-primary)]">
                        {activeSpeakerName || "Bulbul v4 Flash · Auto"}
                      </span>
                    </span>
                    <a
                      href="#voice-studio"
                      className="font-medium text-[#165B46] underline underline-offset-4 hover:text-[#104535] dark:text-[#34D399]"
                    >
                      Change voice
                    </a>
                  </div>
                ) : !hasClonedVoice ? (
                  <p className="text-[11px] text-[var(--text-muted)]">
                    No cloned voice saved yet. This call will speak with{" "}
                    <span className="font-medium text-[var(--text-primary)]">
                      {activeSpeakerName || "Bulbul v4 Flash"}
                    </span>{" "}
                    automatically.
                  </p>
                ) : null}

                {error && (
                  <div className="rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200">
                    {error}
                  </div>
                )}

                {/* Bright, unmistakable primary Place Order CTA */}
                <button
                  type="button"
                  disabled={isCallActive}
                  onClick={() =>
                    onPlaceOrder({ item: preset.item, price: preset.price })
                  }
                  className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#10B981] py-3 text-[15px] font-bold text-[#04241B] shadow-[0_14px_30px_-10px_rgba(16,185,129,0.58)] transition-all hover:bg-[#34D399] hover:shadow-[0_16px_34px_-8px_rgba(52,211,153,0.65)] active:scale-[0.99] disabled:opacity-60"
                >
                  <PhoneCallIcon className="h-4 w-4 stroke-[2.2]" />
                  <span className="tabular-nums">
                    {t.playground.placeOrder} · ₹
                    {preset.price.toLocaleString("en-IN")}
                  </span>
                </button>
              </div>
            </div>
            <p className="mt-2.5 text-center text-[11px] text-[var(--text-muted)]">
              {t.playground.footnote}
            </p>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
