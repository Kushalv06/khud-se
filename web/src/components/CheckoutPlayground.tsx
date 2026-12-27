import { useEffect, useState } from "react";
import type { GoalItem } from "../lib/api";
import { VOICE_LANGUAGE_OPTIONS } from "../lib/languages";
import { useI18n } from "../i18n/I18nContext";
import { Reveal } from "./MotionPrimitives";
import {
  CheckCircleIcon,
  EarbudsIcon,
  MicIcon,
  PhoneCallIcon,
  PlusIcon,
  ShoppingBagIcon,
  SneakerIcon,
  TargetIcon,
  UtensilsIcon,
  VaultIcon,
} from "./Icons";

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
  item: string;
  subtitle: string;
  delivery: string;
  domain: string;
  itemTotal: number;
  fees: number;
  price: number;
  icon: "utensils" | "sneaker" | "earbuds";
}

const PRESETS: PresetScenario[] = [
  {
    id: "biryani",
    pillLabel: "Late-Night Biryani · ₹480",
    item: "Royal Hyderabadi Biryani + Drink",
    subtitle: "Arriving in 24 mins · 1 meal box",
    delivery: "Arriving in 24 mins",
    domain: "checkout.delivery / cart",
    itemTotal: 420,
    fees: 60,
    price: 480,
    icon: "utensils",
  },
  {
    id: "sneakers",
    pillLabel: "Limited Sneakers · ₹3,499",
    item: "Limited Cloudstep Sneakers",
    subtitle: "Size UK 9 · Only 2 pairs left",
    delivery: "Est. delivery in 3 days",
    domain: "sneakerdrop.store / bag",
    itemTotal: 3299,
    fees: 200,
    price: 3499,
    icon: "sneaker",
  },
  {
    id: "earbuds",
    pillLabel: "Wireless Earbuds · ₹1,899",
    item: "Pulse ANC Wireless Earbuds",
    subtitle: "Matte Charcoal · Flash deal ends soon",
    delivery: "Est. delivery tomorrow",
    domain: "techbazaar.shop / checkout",
    itemTotal: 1799,
    fees: 100,
    price: 1899,
    icon: "earbuds",
  },
];

interface CheckoutPlaygroundProps {
  activeGoal: GoalItem | null;
  hasClonedVoice: boolean;
  startLang: string;
  voiceMode: VoiceMode;
  isCallActive: boolean;
  error: string | null;
  lastVerdict: VerdictBannerState | null;
  initialCustomItem?: { item: string; price: number } | null;
  onStartLangChange: (lang: string) => void;
  onVoiceModeChange: (mode: VoiceMode) => void;
  onPlaceOrder: (payload: { item: string; price: number }) => void;
  onClearVerdict: () => void;
}

function ItemGlyph({ kind }: { kind: "utensils" | "sneaker" | "earbuds" | "custom" }) {
  if (kind === "utensils") return <UtensilsIcon className="h-6 w-6 text-[#1B4D3E]" />;
  if (kind === "sneaker") return <SneakerIcon className="h-6 w-6 text-[#1B4D3E]" />;
  if (kind === "earbuds") return <EarbudsIcon className="h-6 w-6 text-[#1B4D3E]" />;
  return <ShoppingBagIcon className="h-6 w-6 text-[#1B4D3E]" />;
}

export function CheckoutPlayground({
  activeGoal,
  hasClonedVoice,
  startLang,
  voiceMode,
  isCallActive,
  error,
  lastVerdict,
  initialCustomItem,
  onStartLangChange,
  onVoiceModeChange,
  onPlaceOrder,
  onClearVerdict,
}: CheckoutPlaygroundProps) {
  const { t } = useI18n();
  const [selectedId, setSelectedId] = useState<string>(PRESETS[0].id);
  const [showCustomPopover, setShowCustomPopover] = useState(false);
  const [customName, setCustomName] = useState("");
  const [customPrice, setCustomPrice] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (initialCustomItem) {
      setSelectedId("custom");
      setCustomName(initialCustomItem.item);
      setCustomPrice(String(initialCustomItem.price));
      setShowCustomPopover(true);
    }
  }, [initialCustomItem]);

  const preset = PRESETS.find((p) => p.id === selectedId) ?? PRESETS[0];
  const isCustom = selectedId === "custom";
  const numericCustomPrice = Number(customPrice);
  const safeCustomPrice =
    Number.isFinite(numericCustomPrice) && numericCustomPrice >= 0
      ? Math.round(numericCustomPrice)
      : 0;

  const displayItem = isCustom
    ? customName.trim() || "Custom Cart Item"
    : preset.item;
  const displayPrice = isCustom ? safeCustomPrice : preset.price;
  const displayFees = isCustom ? 0 : preset.fees;
  const displayItemTotal = isCustom ? safeCustomPrice : preset.itemTotal;
  const displayDomain = isCustom ? "yourstore.cart / checkout" : preset.domain;
  const displaySubtitle = isCustom
    ? "Custom checkout interception"
    : preset.subtitle;

  const goalPercent =
    activeGoal && activeGoal.targetAmount > 0 && displayPrice > 0
      ? Math.max(0.1, (displayPrice / activeGoal.targetAmount) * 100)
      : 0;
  const goalPercentLabel =
    goalPercent >= 1
      ? `${Math.round(goalPercent)}%`
      : goalPercent > 0
        ? `${goalPercent.toFixed(1)}%`
        : null;

  function handleTriggerOrder() {
    setLocalError(null);
    const trimmed = isCustom ? customName.trim() : preset.item;
    if (!trimmed) {
      setLocalError("Enter an item name in the custom card before placing order.");
      setShowCustomPopover(true);
      return;
    }
    onPlaceOrder({ item: trimmed, price: displayPrice });
  }

  return (
    <section
      id="playground"
      className="relative overflow-hidden py-20 sm:py-28"
    >
      <div className="mx-auto max-w-6xl px-5 sm:px-8">
        <div className="grid items-center gap-10 lg:grid-cols-[1fr_1.15fr] lg:gap-14">
          {/* Left editorial column (Luma Ring 2-column rhythm) */}
          <Reveal className="space-y-6">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#D8E5DD] bg-[#E8F3EE] px-3 py-1 text-xs font-medium text-[#1B4D3E]">
              <MicIcon className="h-3.5 w-3.5" />
              <span>{t.playground.chip}</span>
            </span>

            <h2 className="font-serif text-[2.45rem] font-normal leading-[1.07] tracking-[-0.025em] text-[#141517] sm:text-5xl">
              {t.playground.titleLine1}
              <br />
              <span className="text-[#57534E]">{t.playground.titleLine2}</span>
            </h2>

            <p className="max-w-md text-sm leading-relaxed text-[#57534E] sm:text-base">
              {t.playground.subtitle}
            </p>

            <ul className="space-y-3 pt-1 text-sm text-[#141517]">
              {[
                t.playground.bullet1,
                t.playground.bullet2,
                t.playground.bullet3,
              ].map((line) => (
                <li key={line} className="flex items-start gap-2.5">
                  <CheckCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-[#1B4D3E]" />
                  <span className="leading-snug text-[#44403C]">{line}</span>
                </li>
              ))}
            </ul>

            {/* Luma Ring-inspired inline micro flow strip */}
            <div className="flex flex-wrap items-center gap-2 pt-1 text-xs font-medium text-[#57534E]">
              <span className="rounded-full border border-[#E6E3DC] bg-[#FCFBF9] px-3 py-1 text-[#141517]">
                {t.playground.flow1}
              </span>
              <span className="text-[#A39E93]" aria-hidden="true">
                ›
              </span>
              <span className="rounded-full border border-[#E6E3DC] bg-[#FCFBF9] px-3 py-1 text-[#141517]">
                {t.playground.flow2}
              </span>
              <span className="text-[#A39E93]" aria-hidden="true">
                ›
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#141517] px-3 py-1 text-[#FCFBF9]">
                <PhoneCallIcon className="h-3 w-3 text-[#34D399]" />
                <span>{t.playground.flow3}</span>
              </span>
            </div>

            {/* Scenario switcher pills */}
            <div className="flex flex-wrap items-center gap-2 pt-2">
              {PRESETS.map((p) => {
                const active = selectedId === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    disabled={isCallActive}
                    onClick={() => {
                      setSelectedId(p.id);
                      setShowCustomPopover(false);
                      setLocalError(null);
                      onClearVerdict();
                    }}
                    className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-2 text-xs font-medium transition-all disabled:opacity-60 ${
                      active
                        ? "border-[#141517] bg-[#141517] text-[#FCFBF9] khudse-pill-shadow"
                        : "border-[#E6E3DC] bg-[#FCFBF9] text-[#141517] hover:border-[#C9C4B8] hover:bg-[#F3F1EB]"
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        active ? "bg-[#34D399]" : "bg-[#C9C4B8]"
                      }`}
                    />
                    <span className="tabular-nums">{p.pillLabel}</span>
                  </button>
                );
              })}

              <button
                type="button"
                disabled={isCallActive}
                onClick={() => {
                  setSelectedId("custom");
                  setShowCustomPopover(true);
                  setLocalError(null);
                  onClearVerdict();
                }}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-medium transition-all disabled:opacity-60 ${
                  isCustom
                    ? "border-[#1B4D3E] bg-[#E8F3EE] text-[#1B4D3E]"
                    : "border-[#E6E3DC] bg-[#FCFBF9] text-[#141517] hover:border-[#C9C4B8] hover:bg-[#F3F1EB]"
                }`}
              >
                <PlusIcon className="h-3.5 w-3.5" />
                <span>{t.playground.customItem}</span>
              </button>
            </div>

            {showCustomPopover && isCustom && (
              <div className="khudse-card max-w-md rounded-2xl p-4 animate-caption-rise">
                <div className="grid gap-3 sm:grid-cols-[1fr_132px]">
                  <label className="block space-y-1 text-xs font-medium text-[#57534E]">
                    <span>Item name</span>
                    <input
                      type="text"
                      value={customName}
                      onChange={(e) => {
                        setCustomName(e.target.value);
                        setLocalError(null);
                      }}
                      placeholder="Mechanical Keyboard"
                      className="w-full rounded-xl border border-[#E6E3DC] bg-[#F6F5F1] px-3 py-2 text-sm text-[#141517] placeholder:text-[#A39E93] focus:border-[#1B4D3E] focus:outline-none"
                    />
                  </label>
                  <label className="block space-y-1 text-xs font-medium text-[#57534E]">
                    <span>Price (₹)</span>
                    <input
                      type="number"
                      min={0}
                      value={customPrice}
                      onChange={(e) => setCustomPrice(e.target.value)}
                      placeholder="2499"
                      className="w-full rounded-xl border border-[#E6E3DC] bg-[#F6F5F1] px-3 py-2 font-mono text-sm tabular-nums text-[#141517] placeholder:text-[#A39E93] focus:border-[#1B4D3E] focus:outline-none"
                    />
                  </label>
                </div>
              </div>
            )}
          </Reveal>

          {/* Right visual checkout frame inside whisper-light tinted stage */}
          <Reveal delay={0.1} className="khudse-stage-sage rounded-[28px] p-3 sm:p-5">
            <div className="khudse-browser overflow-hidden rounded-[22px]">
              {/* Browser chrome bar */}
              <div className="flex items-center justify-between border-b border-[#E6E3DC] bg-[#F4F2EC] px-4 py-3">
                <div className="flex items-center gap-1.5" aria-hidden="true">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#D6D2C9]" />
                  <span className="h-2.5 w-2.5 rounded-full bg-[#D6D2C9]" />
                  <span className="h-2.5 w-2.5 rounded-full bg-[#D6D2C9]" />
                </div>
                <div className="rounded-md border border-[#E6E3DC]/70 bg-[#FCFBF9] px-4 py-1 font-mono text-[11px] text-[#57534E]">
                  {displayDomain}
                </div>
                <div className="w-10" aria-hidden="true" />
              </div>

              <div className="space-y-5 p-6 sm:p-7">
                {lastVerdict && !isCallActive && (
                  <div
                    className={`flex items-start justify-between gap-3 rounded-2xl border p-4 text-sm animate-caption-rise ${
                      lastVerdict.outcome === "unlocked"
                        ? "border-[#1B4D3E]/25 bg-[#E8F3EE] text-[#143B2F]"
                        : "border-[#141517]/15 bg-[#F2F0EA] text-[#141517]"
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      {lastVerdict.outcome === "unlocked" ? (
                        <CheckCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-[#1B4D3E]" />
                      ) : (
                        <VaultIcon className="mt-0.5 h-4 w-4 shrink-0 text-[#1B4D3E]" />
                      )}
                      <div>
                        <p className="font-semibold">
                          {lastVerdict.outcome === "unlocked"
                            ? "Order Unlocked: Buy Mindfully"
                            : `Paused in 24h Cool-Off Vault · +₹${lastVerdict.savedAmount.toLocaleString("en-IN")} Saved`}
                        </p>
                        <p className="mt-0.5 text-xs opacity-80">
                          {lastVerdict.item} · Awareness{" "}
                          <span className="font-mono tabular-nums">
                            {lastVerdict.convictionScore}% / {lastVerdict.threshold}%
                          </span>
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={onClearVerdict}
                      className="shrink-0 rounded-full border border-current/20 px-3 py-1 text-xs font-medium hover:bg-black/5"
                    >
                      Try Another Item
                    </button>
                  </div>
                )}

                <div>
                  <h3 className="text-lg font-semibold tracking-tight text-[#141517]">
                    {t.playground.checkout}
                  </h3>
                  <p className="text-xs text-[#57534E]">
                    {t.playground.reviewSubtitle}
                  </p>
                </div>

                {/* Product summary row */}
                <div className="flex items-center gap-4">
                  <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border border-[#E6E3DC] bg-[#E8F3EE]/60">
                    <ItemGlyph kind={isCustom ? "custom" : preset.icon} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[15px] font-semibold text-[#141517]">
                      {displayItem}
                    </p>
                    <p className="text-xs text-[#57534E]">{displaySubtitle}</p>
                  </div>
                </div>

                {/* Bill breakdown */}
                <div className="space-y-2 border-t border-[#E6E3DC] pt-4 text-sm">
                  <div className="flex items-center justify-between text-[#57534E]">
                    <span>{t.playground.itemTotal}</span>
                    <span className="font-mono tabular-nums text-[#141517]">
                      ₹{displayItemTotal.toLocaleString("en-IN")}
                    </span>
                  </div>
                  {displayFees > 0 && (
                    <div className="flex items-center justify-between text-[#57534E]">
                      <span>{t.playground.deliveryFees}</span>
                      <span className="font-mono tabular-nums text-[#141517]">
                        ₹{displayFees.toLocaleString("en-IN")}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between border-t border-dashed border-[#E6E3DC] pt-2.5 text-[15px] font-semibold text-[#141517]">
                    <span>{t.playground.grandTotal}</span>
                    <span className="font-mono tabular-nums">
                      ₹{displayPrice.toLocaleString("en-IN")}
                    </span>
                  </div>
                </div>

                {/* Dynamic goal impact pill */}
                {activeGoal && goalPercentLabel && (
                  <div className="inline-flex items-center gap-2 rounded-full border border-[#1B4D3E]/15 bg-[#E8F3EE] px-3 py-1.5 text-xs font-medium text-[#1B4D3E]">
                    <TargetIcon className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      Equals{" "}
                      <span className="font-mono font-semibold tabular-nums">
                        {goalPercentLabel}
                      </span>{" "}
                      of your {activeGoal.name} goal
                    </span>
                  </div>
                )}

                {/* Compact call setup row */}
                <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-[#E6E3DC] pt-4">
                  <label className="flex items-center gap-2 text-xs text-[#57534E]">
                    <span className="sr-only">Starting language</span>
                    <select
                      disabled={isCallActive}
                      value={startLang}
                      onChange={(e) => onStartLangChange(e.target.value)}
                      className="rounded-full border border-[#E6E3DC] bg-[#F6F5F1] px-3 py-1.5 text-xs font-medium text-[#141517] focus:border-[#1B4D3E] focus:outline-none disabled:opacity-60"
                    >
                      {VOICE_LANGUAGE_OPTIONS.map((opt) => (
                        <option key={opt.code} value={opt.code}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <div className="inline-flex rounded-full border border-[#E6E3DC] bg-[#F2F0EA] p-0.5 text-[11px] font-medium">
                    <button
                      type="button"
                      disabled={isCallActive}
                      onClick={() => onVoiceModeChange("clone")}
                      className={`rounded-full px-3 py-1 transition-all ${
                        voiceMode === "clone"
                          ? "bg-[#FCFBF9] text-[#141517] shadow-sm"
                          : "text-[#57534E] hover:text-[#141517]"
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
                          ? "bg-[#FCFBF9] text-[#141517] shadow-sm"
                          : "text-[#57534E] hover:text-[#141517]"
                      }`}
                    >
                      {t.playground.bulbulVoice}
                    </button>
                  </div>
                </div>

                {voiceMode === "clone" && !hasClonedVoice && (
                  <p className="text-[11px] text-[#57534E]">
                    No cloned voice saved yet. This call will speak with{" "}
                    <span className="font-medium text-[#141517]">
                      Bulbul v4 Flash
                    </span>{" "}
                    automatically.
                  </p>
                )}

                {(localError || error) && (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
                    {localError || error}
                  </div>
                )}

                <button
                  type="button"
                  disabled={isCallActive}
                  onClick={handleTriggerOrder}
                  className="animate-emerald-cta inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#1B4D3E] py-3.5 text-[15px] font-semibold text-[#FCFBF9] transition-colors hover:bg-[#143B2F] disabled:opacity-60"
                >
                  <PhoneCallIcon className="h-4 w-4" />
                  <span className="tabular-nums">
                    {t.playground.placeOrder} · ₹{displayPrice.toLocaleString("en-IN")}
                  </span>
                </button>
              </div>
            </div>
            <p className="mt-3 text-center text-[11px] text-[#57534E]">
              {t.playground.footnote}
            </p>
          </Reveal>
        </div>
      </div>
    </section>
  );
}

