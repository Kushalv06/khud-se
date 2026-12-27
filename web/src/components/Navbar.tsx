import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import type { UserProfile } from "../lib/api";
import { UI_LANG_META, UI_LANG_ORDER } from "../i18n/translations";
import { useI18n } from "../i18n/I18nContext";
import { ChevronDownIcon, KhudSeMark } from "./Icons";
import { EDITORIAL_EASE } from "./MotionPrimitives";

interface NavbarProps {
  user: UserProfile | null;
  authLoading: boolean;
  onOpenAuth: (mode: "login" | "register") => void;
  onTryDemo: () => void;
  onLogout: () => void;
}

export function Navbar({
  user,
  authLoading,
  onOpenAuth,
  onTryDemo,
  onLogout,
}: NavbarProps) {
  const { lang, setLang, t } = useI18n();
  const [scrolled, setScrolled] = useState(false);
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const langMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 40);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (!langMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (
        langMenuRef.current &&
        !langMenuRef.current.contains(e.target as Node)
      ) {
        setLangMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLangMenuOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [langMenuOpen]);

  return (
    <header className="pointer-events-none fixed inset-x-0 top-4 z-40 flex justify-center px-3 sm:px-4">
      <motion.div
        layout
        transition={{ duration: 0.3, ease: EDITORIAL_EASE }}
        className={`pointer-events-auto flex max-w-full items-center gap-1.5 rounded-full border border-white/12 bg-[#141517]/92 text-[#FCFBF9] backdrop-blur-xl transition-all duration-300 sm:gap-4 ${
          scrolled
            ? "scale-[0.985] px-2 py-1.5 shadow-[0_16px_40px_-10px_rgba(20,21,23,0.52)] sm:px-3.5"
            : "px-2.5 py-2 shadow-[0_10px_30px_-10px_rgba(20,21,23,0.36)] sm:px-4"
        }`}
      >
        {/* Left: KhudSe Pause-Echo mark + wordmark */}
        <a
          href="#top"
          className="flex shrink-0 items-center gap-2 rounded-full pr-1 text-[#FCFBF9] transition-opacity hover:opacity-85"
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#1B4D3E] text-[#FCFBF9]">
            <KhudSeMark className="h-3.5 w-3.5" />
          </span>
          <span className="hidden text-sm font-semibold tracking-tight sm:inline">
            KhudSe
          </span>
        </a>

        {/* Center: section links (desktop) */}
        <nav
          aria-label="Primary"
          className="hidden items-center gap-5 text-xs font-medium text-white/75 md:flex"
        >
          <a
            href="#how-it-works"
            className="whitespace-nowrap transition-colors hover:text-white"
          >
            {t.nav.howItWorks}
          </a>
          <a
            href="#playground"
            className="whitespace-nowrap transition-colors hover:text-white"
          >
            {t.nav.playground}
          </a>
          <a
            href="#voice-studio"
            className="whitespace-nowrap transition-colors hover:text-white"
          >
            {t.nav.studio}
          </a>
          <a
            href="#extension"
            className="whitespace-nowrap transition-colors hover:text-white"
          >
            {t.nav.extension}
          </a>
        </nav>

        <span
          className="hidden h-4 w-px shrink-0 bg-white/15 md:block"
          aria-hidden="true"
        />

        {/* Right: compact language switcher + auth/demo actions */}
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <div className="relative" ref={langMenuRef}>
            <button
              type="button"
              onClick={() => setLangMenuOpen((open) => !open)}
              aria-expanded={langMenuOpen}
              aria-haspopup="menu"
              aria-label="Choose UI language"
              className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/[0.06] px-2.5 py-1 text-[11px] font-medium text-white/90 transition-colors hover:bg-white/12"
            >
              <span>{UI_LANG_META[lang].short}</span>
              <ChevronDownIcon className="h-2.5 w-2.5 text-white/70" />
            </button>

            <AnimatePresence>
              {langMenuOpen && (
                <motion.div
                  initial={{ opacity: 0, y: 6, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 4, scale: 0.96 }}
                  transition={{ duration: 0.16, ease: EDITORIAL_EASE }}
                  role="menu"
                  className="absolute right-0 mt-2 w-36 overflow-hidden rounded-2xl border border-white/12 bg-[#141517]/95 p-1 shadow-[0_18px_36px_-10px_rgba(0,0,0,0.5)] backdrop-blur-xl"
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
                            ? "bg-[#1B4D3E] font-medium text-[#FCFBF9]"
                            : "text-white/80 hover:bg-white/10 hover:text-white"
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

          {user ? (
            <>
              <div className="flex items-center gap-1.5 pl-0.5 text-xs text-white/85">
                <span
                  className={`h-2 w-2 shrink-0 rounded-full ${
                    user.voiceId ? "bg-[#34D399]" : "bg-white/40"
                  }`}
                  title={
                    user.voiceId
                      ? "Cloned voice ready"
                      : "Using Bulbul v4 Flash"
                  }
                />
                <span className="hidden max-w-[96px] truncate font-medium sm:inline">
                  {user.name}
                </span>
              </div>
              {user.isGuest && (
                <button
                  type="button"
                  onClick={() => onOpenAuth("register")}
                  className="whitespace-nowrap rounded-full bg-[#1B4D3E] px-3 py-1.5 text-[11px] font-semibold text-[#FCFBF9] transition-colors hover:bg-[#143B2F] sm:text-xs"
                >
                  {t.nav.saveAccount}
                </button>
              )}
              <button
                type="button"
                onClick={onLogout}
                className="whitespace-nowrap px-2 py-1 text-[11px] font-medium text-white/75 transition-colors hover:text-white sm:text-xs"
              >
                {t.nav.signOut}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onOpenAuth("login")}
                className="whitespace-nowrap px-2 py-1 text-xs font-medium text-white/80 transition-colors hover:text-white"
              >
                {t.nav.signIn}
              </button>
              <button
                type="button"
                disabled={authLoading}
                onClick={onTryDemo}
                className="whitespace-nowrap rounded-full bg-[#FCFBF9] px-3.5 py-1.5 text-xs font-semibold text-[#141517] transition-colors hover:bg-[#E8F3EE] hover:text-[#1B4D3E] disabled:opacity-60"
              >
                {authLoading ? t.nav.starting : t.nav.tryDemo}
              </button>
            </>
          )}
        </div>
      </motion.div>
    </header>
  );
}
