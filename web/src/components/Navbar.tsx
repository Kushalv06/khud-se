import type { UserProfile } from "../lib/api";
import { ArrowRightIcon, WaveformMark } from "./Icons";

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
  return (
    <header className="sticky top-0 z-40 border-b border-[#E6E3DC]/70 bg-[#F6F5F1]/82 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5 sm:px-8">
        {/* Left: wordmark */}
        <a
          href="#top"
          className="flex shrink-0 items-center gap-2.5 text-[#141517] transition-opacity hover:opacity-80"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#141517] text-[#FCFBF9]">
            <WaveformMark className="h-4 w-4" />
          </span>
          <span className="text-[17px] font-semibold tracking-tight">
            KhudSe
          </span>
        </a>

        {/* Center: section jump links */}
        <nav
          aria-label="Primary"
          className="hidden items-center gap-7 text-sm font-medium text-[#57534E] md:flex"
        >
          <a href="#playground" className="transition-colors hover:text-[#141517]">
            Playground
          </a>
          <a
            href="#voice-studio"
            className="transition-colors hover:text-[#141517]"
          >
            Voice Studio
          </a>
          <a href="#vault" className="transition-colors hover:text-[#141517]">
            Vault
          </a>
          <a href="#extension" className="transition-colors hover:text-[#141517]">
            Extension
          </a>
        </nav>

        {/* Right: auth / demo CTA */}
        <div className="flex shrink-0 items-center gap-2.5">
          {user ? (
            <>
              <div className="hidden items-center gap-2 rounded-full border border-[#E6E3DC] bg-[#FCFBF9] px-3 py-1.5 text-xs text-[#141517] sm:flex">
                <span
                  className={`h-2 w-2 rounded-full ${
                    user.voiceId ? "bg-[#1B4D3E]" : "bg-[#B8B2A6]"
                  }`}
                  title={
                    user.voiceId ? "Cloned voice ready" : "Using Bulbul v4 Flash"
                  }
                />
                <span className="max-w-[120px] truncate font-medium">
                  {user.name}
                </span>
                {user.isGuest && (
                  <span className="rounded-full bg-[#E8F3EE] px-2 py-0.5 text-[10px] font-semibold text-[#1B4D3E]">
                    Guest
                  </span>
                )}
              </div>
              {user.isGuest && (
                <button
                  type="button"
                  onClick={() => onOpenAuth("register")}
                  className="rounded-full bg-[#1B4D3E] px-3.5 py-2 text-xs font-medium text-[#FCFBF9] transition-colors hover:bg-[#143B2F]"
                >
                  Save Account
                </button>
              )}
              <button
                type="button"
                onClick={onLogout}
                className="rounded-full border border-[#E6E3DC] bg-[#FCFBF9] px-3.5 py-2 text-xs font-medium text-[#57534E] transition-colors hover:border-[#D6D2C9] hover:text-[#141517]"
              >
                Sign Out
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onOpenAuth("login")}
                className="rounded-full border border-transparent px-3.5 py-2 text-sm font-medium text-[#141517] transition-colors hover:bg-[#EAE7DF]"
              >
                Sign In
              </button>
              <button
                type="button"
                disabled={authLoading}
                onClick={onTryDemo}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#141517] px-4 py-2 text-sm font-medium text-[#FCFBF9] transition-all hover:bg-[#1B4D3E] disabled:opacity-60"
              >
                <span>{authLoading ? "Starting..." : "Try Live Demo"}</span>
                <ArrowRightIcon className="h-3.5 w-3.5" />
              </button>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

