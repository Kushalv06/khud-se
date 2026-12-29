import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  AnimatePresence,
  motion,
  useMotionValueEvent,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
} from "framer-motion";
import type { UserProfile } from "../lib/api";
import { UI_LANG_META, UI_LANG_ORDER, type UiLang } from "../i18n/translations";
import { useI18n } from "../i18n/I18nContext";
import { useTheme } from "../lib/ThemeContext";
import {
  ChevronDownIcon,
  CloseIcon,
  KhudSeMark,
  MenuIcon,
  MoonIcon,
  SunIcon,
} from "./Icons";
import { EDITORIAL_EASE } from "./MotionPrimitives";

interface NavbarProps {
  user: UserProfile | null;
  authLoading: boolean;
  onOpenAuth: (mode: "login" | "register") => void;
  onTryDemo: () => void;
  onLogout: () => void;
}

const SECTION_IDS = [
  "how-it-works",
  "extension",
  "playground",
  "voice-studio",
  "features",
  "benchmarks",
] as const;

const EXTRA_NAV: Record<UiLang, { features: string; stats: string }> = {
  "en-IN": { features: "Features", stats: "Stats" },
  "hi-IN": { features: "फ़ीचर्स", stats: "आँकड़े" },
  "kn-IN": { features: "ವೈಶಿಷ್ಟ್ಯಗಳು", stats: "ಅಂಕಿಅಂಶ" },
  "ta-IN": { features: "அம்சங்கள்", stats: "அளவீடுகள்" },
  "te-IN": { features: "ఫీచర్లు", stats: "గణాంకాలు" },
};

export function scrollToSection(id: string): void {
  if (id === "top") {
    window.scrollTo({ top: 0, behavior: "smooth" });
    try {
      window.history.replaceState(null, "", "#top");
    } catch {
      // Ignore history API restrictions.
    }
    return;
  }

  const target = document.getElementById(id);
  if (!target) return;

  // Measure the untransformed inner content block (ignoring outer section padding)
  const contentEl =
    id === "how-it-works"
      ? target
      : ((target.firstElementChild as HTMLElement | null) ?? target);

  const rect = contentEl.getBoundingClientRect();
  const contentTop = rect.top + window.scrollY;
  const contentHeight = rect.height;
  const navClearance = 82;
  const availableHeight = Math.max(320, window.innerHeight - navClearance);

  // Vertically center sections that fit in the viewport below the fixed navbar
  const y =
    contentHeight <= availableHeight - 24
      ? Math.max(
          0,
          contentTop - navClearance - (availableHeight - contentHeight) / 2
        )
      : Math.max(0, contentTop - navClearance - 16);

  window.scrollTo({ top: y, behavior: "smooth" });
  try {
    window.history.replaceState(null, "", `#${id}`);
  } catch {
    // Ignore history API restrictions.
  }
}

export function Navbar({
  user,
  authLoading,
  onOpenAuth,
  onTryDemo,
  onLogout,
}: NavbarProps) {
  const { lang, setLang, t } = useI18n();
  const { theme, toggleTheme } = useTheme();
  const prefersReduced = useReducedMotion();

  const [isCompact, setIsCompact] = useState(false);
  const [activeSection, setActiveSection] = useState<string>("");
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const langMenuRef = useRef<HTMLDivElement | null>(null);
  const accountMenuRef = useRef<HTMLDivElement | null>(null);
  const navRef = useRef<HTMLElement | null>(null);
  const linkRefs = useRef<Record<string, HTMLAnchorElement | null>>({});
  const navLockRef = useRef<{ clear: () => void } | null>(null);
  const pillVisibleRef = useRef(false);
  const [pill, setPill] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
    visible: boolean;
    shouldSlide: boolean;
  }>({
    left: 0,
    top: 0,
    width: 0,
    height: 0,
    visible: false,
    shouldSlide: false,
  });

  // Gradual horizontal-only morph stretched smoothly across 0px -> 560px.
  // borderRadius maps [16, 27] (not 999) so the corner rounding actually progresses smoothly
  // over the full 560px instead of snapping to a full pill at scrollY=5px (height is 54px).
  const { scrollY } = useScroll();
  const smoothScrollY = useSpring(scrollY, {
    stiffness: 180,
    damping: 32,
    mass: 0.45,
  });
  const scrollSource = prefersReduced ? scrollY : smoothScrollY;
  const maxWidth = useTransform(scrollSource, [0, 560], [1280, 1080]);
  const borderRadius = useTransform(scrollSource, [0, 560], [16, 27]);
  const padX = useTransform(scrollSource, [0, 560], [22, 16]);

  useMotionValueEvent(scrollY, "change", (latest) => {
    const nextCompact = latest > 220;
    setIsCompact((prev) => (prev === nextCompact ? prev : nextCompact));
  });

  // Clean up any active click-scroll lock on unmount
  useEffect(() => {
    return () => {
      navLockRef.current?.clear();
    };
  }, []);

  // Lock scroll-spy while a navbar-initiated smooth scroll travels across intermediate sections
  function lockActiveSection(nextId: string) {
    navLockRef.current?.clear();
    setActiveSection(nextId);

    let settleTimer = 0;
    const clear = () => {
      window.clearTimeout(settleTimer);
      window.clearTimeout(maxTimer);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("scrollend", clear);
      window.removeEventListener("wheel", clear);
      window.removeEventListener("touchstart", clear);
      window.removeEventListener("keydown", onKeyDown);
      if (navLockRef.current?.clear === clear) {
        navLockRef.current = null;
      }
    };

    const onScroll = () => {
      window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(clear, 160);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === "ArrowDown" ||
        e.key === "ArrowUp" ||
        e.key === "PageDown" ||
        e.key === "PageUp" ||
        e.key === "Home" ||
        e.key === "End" ||
        e.key === " "
      ) {
        clear();
      }
    };

    settleTimer = window.setTimeout(clear, 450);
    const maxTimer = window.setTimeout(clear, 1500);
    navLockRef.current = { clear };

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("scrollend", clear, { once: true });
    window.addEventListener("wheel", clear, { passive: true, once: true });
    window.addEventListener("touchstart", clear, { passive: true, once: true });
    window.addEventListener("keydown", onKeyDown);
  }

  // Lightweight scroll-spy to highlight the section currently in the middle of the viewport
  useEffect(() => {
    let rafId = 0;
    const updateActive = () => {
      rafId = 0;
      if (navLockRef.current) return;
      if (window.scrollY < 180) {
        setActiveSection("");
        return;
      }
      const viewportProbe = window.innerHeight * 0.42;
      let matched = "";
      for (const id of SECTION_IDS) {
        const el = document.getElementById(id);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (rect.top <= viewportProbe && rect.bottom >= viewportProbe) {
          matched = id;
          break;
        }
      }
      if (matched) {
        setActiveSection((prev) => (prev === matched ? prev : matched));
      }
    };

    const onScroll = () => {
      if (!rafId) rafId = window.requestAnimationFrame(updateActive);
    };
    updateActive();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  useEffect(() => {
    if (!langMenuOpen && !accountMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const node = e.target as Node;
      if (langMenuRef.current && !langMenuRef.current.contains(node)) {
        setLangMenuOpen(false);
      }
      if (accountMenuRef.current && !accountMenuRef.current.contains(node)) {
        setAccountMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setLangMenuOpen(false);
        setAccountMenuOpen(false);
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [langMenuOpen, accountMenuOpen]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileMenuOpen(false);
    };
    const onResize = () => {
      if (window.innerWidth >= 1024) setMobileMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onResize);
    };
  }, [mobileMenuOpen]);

  const extra = EXTRA_NAV[lang];
  const isDarkSurface = isCompact || theme === "dark";
  const accountChipLabel = user
    ? user.isGuest
      ? "Guest"
      : user.name.trim().split(/\s+/)[0] || "Account"
    : "";

  const navLinks = [
    { id: "how-it-works", label: t.nav.howItWorks },
    { id: "extension", label: t.nav.extension },
    { id: "playground", label: t.nav.playground },
    { id: "voice-studio", label: t.nav.studio },
    { id: "features", label: extra.features },
    { id: "benchmarks", label: extra.stats },
  ];

  // Measure active pill in local <nav> coordinates so the navbar width morph never disturbs it
  useLayoutEffect(() => {
    const measure = (allowSlide: boolean) => {
      const target = activeSection ? linkRefs.current[activeSection] : null;
      if (!target) {
        pillVisibleRef.current = false;
        setPill((prev) =>
          prev.visible ? { ...prev, visible: false, shouldSlide: false } : prev
        );
        return;
      }
      const wasVisible = pillVisibleRef.current;
      pillVisibleRef.current = true;
      setPill({
        left: target.offsetLeft,
        top: target.offsetTop,
        width: target.offsetWidth,
        height: target.offsetHeight,
        visible: true,
        shouldSlide: allowSlide && wasVisible,
      });
    };

    measure(true);
    const navEl = navRef.current;
    if (!navEl) return;
    const ro = new ResizeObserver(() => measure(false));
    ro.observe(navEl);
    return () => ro.disconnect();
  }, [activeSection, lang]);

  function handleNavClick(
    e: React.MouseEvent<HTMLAnchorElement>,
    id: string
  ) {
    e.preventDefault();
    setMobileMenuOpen(false);
    lockActiveSection(id === "top" ? "" : id);
    scrollToSection(id);
  }

  return (
    <header className="pointer-events-none fixed inset-x-0 top-3.5 z-40 px-3 sm:px-6">
      <div className="mx-auto flex w-full flex-col items-center">
        <motion.div
          style={{
            maxWidth,
            borderRadius,
            paddingLeft: padX,
            paddingRight: padX,
          }}
          className={`pointer-events-auto flex h-[54px] w-full items-center justify-between gap-3 backdrop-blur-xl transition-[background-color,border-color,color,box-shadow] duration-500 ${
            isCompact
              ? "border border-white/12 bg-[#111114]/94 text-[#F3F6F4] shadow-[0_18px_44px_-12px_rgba(0,0,0,0.52)]"
              : "border border-[#D8D6CE] bg-white/90 text-[#0F1412] shadow-[0_8px_28px_-14px_rgba(15,20,18,0.14)] dark:border-white/12 dark:bg-[#121215]/90 dark:text-[#F3F6F4] dark:shadow-[0_12px_32px_-12px_rgba(0,0,0,0.6)]"
          }`}
        >
          {/* Left: KhudSe mark + wordmark */}
          <a
            href="#top"
            onClick={(e) => handleNavClick(e, "top")}
            className="flex shrink-0 items-center gap-2.5 rounded-full pr-1 transition-opacity hover:opacity-85"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#165B46] text-[#F3F6F4]">
              <KhudSeMark className="h-3.5 w-3.5" />
            </span>
            <span className="text-sm font-semibold tracking-tight">
              KhudSe
            </span>
          </a>

          {/* Center: 6 section links with single persistent gliding indicator */}
          <nav
            ref={navRef}
            aria-label="Primary"
            className={`relative hidden min-w-0 items-center gap-1 text-[12.5px] font-medium lg:flex xl:gap-1.5 ${
              isDarkSurface ? "text-white/70" : "text-[#47524E]"
            }`}
          >
            <motion.span
              aria-hidden="true"
              initial={false}
              animate={{
                x: pill.left,
                y: pill.top,
                width: pill.width,
                height: pill.height,
                opacity: pill.visible ? 1 : 0,
              }}
              transition={
                prefersReduced
                  ? { duration: 0 }
                  : pill.shouldSlide
                    ? {
                        x: { type: "spring", stiffness: 360, damping: 34, mass: 0.7 },
                        y: { duration: 0 },
                        width: { type: "spring", stiffness: 360, damping: 34, mass: 0.7 },
                        height: { duration: 0 },
                        opacity: { duration: 0.18, ease: "easeOut" },
                      }
                    : {
                        x: { duration: 0 },
                        y: { duration: 0 },
                        width: { duration: 0 },
                        height: { duration: 0 },
                        opacity: { duration: 0.18, ease: "easeOut" },
                      }
              }
              className={`pointer-events-none absolute left-0 top-0 rounded-full transition-[background-color,box-shadow] duration-300 ${
                isDarkSurface
                  ? "bg-white/[0.11]"
                  : "bg-[#E8F3EE] ring-1 ring-[#C4D9CE]"
              }`}
            />
            {navLinks.map((link) => {
              const isActive = activeSection === link.id;
              return (
                <a
                  key={link.id}
                  ref={(node) => {
                    linkRefs.current[link.id] = node;
                  }}
                  href={`#${link.id}`}
                  onClick={(e) => handleNavClick(e, link.id)}
                  className={`relative whitespace-nowrap rounded-full px-2.5 py-1.5 transition-colors xl:px-3 ${
                    isActive
                      ? isDarkSurface
                        ? "text-white"
                        : "text-[#0F1412]"
                      : isDarkSurface
                        ? "hover:text-white"
                        : "hover:text-[#0F1412]"
                  }`}
                >
                  <span className="relative z-10">{link.label}</span>
                </a>
              );
            })}
          </nav>

          {/* Right: uncluttered utility + account cluster */}
          <div className="flex shrink-0 items-center gap-2">
            {/* Theme bulb toggle */}
            <button
              type="button"
              onClick={(e) => toggleTheme({ x: e.clientX, y: e.clientY })}
              aria-label={
                theme === "dark"
                  ? "Switch to light mode"
                  : "Switch to dark mode"
              }
              title={
                theme === "dark"
                  ? "Switch to light mode"
                  : "Switch to dark mode"
              }
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border transition-colors ${
                isDarkSurface
                  ? "border-white/15 bg-white/[0.06] text-white/85 hover:bg-white/14 hover:text-[#34D399]"
                  : "border-[#D8D6CE] bg-[#F4F3EE] text-[#0F1412] hover:border-[#165B46]/40 hover:text-[#165B46]"
              }`}
            >
              {theme === "dark" ? (
                <SunIcon className="h-3.5 w-3.5" />
              ) : (
                <MoonIcon className="h-3.5 w-3.5" />
              )}
            </button>

            {/* Language switcher */}
            <div className="relative shrink-0" ref={langMenuRef}>
              <button
                type="button"
                onClick={() => {
                  setAccountMenuOpen(false);
                  setLangMenuOpen((open) => !open);
                }}
                aria-expanded={langMenuOpen}
                aria-haspopup="menu"
                aria-label="Choose UI language"
                className={`inline-flex h-8 items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium transition-colors ${
                  isDarkSurface
                    ? "border-white/15 bg-white/[0.06] text-white/90 hover:bg-white/12"
                    : "border-[#D8D6CE] bg-[#F4F3EE] text-[#0F1412] hover:bg-[#EAE8E1]"
                }`}
              >
                <span>{UI_LANG_META[lang].short}</span>
                <ChevronDownIcon className="h-2.5 w-2.5 opacity-70" />
              </button>

              <AnimatePresence>
                {langMenuOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 6, scale: 0.96 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 4, scale: 0.96 }}
                    transition={{ duration: 0.16, ease: EDITORIAL_EASE }}
                    role="menu"
                    className="absolute right-0 mt-2 w-36 overflow-hidden rounded-2xl border border-[#D8D6CE] bg-white/96 p-1 text-[#0F1412] shadow-[0_18px_36px_-10px_rgba(15,20,18,0.22)] backdrop-blur-xl dark:border-white/12 dark:bg-[#141418]/96 dark:text-[#F3F6F4] dark:shadow-[0_18px_36px_-10px_rgba(0,0,0,0.65)]"
                  >
                    {UI_LANG_ORDER.map((code) => {
                      const active = lang === code;
                      return (
                        <button
                          key={code}
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setLang(code);
                            setLangMenuOpen(false);
                          }}
                          className={`flex w-full items-center justify-between rounded-xl px-3 py-1.5 text-left text-xs transition-colors ${
                            active
                              ? "bg-[#165B46] font-medium text-[#F3F6F4]"
                              : "hover:bg-[#F0EFEA] dark:hover:bg-white/10"
                          }`}
                        >
                          <span>{UI_LANG_META[code].label}</span>
                          <span className="text-[10px] opacity-75">
                            {UI_LANG_META[code].short}
                          </span>
                        </button>
                      );
                    })}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <span
              className={`hidden h-4 w-px shrink-0 sm:block ${
                isDarkSurface ? "bg-white/15" : "bg-[#D8D6CE]"
              }`}
              aria-hidden="true"
            />

            {/* Signed-in: single clean Account Pill dropdown (zero right-side clutter) */}
            {user ? (
              <div className="relative hidden sm:block" ref={accountMenuRef}>
                <button
                  type="button"
                  onClick={() => {
                    setLangMenuOpen(false);
                    setAccountMenuOpen((open) => !open);
                  }}
                  aria-expanded={accountMenuOpen}
                  aria-haspopup="menu"
                  className={`inline-flex h-8 items-center gap-2 rounded-full border px-3 text-xs font-medium transition-colors ${
                    isDarkSurface
                      ? "border-white/15 bg-white/[0.08] text-white hover:bg-white/14"
                      : "border-[#D8D6CE] bg-[#F4F3EE] text-[#0F1412] hover:bg-[#EAE8E1]"
                  }`}
                >
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      user.voiceId ? "bg-[#10B981]" : "bg-[#38BDF8]"
                    }`}
                  />
                  <span className="max-w-[90px] truncate">
                    {accountChipLabel}
                  </span>
                  <ChevronDownIcon className="h-2.5 w-2.5 opacity-70" />
                </button>

                <AnimatePresence>
                  {accountMenuOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: 6, scale: 0.96 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 4, scale: 0.96 }}
                      transition={{ duration: 0.16, ease: EDITORIAL_EASE }}
                      role="menu"
                      className="absolute right-0 mt-2 w-56 overflow-hidden rounded-2xl border border-[#D8D6CE] bg-white/96 p-2 text-[#0F1412] shadow-[0_20px_42px_-12px_rgba(15,20,18,0.24)] backdrop-blur-xl dark:border-white/12 dark:bg-[#141418]/96 dark:text-[#F3F6F4] dark:shadow-[0_20px_42px_-12px_rgba(0,0,0,0.7)]"
                    >
                      <div className="border-b border-[var(--border-subtle)] px-2.5 pb-2.5 pt-1">
                        <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                          {user.name}
                        </p>
                        <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                          {user.voiceId
                            ? "Cloned voice active"
                            : user.isGuest
                              ? "2-hour guest sandbox"
                              : "Using Bulbul v4 Flash"}
                        </p>
                      </div>

                      <div className="mt-1.5 space-y-1">
                        {user.isGuest && (
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setAccountMenuOpen(false);
                              onOpenAuth("register");
                            }}
                            className="flex w-full items-center justify-center rounded-xl bg-[#165B46] px-3 py-2 text-xs font-semibold text-[#F3F6F4] transition-colors hover:bg-[#104535]"
                          >
                            {t.nav.saveAccount}
                          </button>
                        )}
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setAccountMenuOpen(false);
                            onLogout();
                          }}
                          className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                        >
                          <span>{t.nav.signOut}</span>
                        </button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            ) : (
              <div className="hidden items-center gap-2 sm:flex">
                <button
                  type="button"
                  onClick={() => onOpenAuth("login")}
                  className={`whitespace-nowrap px-2 py-1 text-xs font-medium transition-colors ${
                    isDarkSurface
                      ? "text-white/80 hover:text-white"
                      : "text-[#47524E] hover:text-[#0F1412]"
                  }`}
                >
                  {t.nav.signIn}
                </button>
                <button
                  type="button"
                  disabled={authLoading}
                  onClick={onTryDemo}
                  className={`h-8 whitespace-nowrap rounded-full px-3.5 text-xs font-semibold transition-colors disabled:opacity-60 ${
                    isDarkSurface
                      ? "bg-[#F3F6F4] text-[#0F1412] hover:bg-[#D1FAE5] hover:text-[#104535]"
                      : "bg-[#0F1412] text-[#F3F6F4] hover:bg-[#165B46]"
                  }`}
                >
                  {authLoading ? t.nav.starting : t.nav.tryDemo}
                </button>
              </div>
            )}

            {/* Mobile menu toggle (< 1024px) */}
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-expanded={mobileMenuOpen}
              aria-label={mobileMenuOpen ? "Close menu" : "Open navigation menu"}
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border transition-colors lg:hidden ${
                isDarkSurface
                  ? "border-white/15 bg-white/[0.06] text-white/90 hover:bg-white/14"
                  : "border-[#D8D6CE] bg-[#F4F3EE] text-[#0F1412] hover:bg-[#EAE8E1]"
              }`}
            >
              {mobileMenuOpen ? (
                <CloseIcon className="h-4 w-4" />
              ) : (
                <MenuIcon className="h-4 w-4" />
              )}
            </button>
          </div>
        </motion.div>

        {/* Mobile navigation & account sheet (< 1024px) */}
        <AnimatePresence>
          {mobileMenuOpen && (
            <motion.div
              initial={{ opacity: 0, y: -8, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.98 }}
              transition={{ duration: 0.2, ease: EDITORIAL_EASE }}
              className="pointer-events-auto mt-2 w-full max-w-lg rounded-2xl border border-[#D8D6CE] bg-white/96 p-4 text-[#0F1412] shadow-[0_22px_48px_-14px_rgba(15,20,18,0.28)] backdrop-blur-xl dark:border-white/12 dark:bg-[#141418]/96 dark:text-[#F3F6F4] dark:shadow-[0_24px_52px_-14px_rgba(0,0,0,0.75)] lg:hidden"
            >
              <nav
                aria-label="Mobile navigation"
                className="grid grid-cols-2 gap-1.5"
              >
                {navLinks.map((link) => (
                  <a
                    key={link.id}
                    href={`#${link.id}`}
                    onClick={(e) => handleNavClick(e, link.id)}
                    className={`rounded-xl px-3 py-2.5 text-sm font-medium transition-colors ${
                      activeSection === link.id
                        ? "bg-[#E8F3EE] text-[#165B46] dark:bg-[#14251E] dark:text-[#34D399]"
                        : "text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                    }`}
                  >
                    {link.label}
                  </a>
                ))}
              </nav>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3 sm:hidden">
                {user ? (
                  <>
                    <div className="flex min-w-0 items-center gap-2 text-xs">
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${
                          user.voiceId ? "bg-[#10B981]" : "bg-[#38BDF8]"
                        }`}
                      />
                      <span className="truncate font-medium text-[var(--text-primary)]">
                        {user.name}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {user.isGuest && (
                        <button
                          type="button"
                          onClick={() => {
                            setMobileMenuOpen(false);
                            onOpenAuth("register");
                          }}
                          className="rounded-full bg-[#165B46] px-3 py-1.5 text-xs font-semibold text-[#F3F6F4]"
                        >
                          {t.nav.saveAccount}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setMobileMenuOpen(false);
                          onLogout();
                        }}
                        className="rounded-full border border-[var(--border-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--text-muted)]"
                      >
                        {t.nav.signOut}
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        onOpenAuth("login");
                      }}
                      className="flex-1 rounded-full border border-[var(--border-subtle)] py-2 text-xs font-medium text-[var(--text-primary)]"
                    >
                      {t.nav.signIn}
                    </button>
                    <button
                      type="button"
                      disabled={authLoading}
                      onClick={() => {
                        setMobileMenuOpen(false);
                        onTryDemo();
                      }}
                      className="flex-1 rounded-full bg-[#165B46] py-2 text-xs font-semibold text-[#F3F6F4] disabled:opacity-60"
                    >
                      {authLoading ? t.nav.starting : t.nav.tryDemo}
                    </button>
                  </>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </header>
  );
}
