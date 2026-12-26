import { useState, type FormEvent } from "react";
import { CloseIcon, WaveformMark } from "./Icons";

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

  if (!isOpen) {
    return null;
  }

  async function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await onSubmit({ mode, name, email, password });
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B0D10]/50 p-4 backdrop-blur-sm animate-overlay-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      onClick={onClose}
    >
      <div
        className="khudse-card relative w-full max-w-md rounded-3xl p-7"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close sign in dialog"
          className="absolute right-5 top-5 flex h-8 w-8 items-center justify-center rounded-full text-[#57534E] transition-colors hover:bg-[#EFECE5] hover:text-[#141517]"
        >
          <CloseIcon className="h-4 w-4" />
        </button>

        <div className="mb-6 flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#141517] text-[#FCFBF9]">
            <WaveformMark className="h-4 w-4" />
          </span>
          <h2
            id="auth-modal-title"
            className="font-serif text-3xl leading-none text-[#141517]"
          >
            {mode === "register" ? "Create your account" : "Welcome back"}
          </h2>
        </div>

        <div className="mb-5 grid grid-cols-2 rounded-full border border-[#E6E3DC] bg-[#F2F0EA] p-1 text-xs font-medium">
          <button
            type="button"
            onClick={() => onModeChange("login")}
            className={`rounded-full py-2 transition-all ${
              mode === "login"
                ? "bg-[#FCFBF9] text-[#141517] shadow-sm"
                : "text-[#57534E] hover:text-[#141517]"
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => onModeChange("register")}
            className={`rounded-full py-2 transition-all ${
              mode === "register"
                ? "bg-[#FCFBF9] text-[#141517] shadow-sm"
                : "text-[#57534E] hover:text-[#141517]"
            }`}
          >
            Create Account
          </button>
        </div>

        {error && (
          <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800">
            {error}
          </div>
        )}

        <form onSubmit={handleFormSubmit} className="space-y-3.5">
          {mode === "register" && (
            <label className="block space-y-1.5 text-xs font-medium text-[#57534E]">
              <span>Full Name</span>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Aarav Sharma"
                className="w-full rounded-xl border border-[#E6E3DC] bg-[#F6F5F1] px-3.5 py-2.5 text-sm text-[#141517] placeholder:text-[#A39E93] focus:border-[#1B4D3E] focus:outline-none"
              />
            </label>
          )}

          <label className="block space-y-1.5 text-xs font-medium text-[#57534E]">
            <span>Email</span>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full rounded-xl border border-[#E6E3DC] bg-[#F6F5F1] px-3.5 py-2.5 text-sm text-[#141517] placeholder:text-[#A39E93] focus:border-[#1B4D3E] focus:outline-none"
            />
          </label>

          <label className="block space-y-1.5 text-xs font-medium text-[#57534E]">
            <span>Password</span>
            <input
              type="password"
              required
              minLength={mode === "register" ? 6 : 1}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 6 characters"
              className="w-full rounded-xl border border-[#E6E3DC] bg-[#F6F5F1] px-3.5 py-2.5 text-sm text-[#141517] placeholder:text-[#A39E93] focus:border-[#1B4D3E] focus:outline-none"
            />
          </label>

          <button
            type="submit"
            disabled={loading}
            className="mt-1 w-full rounded-full bg-[#1B4D3E] py-3 text-sm font-semibold text-[#FCFBF9] transition-colors hover:bg-[#143B2F] disabled:opacity-60"
          >
            {loading
              ? "Please wait..."
              : mode === "register"
                ? "Create Free Account"
                : "Sign In"}
          </button>
        </form>

        <div className="my-5 flex items-center gap-3 text-[11px] text-[#8A847A]">
          <span className="h-px flex-1 bg-[#E6E3DC]" />
          <span>or explore instantly</span>
          <span className="h-px flex-1 bg-[#E6E3DC]" />
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={onGuestContinue}
          className="w-full rounded-full border border-[#E6E3DC] bg-[#FCFBF9] py-2.5 text-sm font-medium text-[#141517] transition-colors hover:bg-[#EFECE5] disabled:opacity-60"
        >
          Continue as Guest Demo
        </button>
        <p className="mt-3 text-center text-[11px] text-[#78716C]">
          Private 2-hour sandbox with a starter goal. No card or signup needed.
        </p>
      </div>
    </div>
  );
}

