import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import {
  TRANSLATIONS,
  UI_LANG_ORDER,
  type Translations,
  type UiLang,
} from "./translations";

const UI_LANG_STORAGE_KEY = "khudse_ui_lang";

interface I18nContextValue {
  lang: UiLang;
  setLang: (next: UiLang) => void;
  t: Translations;
}

const I18nContext = createContext<I18nContextValue | null>(null);

function readInitialLang(): UiLang {
  try {
    const saved = window.localStorage.getItem(UI_LANG_STORAGE_KEY);
    if (saved && (UI_LANG_ORDER as readonly string[]).includes(saved)) {
      return saved as UiLang;
    }
  } catch {
    // Ignore storage read failures (private browsing).
  }
  return "en-IN";
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<UiLang>(readInitialLang);

  const setLang = (next: UiLang) => {
    setLangState(next);
    try {
      window.localStorage.setItem(UI_LANG_STORAGE_KEY, next);
    } catch {
      // Ignore storage write failures.
    }
  };

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  return (
    <I18nContext.Provider value={{ lang, setLang, t: TRANSLATIONS[lang] }}>
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error("useI18n must be used inside I18nProvider");
  }
  return ctx;
}

