import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ApiError,
  TOKEN_STORAGE_KEY,
  cloneVoice,
  deleteClonedVoice,
  fetchMe,
  loginUser,
  registerUser,
  speakInVoice,
  type UserProfile,
} from "./lib/api";
import {
  analyzePcm16Quality,
  encodeWavFromPcm16,
  type AudioQualityReport,
} from "./lib/wavEncoder";
import { LiveSttCard } from "./components/LiveSttCard";
import { DebateCard } from "./components/DebateCard";

const LANGUAGE_OPTIONS = [
  { code: "en-IN", label: "English (India)" },
  { code: "hi-IN", label: "Hindi" },
  { code: "kn-IN", label: "Kannada" },
  { code: "ta-IN", label: "Tamil" },
  { code: "te-IN", label: "Telugu" },
] as const;

function formatTimer(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

function getErrorMessage(err: unknown): string {
  if (err instanceof ApiError || err instanceof Error) {
    return err.message;
  }
  return "Something went wrong";
}

export default function App() {
  // Card 1: Auth state
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [token, setToken] = useState<string | null>(() =>
    localStorage.getItem(TOKEN_STORAGE_KEY)
  );
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Card 2: Recorder & clone state
  const [consentChecked, setConsentChecked] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [actualSampleRate, setActualSampleRate] = useState<number | null>(null);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);
  const [referenceText, setReferenceText] = useState<string | null>(null);
  const [voiceLoading, setVoiceLoading] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [audioQuality, setAudioQuality] = useState<AudioQualityReport | null>(null);

  // Card 3: Speak state
  const [speakText, setSpeakText] = useState(
    "Hey future me, stay focused and finish what you started today."
  );
  const [speakLang, setSpeakLang] = useState<string>("en-IN");
  const [speakLoading, setSpeakLoading] = useState(false);
  const [speakError, setSpeakError] = useState<string | null>(null);
  const [outputAudioUrl, setOutputAudioUrl] = useState<string | null>(null);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const workletNodeRef = useRef<AudioWorkletNode | null>(null);
  const silentGainRef = useRef<GainNode | null>(null);
  const chunksRef = useRef<Int16Array[]>([]);
  const timerRef = useRef<number | null>(null);
  const outputAudioRef = useRef<HTMLAudioElement | null>(null);

  // Restore session on load
  useEffect(() => {
    if (!token) {
      setUser(null);
      return;
    }

    let cancelled = false;
    setAuthLoading(true);
    setAuthError(null);

    fetchMe(token)
      .then(({ user: currentUser }) => {
        if (!cancelled) {
          setUser(currentUser);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 401) {
          localStorage.removeItem(TOKEN_STORAGE_KEY);
          setToken(null);
          setUser(null);
        }
        setAuthError(getErrorMessage(err));
      })
      .finally(() => {
        if (!cancelled) {
          setAuthLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [token]);

  // Revoke object URLs on replacement/unmount
  useEffect(() => {
    return () => {
      if (recordedUrl) {
        URL.revokeObjectURL(recordedUrl);
      }
    };
  }, [recordedUrl]);

  useEffect(() => {
    return () => {
      if (outputAudioUrl) {
        URL.revokeObjectURL(outputAudioUrl);
      }
    };
  }, [outputAudioUrl]);

  // Cleanup active recording if component unmounts
  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
      }
      sourceNodeRef.current?.disconnect();
      workletNodeRef.current?.disconnect();
      silentGainRef.current?.disconnect();
      streamRef.current?.getTracks().forEach((track) => track.stop());
      if (audioCtxRef.current && audioCtxRef.current.state !== "closed") {
        void audioCtxRef.current.close();
      }
    };
  }, []);

  async function handleAuthSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAuthError(null);
    setAuthLoading(true);

    try {
      const result =
        authMode === "register"
          ? await registerUser({ name, email, password })
          : await loginUser({ email, password });

      localStorage.setItem(TOKEN_STORAGE_KEY, result.token);
      setToken(result.token);
      setUser(result.user);
      setPassword("");
    } catch (err) {
      setAuthError(getErrorMessage(err));
    } finally {
      setAuthLoading(false);
    }
  }

  function handleLogout() {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    setToken(null);
    setUser(null);
    setReferenceText(null);
    setVoiceNotice(null);
    setVoiceError(null);
    setSpeakError(null);
    setRecordedBlob(null);
    setRecordedUrl(null);
    setOutputAudioUrl(null);
  }

  async function handleStartRecording() {
    // User gesture rule: create AudioContext, resume it, and request mic immediately.
    const audioCtx = new AudioContext({ sampleRate: 16000 });
    const resumePromise = audioCtx.resume();
    const streamPromise = navigator.mediaDevices.getUserMedia({ audio: true });

    setVoiceError(null);
    setVoiceNotice(null);
    setRecordedBlob(null);
    setRecordedUrl(null);
    setAudioQuality(null);
    setRecordingSeconds(0);
    chunksRef.current = [];
    audioCtxRef.current = audioCtx;
    setActualSampleRate(audioCtx.sampleRate);

    let acquiredStream: MediaStream | null = null;
    try {
      const [, stream] = await Promise.all([
        resumePromise,
        streamPromise,
        audioCtx.audioWorklet.addModule("/pcm-processor.js"),
      ]);
      acquiredStream = stream;
      streamRef.current = stream;

      const sourceNode = audioCtx.createMediaStreamSource(stream);
      const workletNode = new AudioWorkletNode(audioCtx, "pcm-processor");
      const silentGain = audioCtx.createGain();
      silentGain.gain.value = 0;

      workletNode.port.onmessage = (event: MessageEvent<ArrayBuffer>) => {
        if (event.data instanceof ArrayBuffer) {
          chunksRef.current.push(new Int16Array(event.data));
        }
      };

      sourceNode.connect(workletNode);
      workletNode.connect(silentGain);
      silentGain.connect(audioCtx.destination);

      sourceNodeRef.current = sourceNode;
      workletNodeRef.current = workletNode;
      silentGainRef.current = silentGain;

      setIsRecording(true);
      timerRef.current = window.setInterval(() => {
        setRecordingSeconds((prev) => prev + 1);
      }, 1000);
    } catch (err) {
      acquiredStream?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      if (audioCtx.state !== "closed") {
        await audioCtx.close();
      }
      audioCtxRef.current = null;
      setIsRecording(false);
      setVoiceError(`Microphone recording failed: ${getErrorMessage(err)}`);
    }
  }

  async function handleStopRecording() {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }

    setIsRecording(false);

    const workletNode = workletNodeRef.current;
    const sourceNode = sourceNodeRef.current;
    const silentGain = silentGainRef.current;
    const stream = streamRef.current;
    const audioCtx = audioCtxRef.current;
    const sampleRate = audioCtx?.sampleRate ?? actualSampleRate ?? 16000;

    if (workletNode) {
      workletNode.port.postMessage("flush");
      await new Promise((resolve) => window.setTimeout(resolve, 50));
      workletNode.port.onmessage = null;
    }

    sourceNode?.disconnect();
    workletNode?.disconnect();
    silentGain?.disconnect();
    stream?.getTracks().forEach((track) => track.stop());

    if (audioCtx && audioCtx.state !== "closed") {
      await audioCtx.close();
    }

    sourceNodeRef.current = null;
    workletNodeRef.current = null;
    silentGainRef.current = null;
    streamRef.current = null;
    audioCtxRef.current = null;

    const quality = analyzePcm16Quality(chunksRef.current, sampleRate);
    const wavBlob = encodeWavFromPcm16(chunksRef.current, sampleRate);
    chunksRef.current = [];
    setActualSampleRate(sampleRate);
    setAudioQuality(quality);
    setRecordedBlob(wavBlob);
    setRecordedUrl(URL.createObjectURL(wavBlob));
  }

  async function handleCloneVoice() {
    if (!token || !recordedBlob) return;
    if (!consentChecked) {
      setVoiceError("Please confirm the consent checkbox before cloning.");
      return;
    }

    setVoiceLoading(true);
    setVoiceError(null);
    setVoiceNotice(null);

    try {
      const result = await cloneVoice(token, recordedBlob, "en-IN");
      setReferenceText(result.referenceText);
      setUser((prev) => (prev ? { ...prev, voiceId: result.voiceId } : prev));
      setVoiceNotice("Voice cloned and saved to your account.");
    } catch (err) {
      setVoiceError(getErrorMessage(err));
    } finally {
      setVoiceLoading(false);
    }
  }

  async function handleDeleteVoice() {
    if (!token) return;
    setVoiceLoading(true);
    setVoiceError(null);
    setVoiceNotice(null);

    try {
      await deleteClonedVoice(token);
      setUser((prev) => (prev ? { ...prev, voiceId: null } : prev));
      setReferenceText(null);
      setVoiceNotice("Cloned voice deleted.");
    } catch (err) {
      setVoiceError(getErrorMessage(err));
    } finally {
      setVoiceLoading(false);
    }
  }

  async function handleSpeak() {
    if (!token) return;
    setSpeakLoading(true);
    setSpeakError(null);

    try {
      const result = await speakInVoice(token, {
        text: speakText,
        languageCode: speakLang,
      });
      const blob = base64ToBlob(result.audioBase64, result.mimeType);
      const nextUrl = URL.createObjectURL(blob);
      setOutputAudioUrl(nextUrl);

      window.setTimeout(() => {
        void outputAudioRef.current?.play().catch(() => {
          // Browser autoplay may require clicking play manually.
        });
      }, 0);
    } catch (err) {
      setSpeakError(getErrorMessage(err));
    } finally {
      setSpeakLoading(false);
    }
  }

  return (
    <main className="mx-auto max-w-3xl px-4 py-10 space-y-6">
      <header className="space-y-1">
        <p className="text-xs font-semibold uppercase tracking-widest text-indigo-400">
          Future Me / Piece 2 Test Harness
        </p>
        <h1 className="text-3xl font-bold tracking-tight text-white">
          Voice Cloning Workbench
        </h1>
        <p className="text-sm text-slate-400">
          Zero-multer WAV upload with AudioWorklet PCM16 recording and Sarvam Instant Voice Cloning.
        </p>
      </header>

      {/* Card 1: Auth */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-white">1. Auth</h2>
          {user && (
            <button
              type="button"
              onClick={handleLogout}
              className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
            >
              Logout
            </button>
          )}
        </div>

        {authError && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-300">
            {authError}
          </div>
        )}

        {user ? (
          <div className="grid gap-3 rounded-xl bg-slate-950/70 p-4 text-sm sm:grid-cols-2">
            <div>
              <p className="text-xs uppercase tracking-wide text-slate-500">User</p>
              <p className="font-medium text-white">{user.name}</p>
              <p className="text-slate-400">{user.email}</p>
            </div>
            <div>
              <p className="text-xs uppercase tracking-wide text-slate-500">
                Cloned Voice ID
              </p>
              <p className="font-mono text-xs break-all text-indigo-300 mt-1">
                {user.voiceId ?? "None saved yet"}
              </p>
            </div>
          </div>
        ) : (
          <form onSubmit={handleAuthSubmit} className="space-y-4">
            <div className="inline-flex rounded-lg bg-slate-950 p-1 text-xs font-medium">
              <button
                type="button"
                onClick={() => {
                  setAuthMode("login");
                  setAuthError(null);
                }}
                className={`rounded-md px-3 py-1.5 ${
                  authMode === "login"
                    ? "bg-indigo-600 text-white"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                Login
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthMode("register");
                  setAuthError(null);
                }}
                className={`rounded-md px-3 py-1.5 ${
                  authMode === "register"
                    ? "bg-indigo-600 text-white"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                Register
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              {authMode === "register" && (
                <label className="block space-y-1 text-sm sm:col-span-2">
                  <span className="text-slate-300">Name</span>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Kushal"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white outline-none focus:border-indigo-500"
                  />
                </label>
              )}

              <label className="block space-y-1 text-sm">
                <span className="text-slate-300">Email</span>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white outline-none focus:border-indigo-500"
                />
              </label>

              <label className="block space-y-1 text-sm">
                <span className="text-slate-300">Password</span>
                <input
                  type="password"
                  required
                  minLength={authMode === "register" ? 6 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 6 characters"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white outline-none focus:border-indigo-500"
                />
              </label>
            </div>

            <button
              type="submit"
              disabled={authLoading}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              {authLoading
                ? "Please wait..."
                : authMode === "register"
                  ? "Create Account"
                  : "Sign In"}
            </button>
          </form>
        )}
      </section>

      {/* Card 2: Record & Clone Voice */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-white">
            2. Record & Clone Voice
          </h2>
          <span className="font-mono text-sm text-slate-300">
            {formatTimer(recordingSeconds)}
          </span>
        </div>

        <p className="text-sm text-slate-400">
          Record <strong className="text-slate-200">10 to 15 seconds</strong> of clear speech in a quiet room (single speaker).
        </p>

        <label className="flex items-start gap-2.5 text-sm text-slate-200">
          <input
            type="checkbox"
            checked={consentChecked}
            onChange={(e) => setConsentChecked(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-slate-600 bg-slate-950 text-indigo-500"
          />
          <span>
            I confirm this is my own voice and I consent to cloning it.
          </span>
        </label>

        {voiceError && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-300">
            {voiceError}
          </div>
        )}

        {voiceNotice && (
          <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-300">
            {voiceNotice}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          {!isRecording ? (
            <button
              type="button"
              disabled={!user || voiceLoading}
              onClick={handleStartRecording}
              className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              Start Recording
            </button>
          ) : (
            <button
              type="button"
              onClick={handleStopRecording}
              className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-medium text-white hover:bg-rose-500"
            >
              Stop Recording
            </button>
          )}

          <button
            type="button"
            disabled={!user || !recordedBlob || !consentChecked || isRecording || voiceLoading}
            onClick={handleCloneVoice}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            {voiceLoading ? "Working..." : "Clone My Voice"}
          </button>

          <button
            type="button"
            disabled={!user || !user.voiceId || voiceLoading || isRecording}
            onClick={handleDeleteVoice}
            className="rounded-lg border border-rose-500/40 px-4 py-2 text-sm font-medium text-rose-300 hover:bg-rose-500/10 disabled:opacity-50"
          >
            Delete Cloned Voice
          </button>
        </div>

        {actualSampleRate !== null && (
          <p className="text-xs text-slate-500">
            Captured sample rate: <span className="font-mono text-slate-300">{actualSampleRate} Hz</span>
            {recordedBlob && (
              <>
                {" "}
                / WAV size:{" "}
                <span className="font-mono text-slate-300">
                  {(recordedBlob.size / 1024).toFixed(1)} KB
                </span>
              </>
            )}
            {audioQuality && (
              <>
                {" "}
                / Duration:{" "}
                <span className="font-mono text-slate-300">
                  {audioQuality.durationSeconds.toFixed(1)}s
                </span>
              </>
            )}
          </p>
        )}

        {audioQuality && audioQuality.warnings.length > 0 && (
          <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200 space-y-1">
            {audioQuality.warnings.map((warning) => (
              <p key={warning}>{warning}</p>
            ))}
          </div>
        )}

        {recordedUrl && (
          <div className="space-y-1">
            <p className="text-xs uppercase tracking-wide text-slate-500">
              Local Preview
            </p>
            <audio controls src={recordedUrl} className="w-full" />
          </div>
        )}

        {referenceText && (
          <div className="rounded-xl bg-slate-950/70 p-3 text-sm">
            <p className="text-xs uppercase tracking-wide text-slate-500">
              Auto-Detected Reference Transcript
            </p>
            <p className="mt-1 text-slate-200">{referenceText}</p>
          </div>
        )}

        {!user && (
          <p className="text-xs text-amber-300/90">
            Sign in on Card 1 to record and clone your voice.
          </p>
        )}
      </section>

      {/* Card 3: Test Your Cloned Voice */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 space-y-4">
        <h2 className="text-lg font-semibold text-white">
          3. Test Your Cloned Voice
        </h2>

        {speakError && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-300">
            {speakError}
          </div>
        )}

        <label className="block space-y-1 text-sm">
          <div className="flex items-center justify-between">
            <span className="text-slate-300">Text to speak</span>
            <span className="text-xs text-slate-500">
              {speakText.length}/1000
            </span>
          </div>
          <textarea
            rows={4}
            maxLength={1000}
            value={speakText}
            onChange={(e) => setSpeakText(e.target.value)}
            placeholder="Write something for your cloned voice to say..."
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white outline-none focus:border-indigo-500"
          />
        </label>

        <div className="flex flex-wrap items-end gap-3">
          <label className="block space-y-1 text-sm">
            <span className="text-slate-300">Language</span>
            <select
              value={speakLang}
              onChange={(e) => setSpeakLang(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white outline-none focus:border-indigo-500"
            >
              {LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.label} ({opt.code})
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            disabled={!user || !user.voiceId || speakText.trim().length === 0 || speakLoading}
            onClick={handleSpeak}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            {speakLoading ? "Synthesizing..." : "Speak in My Voice"}
          </button>
        </div>

        {outputAudioUrl && (
          <div className="space-y-1">
            <p className="text-xs uppercase tracking-wide text-slate-500">
              Synthesized Output
            </p>
            <audio ref={outputAudioRef} controls src={outputAudioUrl} className="w-full" />
          </div>
        )}

        {user && !user.voiceId && (
          <p className="text-xs text-amber-300/90">
            Clone your voice in Card 2 first to unlock synthesis.
          </p>
        )}
      </section>

      {/* Card 4: Live Streaming STT */}
      <LiveSttCard token={token} />

      {/* Card 5: Live Voice Debate */}
      <DebateCard
        token={token}
        hasClonedVoice={Boolean(user?.voiceId)}
        defaultLang={user?.defaultLang}
      />
    </main>
  );
}

