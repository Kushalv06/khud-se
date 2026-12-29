import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { MINDFUL_UNLOCK_THRESHOLD } from "../lib/languages";
import { EDITORIAL_EASE, Reveal } from "./MotionPrimitives";
import { VoiceOrbCanvas } from "./VoiceOrbCanvas";
import {
  CheckCircleIcon,
  GlobeIcon,
  MicIcon,
  ReceiptIcon,
  ShieldCheckIcon,
  SparkMemoryIcon,
  VaultIcon,
} from "./Icons";

interface LangSample {
  code: string;
  label: string;
  englishName: string;
  userLine: string;
  aiLine: string;
}

const ALL_12_LANGUAGES: readonly LangSample[] = [
  {
    code: "en-IN",
    label: "English",
    englishName: "English (India)",
    userLine: "Long day at work, I just want biryani.",
    aiLine: "Take ten seconds. Are you hungry, or just tired from today?",
  },
  {
    code: "hi-IN",
    label: "हिन्दी",
    englishName: "Hindi",
    userLine: "आज बहुत थक गया हूँ, बस बिरयानी मंगा लेता हूँ।",
    aiLine: "दस सेकंड रुक जाओ। सच में भूख लगी है, या बस थकान मिटा रहे हो?",
  },
  {
    code: "kn-IN",
    label: "ಕನ್ನಡ",
    englishName: "Kannada",
    userLine: "ಇವತ್ತು ತುಂಬಾ ಕೆಲಸ ಇತ್ತು, ಬಿರಿಯಾನಿ ಆರ್ಡರ್ ಮಾಡ್ತೀನಿ.",
    aiLine: "ಹತ್ತು ಸೆಕೆಂಡ್ ನಿಲ್ಸು. ನಿಜಕ್ಕೂ ಹಸಿವಾಗಿದೆಯಾ, ಅಥವಾ ಸುಸ್ತಾಗಿದೆಯಾ?",
  },
  {
    code: "ta-IN",
    label: "தமிழ்",
    englishName: "Tamil",
    userLine: "இன்னைக்கு ரொம்ப வேலை, பிரியாணி ஆர்டர் பண்றேன்.",
    aiLine: "பத்து வினாடி நிறுத்து. உண்மையிலேயே பசியா, இல்ல சோர்வா?",
  },
  {
    code: "te-IN",
    label: "తెలుగు",
    englishName: "Telugu",
    userLine: "ఈరోజు చాలా పని ఉంది, బిర్యానీ ఆర్డర్ చేస్తాను.",
    aiLine: "పది సెకన్లు ఆగు. నిజంగా ఆకలి వేస్తుందా, లేక అలసటా?",
  },
  {
    code: "mr-IN",
    label: "मराठी",
    englishName: "Marathi",
    userLine: "आज खूप थकलोय, बिर्याणी ऑर्डर करतो.",
    aiLine: "दहा सेकंद थांब. खरंच भूक लागली आहे का, की फक्त थकवा आहे?",
  },
  {
    code: "bn-IN",
    label: "বাংলা",
    englishName: "Bengali",
    userLine: "আজ খুব ক্লান্ত, বিরিয়ানি অর্ডার করছি।",
    aiLine: "দশ সেকেন্ড থামো। সত্যিই খিদে পেয়েছে, নাকি শুধু ক্লান্তি?",
  },
  {
    code: "gu-IN",
    label: "ગુજરાતી",
    englishName: "Gujarati",
    userLine: "આજે બહુ થાકી ગયો છું, બિરયાની મંગાવું છું.",
    aiLine: "દસ સેકન્ડ રોકાઈ જા. સાચે ભૂખ લાગી છે કે ખાલી થાક છે?",
  },
  {
    code: "ml-IN",
    label: "മലയാളം",
    englishName: "Malayalam",
    userLine: "ഇന്ന് നല്ല ക്ഷീണമുണ്ട്, ബിരിയാണി ഓർഡർ ചെയ്യാം.",
    aiLine: "പത്ത് സെക്കൻഡ് നിൽക്കൂ. ശരിക്കും വിശപ്പാണോ, അതോ ക്ഷീണമാണോ?",
  },
  {
    code: "pa-IN",
    label: "ਪੰਜਾਬੀ",
    englishName: "Punjabi",
    userLine: "ਅੱਜ ਬਹੁਤ ਥੱਕ ਗਿਆ, ਬਿਰਿਆਨੀ ਮੰਗਵਾ ਲੈਂਦਾ ਹਾਂ।",
    aiLine: "ਦਸ ਸਕਿੰਟ ਰੁਕ ਜਾ। ਸੱਚੀ ਭੁੱਖ ਲੱਗੀ ਹੈ, ਜਾਂ ਬੱਸ ਥਕਾਵਟ ਹੈ?",
  },
  {
    code: "od-IN",
    label: "ଓଡ଼ିଆ",
    englishName: "Odia",
    userLine: "ଆଜି ବହୁତ ଥକି ଯାଇଛି, ବିରିୟାନୀ ଅର୍ଡର କରୁଛି।",
    aiLine: "ଦଶ ସେକେଣ୍ଡ ଅଟକ। ସତରେ ଭୋକ ଲାଗିଛି, ନା ଖାଲି ଥକାପଣ?",
  },
  {
    code: "as-IN",
    label: "অসমীয়া",
    englishName: "Assamese",
    userLine: "আজি বৰ ভাগৰ লাগিছে, বিৰিয়ানী অৰ্ডাৰ কৰোঁ।",
    aiLine: "দহ ছেকেণ্ড ৰোৱা। সঁচাকৈয়ে ভোক লাগিছে নে, নে কেৱল ভাগৰ?",
  },
];

const BARGE_IN_BARS = [
  16, 32, 22, 44, 28, 50, 24, 46, 34, 48, 26, 42, 20, 44, 30, 38, 18, 28,
] as const;

type PrismScenarioKey = "craving" | "medicine";

const PRISM_SCENARIOS: Record<
  PrismScenarioKey,
  {
    tabLabel: string;
    item: string;
    price: string;
    userQuote: string;
    mood: "SKEPTICAL" | "CALM";
    score: number;
    verdictLabel: string;
    outcome: "vaulted" | "unlocked";
    pillars: Array<{ label: string; value: number }>;
  }
> = {
  craving: {
    tabLabel: "Midnight Craving",
    item: "Hyderabadi Biryani + Drink",
    price: "₹480",
    userQuote: "Honestly just bored scrolling at 11:40 PM, saw a coupon.",
    mood: "SKEPTICAL",
    score: 26,
    verdictLabel: "Held in 24h Cool-Off Vault",
    outcome: "vaulted",
    pillars: [
      { label: "Need", value: 18 },
      { label: "Reason", value: 24 },
      { label: "Clarity", value: 22 },
      { label: "Fit", value: 38 },
    ],
  },
  medicine: {
    tabLabel: "Fever Medicine",
    item: "Dolo 650 + Electrolytes",
    price: "₹320",
    userQuote: "I have a 101 fever since evening and need medicines tonight.",
    mood: "CALM",
    score: 91,
    verdictLabel: "Unlocked · Buy Mindfully",
    outcome: "unlocked",
    pillars: [
      { label: "Need", value: 96 },
      { label: "Reason", value: 92 },
      { label: "Clarity", value: 88 },
      { label: "Fit", value: 86 },
    ],
  },
};

function LanguageSwitchDemo() {
  const prefersReduced = useReducedMotion();
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [userLocked, setUserLocked] = useState(false);

  useEffect(() => {
    if (prefersReduced || userLocked) return;
    const timer = window.setInterval(() => {
      setSelectedIdx((prev) => (prev + 1) % ALL_12_LANGUAGES.length);
    }, 3200);
    return () => window.clearInterval(timer);
  }, [prefersReduced, userLocked]);

  const active = ALL_12_LANGUAGES[selectedIdx] ?? ALL_12_LANGUAGES[0];

  return (
    <div className="khudse-stage-sage rounded-[26px] p-2.5 sm:rounded-[28px] sm:p-4">
      <div className="overflow-hidden rounded-[20px] border border-white/10 bg-[#0D0F11] p-4 text-[#FAFAFA] shadow-[0_24px_54px_-18px_rgba(0,0,0,0.65)] sm:p-6">
        {/* Mini call status bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3 text-[11px]">
          <span className="inline-flex items-center gap-2 font-medium text-[#A7F3D0]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#34D399] animate-pulse" />
            <span>Auto-detected: {active.englishName}</span>
          </span>
          <span className="rounded-full border border-white/12 bg-white/[0.05] px-2.5 py-0.5 font-mono text-[10px] text-white/75">
            {active.code}
          </span>
        </div>

        {/* Center mini orb + native spoken caption */}
        <div className="flex flex-col items-center py-5 text-center">
          <div className="-mt-2 mb-3">
            <VoiceOrbCanvas
              mode="call"
              mood="CALM"
              aiLevel={0.44}
              micLevel={0}
              isAiSpeaking={true}
              isUserSpeaking={false}
              size={76}
            />
          </div>

          <div className="mt-1 min-h-[82px] w-full max-w-md space-y-2">
            <AnimatePresence mode="wait">
              <motion.div
                key={active.code}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.25, ease: EDITORIAL_EASE }}
                className="space-y-1.5"
              >
                <p className="text-balance font-serif text-lg leading-snug text-[#FAFAFA] sm:text-xl">
                  “{active.aiLine}”
                </p>
                <p className="text-xs text-white/55">
                  You: “{active.userLine}”
                </p>
              </motion.div>
            </AnimatePresence>
          </div>
        </div>

        {/* All 12 clickable Indian language pills */}
        <div className="border-t border-white/10 pt-3.5">
          <div className="mb-2 flex items-center justify-between text-[10.5px] text-white/50">
            <span>Tap any of the 12 live languages</span>
            {userLocked && (
              <button
                type="button"
                onClick={() => setUserLocked(false)}
                className="text-[#34D399] underline underline-offset-2"
              >
                Auto-cycle
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {ALL_12_LANGUAGES.map((item, idx) => {
              const isSelected = idx === selectedIdx;
              return (
                <button
                  key={item.code}
                  type="button"
                  onClick={() => {
                    setSelectedIdx(idx);
                    setUserLocked(true);
                  }}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition-all ${
                    isSelected
                      ? "bg-[#34D399] text-[#04241B] shadow-sm"
                      : "border border-white/12 bg-white/[0.04] text-white/75 hover:bg-white/10 hover:text-white"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

function BargeInDemo() {
  const prefersReduced = useReducedMotion();
  const [stage, setStage] = useState<"ai_speaking" | "interrupted" | "listening">(
    "ai_speaking"
  );
  const [manualTrigger, setManualTrigger] = useState(0);

  useEffect(() => {
    if (prefersReduced) {
      setStage("interrupted");
      return;
    }

    const timers: number[] = [];
    if (stage === "ai_speaking") {
      timers.push(window.setTimeout(() => setStage("interrupted"), 2800));
    } else if (stage === "interrupted") {
      timers.push(window.setTimeout(() => setStage("listening"), 1100));
    } else {
      timers.push(window.setTimeout(() => setStage("ai_speaking"), 2600));
    }

    return () => {
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [stage, manualTrigger, prefersReduced]);

  function handleCutOff() {
    setStage("interrupted");
    setManualTrigger((n) => n + 1);
  }

  const isAi = stage === "ai_speaking";
  const isCut = stage === "interrupted";
  const isUser = stage === "listening";

  return (
    <div className="khudse-stage-stone rounded-[26px] p-2.5 sm:rounded-[28px] sm:p-4">
      <div className="overflow-hidden rounded-[20px] border border-white/10 bg-[#0D0F11] p-4 text-[#FAFAFA] shadow-[0_24px_54px_-18px_rgba(0,0,0,0.65)] sm:p-6">
        {/* Top bar */}
        <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3 text-[11px]">
          <span
            className={`inline-flex items-center gap-2 rounded-full border px-2.5 py-0.5 font-medium transition-colors ${
              isAi
                ? "border-[#34D399]/35 bg-[#34D399]/12 text-[#A7F3D0]"
                : isCut
                  ? "border-[#FB7185]/40 bg-[#FB7185]/15 text-[#FECDD3]"
                  : "border-[#38BDF8]/40 bg-[#38BDF8]/15 text-[#BAE6FD]"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                isAi
                  ? "bg-[#34D399] animate-pulse"
                  : isCut
                    ? "bg-[#FB7185]"
                    : "bg-[#38BDF8] animate-pulse"
              }`}
            />
            <span>
              {isAi
                ? "Inner Voice speaking"
                : isCut
                  ? "Audio cut immediately"
                  : "Listening to you"}
            </span>
          </span>

          <button
            type="button"
            onClick={handleCutOff}
            className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-[11px] font-semibold text-[#09090B] transition-transform hover:scale-105 active:scale-95"
          >
            <MicIcon className="h-3 w-3 text-[#165B46]" />
            <span>Cut me off</span>
          </button>
        </div>

        {/* Orb + live waveform */}
        <div className="flex flex-col items-center py-5 text-center">
          <div className="-mt-2 mb-5">
            <VoiceOrbCanvas
              mode="call"
              mood={isCut ? "URGENT" : isUser ? "SKEPTICAL" : "CALM"}
              aiLevel={isAi ? 0.52 : 0}
              micLevel={isUser ? 0.56 : 0}
              isAiSpeaking={isAi}
              isUserSpeaking={isUser}
              size={76}
            />
          </div>

          {/* Live animated speaker/mic bars */}
          <div
            className="mt-2 flex h-14 w-full max-w-[320px] items-center justify-center gap-2"
            aria-hidden="true"
          >
            {BARGE_IN_BARS.map((height, idx) => (
              <motion.span
                key={idx}
                animate={
                  prefersReduced
                    ? { scaleY: 0.4 }
                    : isCut
                      ? { scaleY: 0.14 }
                      : {
                          scaleY: isAi
                            ? [0.3, 1, 0.45, 0.9, 0.3]
                            : [0.25, 0.85, 0.4, 1, 0.25],
                        }
                }
                transition={{
                  duration: isCut ? 0.15 : 1.15,
                  delay: isCut ? 0 : idx * 0.06,
                  repeat: isCut ? 0 : Infinity,
                  ease: "easeInOut",
                }}
                style={{ height }}
                className={`w-1.5 origin-center rounded-full transition-colors ${
                  isAi
                    ? "bg-[#34D399]"
                    : isCut
                      ? "bg-[#FB7185]/70"
                      : "bg-[#38BDF8]"
                }`}
              />
            ))}
          </div>

          {/* Synchronized caption swap */}
          <div className="mt-5 min-h-[76px] w-full max-w-md space-y-2">
            <p className="font-serif text-lg leading-snug text-[#FAFAFA] sm:text-xl">
              {isAi ? (
                "“Wait, you already ordered biryani two nights ago, and your laptop fund is still...”"
              ) : (
                <span className="text-white/55">
                  “Wait, you already ordered biryani two nights...”{" "}
                  <span className="font-sans text-[11px] uppercase tracking-wider text-[#FB7185]">
                    interrupted
                  </span>
                </span>
              )}
            </p>

            <AnimatePresence>
              {(isCut || isUser) && (
                <motion.p
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.22, ease: EDITORIAL_EASE }}
                  className="text-xs font-medium text-[#BAE6FD]"
                >
                  You: “Wait, I am splitting this meal with two friends!”
                </motion.p>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>
    </div>
  );
}

function PrismScoringDemo() {
  const prefersReduced = useReducedMotion();
  const [scenario, setScenario] = useState<PrismScenarioKey>("craving");
  const [userLocked, setUserLocked] = useState(false);

  useEffect(() => {
    if (prefersReduced || userLocked) return;
    const timer = window.setInterval(() => {
      setScenario((prev) => (prev === "craving" ? "medicine" : "craving"));
    }, 3800);
    return () => window.clearInterval(timer);
  }, [prefersReduced, userLocked]);

  const active = PRISM_SCENARIOS[scenario];
  const isUnlocked = active.outcome === "unlocked";

  return (
    <div className="khudse-stage-linen rounded-[26px] p-2.5 sm:rounded-[28px] sm:p-4">
      <div className="khudse-browser overflow-hidden rounded-[20px] p-4 sm:p-6">
        {/* Scenario switcher tabs */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-4">
          <div className="inline-flex rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-1 text-xs font-medium">
            {(["craving", "medicine"] as const).map((key) => {
              const selected = scenario === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setScenario(key);
                    setUserLocked(true);
                  }}
                  className={`rounded-full px-3 py-1 transition-all ${
                    selected
                      ? "bg-[#0F1412] text-[#F3F6F4] dark:bg-[#34D399] dark:text-[#09090B]"
                      : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {PRISM_SCENARIOS[key].tabLabel}
                </button>
              );
            })}
          </div>

          <span className="font-mono text-xs font-semibold tabular-nums text-[var(--text-primary)]">
            {active.score}% / {MINDFUL_UNLOCK_THRESHOLD}%
          </span>
        </div>

        {/* Item + mini mood orb + User quote */}
        <div className="mt-4 flex items-center gap-3">
          <div className="-m-2 shrink-0" aria-hidden="true">
            <VoiceOrbCanvas
              mode="call"
              mood={active.mood}
              aiLevel={isUnlocked ? 0.3 : 0.18}
              micLevel={0}
              isAiSpeaking={isUnlocked}
              isUserSpeaking={false}
              size={44}
            />
          </div>
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="truncate font-semibold text-[var(--text-primary)]">
                {active.item}
              </span>
              <span className="shrink-0 font-mono font-semibold tabular-nums text-[var(--text-muted)]">
                {active.price}
              </span>
            </div>
            <p className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-2 text-xs italic text-[var(--text-muted)]">
              You: “{active.userQuote}”
            </p>
          </div>
        </div>

        {/* Animated 4-pillar horizontal bars */}
        <div className="mt-5 space-y-3">
          {active.pillars.map((pillar) => (
            <div key={pillar.label} className="space-y-1">
              <div className="flex items-center justify-between text-[11px] font-medium">
                <span className="text-[var(--text-primary)]">
                  {pillar.label}
                </span>
                <span className="font-mono tabular-nums text-[var(--text-muted)]">
                  {pillar.value}%
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                <motion.div
                  initial={false}
                  animate={{ width: `${pillar.value}%` }}
                  transition={{ duration: 0.55, ease: EDITORIAL_EASE }}
                  className={`h-full rounded-full ${
                    isUnlocked
                      ? "bg-[#10B981]"
                      : "bg-[#0284C7] dark:bg-[#38BDF8]"
                  }`}
                />
              </div>
            </div>
          ))}
        </div>

        {/* Verdict pill */}
        <div className="mt-5 flex items-center justify-between border-t border-[var(--border-subtle)] pt-4">
          <span
            className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
              isUnlocked
                ? "border-[#10B981]/35 bg-[#E8F3EE] text-[#165B46] dark:bg-[#10B981]/14 dark:text-[#6EE7B7]"
                : "border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-primary)]"
            }`}
          >
            {isUnlocked ? (
              <CheckCircleIcon className="h-3.5 w-3.5 text-[#10B981]" />
            ) : (
              <VaultIcon className="h-3.5 w-3.5 text-[#0284C7] dark:text-[#38BDF8]" />
            )}
            <span>{active.verdictLabel}</span>
          </span>
          <span className="font-mono text-[10.5px] text-[var(--text-faint)]">
            Sarvam Prism
          </span>
        </div>
      </div>
    </div>
  );
}

function MemoryRecallDemo() {
  const prefersReduced = useReducedMotion();
  const [beat, setBeat] = useState<0 | 1 | 2>(prefersReduced ? 2 : 0);

  useEffect(() => {
    if (prefersReduced) {
      setBeat(2);
      return;
    }
    const durations: Record<0 | 1 | 2, number> = { 0: 1500, 1: 1600, 2: 3200 };
    const next = ((beat + 1) % 3) as 0 | 1 | 2;
    const timer = window.setTimeout(() => setBeat(next), durations[beat]);
    return () => window.clearTimeout(timer);
  }, [beat, prefersReduced]);

  return (
    <div className="khudse-stage-sage rounded-[26px] p-2.5 sm:rounded-[28px] sm:p-4">
      <div className="overflow-hidden rounded-[20px] border border-white/10 bg-[#0D0F11] p-4 text-[#FAFAFA] shadow-[0_24px_54px_-18px_rgba(0,0,0,0.65)] sm:p-6">
        <div className="flex items-center justify-between border-b border-white/10 pb-3 text-[11px] text-white/60">
          <span className="inline-flex items-center gap-1.5 font-medium text-[#A7F3D0]">
            <SparkMemoryIcon className="h-3.5 w-3.5 text-[#34D399]" />
            <span>Live Memory & UPI Context</span>
          </span>
          <span className="font-mono text-[10px] text-white/50">
            Example recall
          </span>
        </div>

        <div className="mt-4 space-y-2.5">
          {/* Card A: Semantic past call recall */}
          <motion.div
            initial={false}
            animate={{ opacity: 1, y: 0 }}
            className="flex items-start justify-between gap-3 rounded-xl border border-[#34D399]/25 bg-[#34D399]/10 p-3"
          >
            <div className="min-w-0 space-y-0.5">
              <p className="text-[10.5px] font-semibold uppercase tracking-wider text-[#6EE7B7]">
                Past Call · 2 days ago
              </p>
              <p className="text-xs text-white/90">
                Hyderabadi Biryani (₹480) · Excuse: “Had a long day”
              </p>
            </div>
            <span className="shrink-0 rounded-full bg-[#34D399]/20 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#A7F3D0]">
              Vaulted
            </span>
          </motion.div>

          {/* Card B: 7-day scanned UPI spend */}
          <motion.div
            initial={false}
            animate={{
              opacity: beat >= 1 ? 1 : 0.35,
              y: beat >= 1 ? 0 : 6,
            }}
            transition={{ duration: 0.35, ease: EDITORIAL_EASE }}
            className="flex items-center justify-between gap-3 rounded-xl border border-[#38BDF8]/25 bg-[#38BDF8]/10 p-3"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <ReceiptIcon className="h-4 w-4 shrink-0 text-[#38BDF8]" />
              <div className="min-w-0">
                <p className="text-[10.5px] font-semibold uppercase tracking-wider text-[#BAE6FD]">
                  7-Day Scanned UPI Spend
                </p>
                <p className="truncate text-xs text-white/90">
                  3 food delivery bills scanned via Document AI
                </p>
              </div>
            </div>
            <span className="shrink-0 font-mono text-xs font-bold tabular-nums text-[#BAE6FD]">
              ₹1,440
            </span>
          </motion.div>

          {/* Inner voice synthesized response combining both */}
          <motion.div
            initial={false}
            animate={{
              opacity: beat >= 2 ? 1 : 0.25,
              y: beat >= 2 ? 0 : 8,
            }}
            transition={{ duration: 0.4, ease: EDITORIAL_EASE }}
            className="rounded-2xl border border-white/12 bg-white/[0.04] p-4"
          >
            <p className="text-[10.5px] font-medium uppercase tracking-wider text-white/45">
              Your Inner Voice responds
            </p>
            <p className="mt-1.5 font-serif text-lg leading-snug text-[#FAFAFA]">
              “You said ‘long day’ two days ago too, and you already spent ₹1,440
              on food delivery this week. Want to hold this one for 24 hours?”
            </p>
          </motion.div>
        </div>
      </div>
    </div>
  );
}

export function FeaturesSection() {
  return (
    <section id="features" className="py-16 sm:py-24">
      <div className="mx-auto max-w-6xl px-4 sm:px-8">
        <Reveal className="mx-auto max-w-2xl text-center">
          <p className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#165B46] dark:text-[#34D399]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />
            <span>How KhudSe Thinks Live</span>
          </p>
          <h2 className="mt-3 font-serif text-[2.2rem] font-normal leading-[1.08] tracking-[-0.025em] text-[var(--text-primary)] sm:text-5xl">
            Built like a real phone call.
            <br />
            <span className="text-[var(--text-muted)]">
              Not a text chatbot.
            </span>
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-[var(--text-muted)] sm:text-base">
            Try each live capability right here before you even open a checkout
            tab.
          </p>
        </Reveal>

        <div className="mt-14 space-y-16 sm:mt-20 sm:space-y-24">
          {/* Row 1: 12 Languages (Copy Left, Interactive Stage Right) */}
          <Reveal className="grid items-center gap-8 lg:grid-cols-[0.9fr_1.1fr] lg:gap-14">
            <div className="min-w-0 space-y-4 text-center lg:text-left">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 text-xs font-medium text-[var(--text-primary)]">
                <GlobeIcon className="h-3.5 w-3.5 text-[#165B46] dark:text-[#34D399]" />
                <span>12 Indian Languages</span>
              </span>
              <h3 className="font-serif text-[1.95rem] font-normal leading-[1.12] tracking-[-0.02em] text-[var(--text-primary)] sm:text-[2.45rem]">
                Switch languages mid-sentence.
              </h3>
              <p className="mx-auto max-w-md text-sm leading-relaxed text-[var(--text-muted)] sm:text-base lg:mx-0">
                Start talking in English, slip into Hindi, Kannada, Marathi,
                Tamil, or Bengali halfway through. KhudSe detects every switch
                automatically and replies in the same language and tone.
              </p>
              <ul className="mx-auto max-w-md space-y-2 pt-1 text-left text-xs text-[var(--text-muted)] sm:text-sm lg:mx-0">
                <li className="flex items-start gap-2">
                  <CheckCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-[#10B981]" />
                  <span>Full support across all 12 major Indian languages</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-[#10B981]" />
                  <span>Natural code-mixing like Hinglish and Kanglish</span>
                </li>
              </ul>
            </div>

            <div className="min-w-0 w-full">
              <LanguageSwitchDemo />
            </div>
          </Reveal>

          {/* Row 2: Instant Barge-In (Interactive Stage Left, Copy Right on desktop) */}
          <Reveal className="grid items-center gap-8 lg:grid-cols-[1.1fr_0.9fr] lg:gap-14">
            <div className="order-2 min-w-0 w-full lg:order-1">
              <BargeInDemo />
            </div>

            <div className="order-1 min-w-0 space-y-4 text-center lg:order-2 lg:text-left">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 text-xs font-medium text-[var(--text-primary)]">
                <MicIcon className="h-3.5 w-3.5 text-[#0284C7] dark:text-[#38BDF8]" />
                <span>Real-Time Interruption</span>
              </span>
              <h3 className="font-serif text-[1.95rem] font-normal leading-[1.12] tracking-[-0.02em] text-[var(--text-primary)] sm:text-[2.45rem]">
                Interrupt anytime. It stops and listens.
              </h3>
              <p className="mx-auto max-w-md text-sm leading-relaxed text-[var(--text-muted)] sm:text-base lg:mx-0">
                No waiting for a long monologue to finish and no push-to-talk
                button. Start speaking whenever you want to explain yourself and
                the audio fades out cleanly so the conversation feels human.
              </p>
              <ul className="mx-auto max-w-md space-y-2 pt-1 text-left text-xs text-[var(--text-muted)] sm:text-sm lg:mx-0">
                <li className="flex items-start gap-2">
                  <CheckCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-[#0284C7] dark:text-[#38BDF8]" />
                  <span>Hands-free duplex listening with smooth fade-out</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-[#0284C7] dark:text-[#38BDF8]" />
                  <span>Optional Focus High mode blocks nearby room voices</span>
                </li>
              </ul>
            </div>
          </Reveal>

          {/* Row 3: Context-Aware Need Scoring (Copy Left, Interactive Stage Right) */}
          <Reveal className="grid items-center gap-8 lg:grid-cols-[0.9fr_1.1fr] lg:gap-14">
            <div className="min-w-0 space-y-4 text-center lg:text-left">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 text-xs font-medium text-[var(--text-primary)]">
                <ShieldCheckIcon className="h-3.5 w-3.5 text-[#165B46] dark:text-[#34D399]" />
                <span>Fair Need Scoring</span>
              </span>
              <h3 className="font-serif text-[1.95rem] font-normal leading-[1.12] tracking-[-0.02em] text-[var(--text-primary)] sm:text-[2.45rem]">
                Knows a real need from a late-night impulse.
              </h3>
              <p className="mx-auto max-w-md text-sm leading-relaxed text-[var(--text-muted)] sm:text-base lg:mx-0">
                KhudSe never blocks genuine essentials. Every turn is scored
                fairly across Need, Reason, Clarity, and Goal Fit so medicines
                and planned buys unlock smoothly while bored impulses pause.
              </p>
              <ul className="mx-auto max-w-md space-y-2 pt-1 text-left text-xs text-[var(--text-muted)] sm:text-sm lg:mx-0">
                <li className="flex items-start gap-2">
                  <CheckCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-[#10B981]" />
                  <span>Four transparent live awareness pillars during calls</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-[#10B981]" />
                  <span>
                    Unlocks guilt-free at {MINDFUL_UNLOCK_THRESHOLD}% or vaults
                    cleanly for 24h
                  </span>
                </li>
              </ul>
            </div>

            <div className="min-w-0 w-full">
              <PrismScoringDemo />
            </div>
          </Reveal>

          {/* Row 4: Semantic Call Memory & UPI Recall (Visual Left, Copy Right on desktop) */}
          <Reveal className="grid items-center gap-8 lg:grid-cols-[1.1fr_0.9fr] lg:gap-14">
            <div className="order-2 min-w-0 w-full lg:order-1">
              <MemoryRecallDemo />
            </div>

            <div className="order-1 min-w-0 space-y-4 text-center lg:order-2 lg:text-left">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 text-xs font-medium text-[var(--text-primary)]">
                <SparkMemoryIcon className="h-3.5 w-3.5 text-[#165B46] dark:text-[#34D399]" />
                <span>Personal Spend Memory</span>
              </span>
              <h3 className="font-serif text-[1.95rem] font-normal leading-[1.12] tracking-[-0.02em] text-[var(--text-primary)] sm:text-[2.45rem]">
                Remembers your past excuses and weekly bills.
              </h3>
              <p className="mx-auto max-w-md text-sm leading-relaxed text-[var(--text-muted)] sm:text-base lg:mx-0">
                Every past call and scanned UPI screenshot becomes living
                context. When the same midnight craving shows up three days
                later, your inner voice remembers gently and keeps you honest.
              </p>
              <ul className="mx-auto max-w-md space-y-2 pt-1 text-left text-xs text-[var(--text-muted)] sm:text-sm lg:mx-0">
                <li className="flex items-start gap-2">
                  <CheckCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-[#10B981]" />
                  <span>Matches similar past purchases and repeat excuses</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-[#10B981]" />
                  <span>Brings up your real 7-day scanned UPI total live</span>
                </li>
              </ul>
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
