import { useEffect, useState, type FormEvent } from "react";
import { CloseIcon, KhudSeMark } from "./Icons";

interface AuthModalProps {
  isOpen: boolean;
  mode: "login" | "register";
  loading: boolean;
  error: string | null;
  onModeChange: (mode: "login" | "register") => void;
  onClose: () => void;
  onSubmit: (payload: {
    mode: "login" | "register";
    name: string;
    email: string;
    password: string;
  }) => Promise<void>;
  onGuestContinue: () => Promise<void>;
}

export function AuthModal({
  isOpen,
  mode,
  loading,
  error,
  onModeChange,
  onClose,
  onSubmit,
  onGuestContinue,
}: AuthModalProps) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) {
    return null;
  }

  async function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await onSubmit({ mode, name, email, password });
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#090C0B]/60 p-4 backdrop-blur-sm animate-overlay-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      onClick={onClose}
    >
      <div
        className="khudse-card relative w-full max-w-md rounded-3xl p-7 text-[var(--text-primary)]"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close sign in dialog"
          className="absolute right-5 top-5 flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
        >
          <CloseIcon className="h-4 w-4" />
        </button>

        <div className="mb-6 flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#165B46] text-[#F3F6F4]">
            <KhudSeMark className="h-4 w-4" />
          </span>
          <h2
            id="auth-modal-title"
            className="font-serif text-3xl leading-none text-[var(--text-primary)]"
          >
            {mode === "register" ? "Create your account" : "Welcome back"}
          </h2>
        </div>

        <div className="mb-5 grid grid-cols-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-1 text-xs font-medium">
          <button
            type="button"
            onClick={() => onModeChange("login")}
            className={`rounded-full py-2 transition-all ${
              mode === "login"
                ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm"
                : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => onModeChange("register")}
            className={`rounded-full py-2 transition-all ${
              mode === "register"
                ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm"
                : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            }`}
          >
            Create Account
          </button>
        </div>

        {error && (
          <div className="mb-4 rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200">
            {error}
          </div>
        )}

        <form onSubmit={handleFormSubmit} className="space-y-3.5">
          {mode === "register" && (
            <label className="block space-y-1.5 text-xs font-medium text-[var(--text-muted)]">
              <span>Full Name</span>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Aarav Sharma"
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-faint)] focus:border-[#165B46] focus:outline-none dark:focus:border-[#34D399]"
              />
            </label>
          )}

          <label className="block space-y-1.5 text-xs font-medium text-[var(--text-muted)]">
            <span>Email</span>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-faint)] focus:border-[#165B46] focus:outline-none dark:focus:border-[#34D399]"
            />
          </label>

          <label className="block space-y-1.5 text-xs font-medium text-[var(--text-muted)]">
            <span>Password</span>
            <input
              type="password"
              required
              minLength={mode === "register" ? 6 : 1}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={
                mode === "register"
                  ? "At least 6 characters"
                  : "Enter your password"
              }
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-faint)] focus:border-[#165B46] focus:outline-none dark:focus:border-[#34D399]"
            />
          </label>

          <button
            type="submit"
            disabled={loading}
            className="mt-1 w-full rounded-full bg-[#165B46] py-3 text-sm font-semibold text-[#F3F6F4] transition-colors hover:bg-[#104535] disabled:opacity-60"
          >
            {loading
              ? "Please wait..."
              : mode === "register"
                ? "Create Free Account"
                : "Sign In"}
          </button>
        </form>

        <div className="my-5 flex items-center gap-3 text-[11px] text-[var(--text-faint)]">
          <span className="h-px flex-1 bg-[var(--border-subtle)]" />
          <span>or explore instantly</span>
          <span className="h-px flex-1 bg-[var(--border-subtle)]" />
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={onGuestContinue}
          className="w-full rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-2.5 text-sm font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] disabled:opacity-60"
        >
          Continue as Guest Demo
        </button>
        <p className="mt-3 text-center text-[11px] text-[var(--text-faint)]">
          Private 2-hour sandbox with a starter goal. No card or signup needed.
        </p>
      </div>
    </div>
  );
}
