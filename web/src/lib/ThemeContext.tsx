import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";

export type ThemeMode = "light" | "dark";

const THEME_STORAGE_KEY = "khudse_theme";

interface ViewTransitionLike {
  ready: Promise<void>;
  finished?: Promise<void>;
}

type DocumentWithViewTransition = Omit<Document, "startViewTransition"> & {
  startViewTransition?: (callback: () => void) => ViewTransitionLike;
};

interface ThemeContextValue {
  theme: ThemeMode;
  toggleTheme: (origin?: { x: number; y: number }) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function readInitialTheme(): ThemeMode {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "dark" || saved === "light") {
      return saved;
    }
  } catch {
    // Ignore storage read failures.
  }
  return "light";
}

function applyThemeToDom(mode: ThemeMode): void {
  const root = document.documentElement;
  if (mode === "dark") {
    root.classList.add("dark");
    root.style.colorScheme = "dark";
  } else {
    root.classList.remove("dark");
    root.style.colorScheme = "light";
  }
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    // Ignore storage write failures.
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<ThemeMode>(readInitialTheme);
  const transitionIdRef = useRef(0);
  const cleanupTimerRef = useRef<number | null>(null);

  useEffect(() => {
    applyThemeToDom(theme);
  }, [theme]);

  useEffect(() => {
    return () => {
      if (cleanupTimerRef.current !== null) {
        window.clearTimeout(cleanupTimerRef.current);
      }
      document.documentElement.classList.remove("theme-transitioning");
    };
  }, []);

  const toggleTheme = useCallback(
    (origin?: { x: number; y: number }) => {
      const next: ThemeMode = theme === "dark" ? "light" : "dark";
      const prefersReduced = window.matchMedia(
        "(prefers-reduced-motion: reduce)"
      ).matches;
      const doc = document as DocumentWithViewTransition;

      if (prefersReduced || typeof doc.startViewTransition !== "function") {
        setTheme(next);
        applyThemeToDom(next);
        return;
      }

      const root = document.documentElement;
      const myId = ++transitionIdRef.current;
      if (cleanupTimerRef.current !== null) {
        window.clearTimeout(cleanupTimerRef.current);
      }

      const finishCleanup = () => {
        if (transitionIdRef.current !== myId) return;
        if (cleanupTimerRef.current !== null) {
          window.clearTimeout(cleanupTimerRef.current);
          cleanupTimerRef.current = null;
        }
        root.classList.remove("theme-transitioning");
      };

      const x = origin?.x ?? window.innerWidth - 64;
      const y = origin?.y ?? 32;
      const endRadius = Math.hypot(
        Math.max(x, window.innerWidth - x),
        Math.max(y, window.innerHeight - y)
      );

      // Freeze competing CSS transitions and heavy blurs during the snapshot wipe
      root.classList.add("theme-transitioning");
      cleanupTimerRef.current = window.setTimeout(finishCleanup, 900);

      let transition: ViewTransitionLike;
      try {
        transition = doc.startViewTransition(() => {
          applyThemeToDom(next);
          flushSync(() => {
            setTheme(next);
          });
        });
      } catch {
        applyThemeToDom(next);
        setTheme(next);
        finishCleanup();
        return;
      }

      transition.ready
        .then(() => {
          const anim = root.animate(
            {
              clipPath: [
                `circle(0px at ${x}px ${y}px)`,
                `circle(${endRadius}px at ${x}px ${y}px)`,
              ],
            },
            {
              duration: 460,
              easing: "cubic-bezier(0.22, 1, 0.36, 1)",
              pseudoElement: "::view-transition-new(root)",
            }
          );
          anim.onfinish = finishCleanup;
        })
        .catch(() => {
          finishCleanup();
        });

      transition.finished?.finally(finishCleanup).catch(finishCleanup);
    },
    [theme]
  );

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error("useTheme must be used inside ThemeProvider");
  }
  return ctx;
}
