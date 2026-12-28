import { useEffect, useRef, useState } from "react";
import {
  ApiError,
  cloneVoice,
  deleteClonedVoice,
  speakInVoice,
  updatePreferences,
  type UserProfile,
} from "../lib/api";
import {
  analyzePcm16Quality,
  encodeWavFromPcm16,
  trimAndNormalizePcm16,
  type AudioQualityReport,
} from "../lib/wavEncoder";
import {
  MINDFUL_UNLOCK_THRESHOLD,
  VOICE_LANGUAGE_OPTIONS,
} from "../lib/languages";
import { useI18n } from "../i18n/I18nContext";
import { Reveal } from "./MotionPrimitives";
import { MicIcon, PlayIcon, TrashIcon } from "./Icons";

const TOP_LANG_PILLS = [
  { code: "en-IN", short: "English" },
  { code: "hi-IN", short: "Hindi" },
  { code: "kn-IN", short: "Kannada" },
  { code: "ta-IN", short: "Tamil" },
  { code: "te-IN", short: "Telugu" },
] as const;

const TELEPROMPTER_SCRIPTS: Partial<Record<string, string>> = {
  "en-IN":
    "Wait, seriously? Pause for ten seconds and think. Do you actually need to spend that money today, or are you just bored and scrolling again? Your inner voice is going to thank you for closing this app right now!",
  "hi-IN":
    "रुक जाओ, सच में? दस सेकंड रुको और सोचो! क्या तुम्हें आज वाकई इस चीज़ की ज़रूरत है, या बस बोर होकर स्क्रॉल कर रहे हो? अभी ये ऐप बंद कर दो, बाद वाला तुम खुद को शुक्रिया कहेगा!",
  "kn-IN":
    "ನಿಲ್ಸು, ನಿಜವಾಗ್ಲೂನಾ? ಹತ್ತು ಸೆಕೆಂಡ್ ಯೋಚಿಸು! ನಿನಗೆ ಇವತ್ತು ಇದು ನಿಜಕ್ಕೂ ಬೇಕಾ, ಅಥವಾ ಬೋರ್ ಆಗಿ ಸ್ಕ್ರಾಲ್ ಮಾಡ್ತಿದ್ದೀಯಾ? ಈಗಲೇ ಈ ಆಪ್ ಕ್ಲೋಸ್ ಮಾಡು, ಮುಂದಿನ ನೀನು ನಿನಗೆ ಥ್ಯಾಂಕ್ಸ್ ಹೇಳ್ತೀಯಾ!",
};

const TONE_STOPS = [
  {
    level: 1,
    label: "Soft",
    desc: "Warm, gentle check-in from a calm, encouraging inner voice.",
  },
  {
    level: 2,
    label: "Gentle",
    desc: "Patient, caring reminder that protects your calm.",
  },
  {
    level: 3,
    label: "Real",
    desc: "Honest, grounded inner voice. A balanced mirror.",
  },
  {
    level: 4,
    label: "Firm",
    desc: "Direct and clear when you rush past your goal.",
  },
  {
    level: 5,
    label: "Tough",
    desc: "Urgent, no-sugarcoating honesty so you truly pause.",
  },
] as const;

interface VoiceStudioSectionProps {
  token: string | null;
  user: UserProfile | null;
  onUserUpdate: (user: UserProfile) => void;
  onRequireAuth: () => void;
}

function getErrorMessage(err: unknown): string {
  if (err instanceof ApiError || err instanceof Error) {
    return err.message;
  }
  return "Something went wrong";
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

export function VoiceStudioSection({
  token,
  user,
  onUserUpdate,
  onRequireAuth,
}: VoiceStudioSectionProps) {
  const { t } = useI18n();
  const [cloneLang, setCloneLang] = useState("en-IN");
  const [showAllLangs, setShowAllLangs] = useState(false);
  const [consentChecked, setConsentChecked] = useState(false);
  const [isInitializingMic, setIsInitializingMic] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);
  const [qualityReport, setQualityReport] = useState<AudioQualityReport | null>(
    null
  );
  const [voiceLoading, setVoiceLoading] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);

  const [toneSaving, setToneSaving] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [toneError, setToneError] = useState<string | null>(null);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const workletNodeRef = useRef<AudioWorkletNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const silentGainRef = useRef<GainNode | null>(null);
  const chunksRef = useRef<Int16Array[]>([]);
  const timerRef = useRef<number | null>(null);
  const autoStopRef = useRef<number | null>(null);
  const waveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  const strictness = user?.strictnessLevel ?? 3;
  const activeTone =
    TONE_STOPS.find((stop) => stop.level === strictness) ?? TONE_STOPS[2];

  useEffect(() => {
    return () => {
      if (recordedUrl) URL.revokeObjectURL(recordedUrl);
    };
  }, [recordedUrl]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  // Draw live mic waveform strip (idle bars when not recording)
  useEffect(() => {
    const canvas = waveCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = canvas.clientWidth || 360;
    const height = 56;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.scale(dpr, dpr);

    const barCount = 46;
    const gap = 4;
    const barW = Math.max(2, (width - gap * (barCount - 1)) / barCount);
    const dataArray = new Uint8Array(128);
    let rafId = 0;

    const draw = () => {
      ctx.clearRect(0, 0, width, height);
      const analyser = analyserRef.current;
      if (isRecording && analyser) {
        analyser.getByteTimeDomainData(dataArray);
      }

      for (let i = 0; i < barCount; i += 1) {
        let amp = 0.08 + 0.06 * Math.sin(i * 0.55) * Math.sin(i * 0.55);
        if (isRecording && analyser) {
          const idx = Math.floor((i / barCount) * dataArray.length);
          const v = Math.abs((dataArray[idx] - 128) / 128);
          amp = Math.min(1, Math.max(0.1, v * 2.8));
        }
        const barH = Math.max(4, amp * (height - 10));
        const x = i * (barW + gap);
        const y = (height - barH) / 2;
        ctx.fillStyle = isRecording ? "#1B4D3E" : "#C9C4B8";
        ctx.beginPath();
        ctx.roundRect(x, y, barW, barH, 999);
        ctx.fill();
      }

      if (isRecording) {
        rafId = window.requestAnimationFrame(draw);
      }
    };

    draw();
    return () => window.cancelAnimationFrame(rafId);
  }, [isRecording]);

  async function cleanupRecordingGraph() {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (autoStopRef.current !== null) {
      window.clearTimeout(autoStopRef.current);
      autoStopRef.current = null;
    }
    const workletNode = workletNodeRef.current;
    if (workletNode) {
      workletNode.port.onmessage = null;
    }
    sourceNodeRef.current?.disconnect();
    workletNode?.disconnect();
    analyserRef.current?.disconnect();
    silentGainRef.current?.disconnect();
    streamRef.current?.getTracks().forEach((track) => track.stop());
    if (audioCtxRef.current && audioCtxRef.current.state !== "closed") {
      await audioCtxRef.current.close();
    }
    audioCtxRef.current = null;
    streamRef.current = null;
    sourceNodeRef.current = null;
    workletNodeRef.current = null;
    analyserRef.current = null;
    silentGainRef.current = null;
  }

  useEffect(() => {
    return () => {
      void cleanupRecordingGraph();
    };
  }, []);

  async function handleStopRecording() {
    if (!isRecording) return;
    setIsRecording(false);
    const workletNode = workletNodeRef.current;
    const sampleRate = audioCtxRef.current?.sampleRate ?? 16000;

    if (workletNode) {
      workletNode.port.postMessage("flush");
      await new Promise((resolve) => window.setTimeout(resolve, 60));
    }

    const rawChunks = chunksRef.current;
    await cleanupRecordingGraph();

    if (rawChunks.length === 0) {
      setVoiceError("No audio captured. Please try recording again.");
      return;
    }

    const normalized = trimAndNormalizePcm16(rawChunks, sampleRate);
    const report = analyzePcm16Quality(normalized.chunks, sampleRate);
    const wavBlob = encodeWavFromPcm16(normalized.chunks, sampleRate);
    setQualityReport(report);
    setRecordedBlob(wavBlob);
    setRecordedUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return URL.createObjectURL(wavBlob);
    });
  }

  async function handleStartRecording() {
    if (!token) {
      onRequireAuth();
      return;
    }
    if (isRecording || isInitializingMic) {
      return;
    }

    // User gesture rule: create/resume AudioContext & request mic immediately.
    const audioCtx = new AudioContext();
    const resumePromise = audioCtx.resume();
    const streamPromise = navigator.mediaDevices.getUserMedia({ audio: true });

    setIsInitializingMic(true);
    setVoiceError(null);
    setVoiceNotice(null);
    setQualityReport(null);
    setRecordedBlob(null);
    setRecordingSeconds(0);
    chunksRef.current = [];
    audioCtxRef.current = audioCtx;

    try {
      const [, stream] = await Promise.all([
        resumePromise,
        streamPromise,
        audioCtx.audioWorklet.addModule("/pcm-processor.js"),
      ]);
      streamRef.current = stream;

      const sourceNode = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      const workletNode = new AudioWorkletNode(audioCtx, "pcm-processor");
      const silentGain = audioCtx.createGain();
      silentGain.gain.value = 0;

      workletNode.port.onmessage = (event: MessageEvent<ArrayBuffer>) => {
        if (event.data instanceof ArrayBuffer) {
          chunksRef.current.push(new Int16Array(event.data));
        }
      };

      sourceNode.connect(analyser);
      analyser.connect(workletNode);
      workletNode.connect(silentGain);
      silentGain.connect(audioCtx.destination);

      sourceNodeRef.current = sourceNode;
      analyserRef.current = analyser;
      workletNodeRef.current = workletNode;
      silentGainRef.current = silentGain;

      setIsInitializingMic(false);
      setIsRecording(true);
      timerRef.current = window.setInterval(() => {
        setRecordingSeconds((s) => s + 1);
      }, 1000);
      autoStopRef.current = window.setTimeout(() => {
        void handleStopRecording();
      }, 12_500);
    } catch (err) {
      setIsInitializingMic(false);
      await cleanupRecordingGraph();
      setVoiceError(`Could not access microphone: ${getErrorMessage(err)}`);
    }
  }

  async function handleCloneVoice() {
    if (!token || !user) {
      onRequireAuth();
      return;
    }
    if (!recordedBlob || !consentChecked) return;

    setVoiceLoading(true);
    setVoiceError(null);
    setVoiceNotice(null);
    try {
      const result = await cloneVoice(token, recordedBlob, cloneLang);
      onUserUpdate({ ...user, voiceId: result.voiceId });
      setVoiceNotice("Your cloned voice is ready for live calls.");
    } catch (err) {
      setVoiceError(getErrorMessage(err));
    } finally {
      setVoiceLoading(false);
    }
  }

  async function handleDeleteVoice() {
    if (!token || !user || !user.voiceId) return;
    setVoiceLoading(true);
    setVoiceError(null);
    setVoiceNotice(null);
    try {
      await deleteClonedVoice(token);
      onUserUpdate({ ...user, voiceId: null });
      setVoiceNotice("Cloned voice removed. Calls will use Bulbul v4 Flash.");
    } catch (err) {
      setVoiceError(getErrorMessage(err));
    } finally {
      setVoiceLoading(false);
    }
  }

  async function handleToneChange(level: number) {
    if (!token || !user) {
      onRequireAuth();
      return;
    }
    if (level === strictness) return;
    setToneSaving(true);
    setToneError(null);
    try {
      const res = await updatePreferences(token, { strictnessLevel: level });
      onUserUpdate(res.user);
    } catch (err) {
      setToneError(getErrorMessage(err));
    } finally {
      setToneSaving(false);
    }
  }

  async function handlePreviewVoice() {
    if (!token || !user) {
      onRequireAuth();
      return;
    }
    if (!user.voiceId) {
      setToneError("Record and clone your voice on the left to preview it.");
      return;
    }

    setPreviewLoading(true);
    setToneError(null);
    try {
      const res = await speakInVoice(token, {
        text: "Hey, pause for ten seconds and think. Do you really need this right now?",
        languageCode: user.defaultLang || "en-IN",
      });
      const blob = base64ToBlob(res.audioBase64, res.mimeType || "audio/wav");
      const url = URL.createObjectURL(blob);
      setPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return url;
      });
      window.setTimeout(() => {
        void previewAudioRef.current?.play().catch(() => {});
      }, 60);
    } catch (err) {
      setToneError(getErrorMessage(err));
    } finally {
      setPreviewLoading(false);
    }
  }

  const scriptText =
    TELEPROMPTER_SCRIPTS[cloneLang] ?? TELEPROMPTER_SCRIPTS["en-IN"] ?? "";

  return (
    <section id="voice-studio" className="py-20 sm:py-28">
      <div className="mx-auto max-w-6xl px-5 sm:px-8">
        <Reveal className="mx-auto max-w-2xl text-center">
          <h2 className="font-serif text-[2.45rem] font-normal leading-[1.08] tracking-[-0.025em] text-[#141517] sm:text-5xl">
            {t.studio.title}
          </h2>
          <p className="mt-3 text-sm text-[#57534E] sm:text-base">
            {t.studio.subtitle}
          </p>
        </Reveal>

        <Reveal delay={0.1} className="khudse-stage-linen mt-10 rounded-[32px] p-3 sm:p-4">
        <div className="khudse-browser grid overflow-hidden rounded-[24px] lg:grid-cols-2">
          {/* Left: Voice Studio */}
          <div className="space-y-5 p-6 sm:p-8 lg:border-r lg:border-[#E6E3DC]">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-lg font-semibold tracking-tight text-[#141517]">
                {t.studio.voiceStudioTitle}
              </h3>
              {user?.voiceId && (
                <span className="rounded-full bg-[#E8F3EE] px-2.5 py-1 text-[11px] font-medium text-[#1B4D3E]">
                  {t.studio.voiceReady}
                </span>
              )}
            </div>

            {/* Language pills + dropdown */}
            <div className="flex flex-wrap items-center gap-1.5">
              {TOP_LANG_PILLS.map((pill) => {
                const selected = cloneLang === pill.code;
                return (
                  <button
                    key={pill.code}
                    type="button"
                    disabled={isRecording || isInitializingMic}
                    onClick={() => setCloneLang(pill.code)}
                    className={`rounded-full px-3 py-1 text-xs font-medium transition-all ${
                      selected
                        ? "bg-[#141517] text-[#FCFBF9]"
                        : "border border-[#E6E3DC] bg-[#F6F5F1] text-[#57534E] hover:text-[#141517]"
                    }`}
                  >
                    {pill.short}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setShowAllLangs((v) => !v)}
                className="rounded-full border border-[#E6E3DC] bg-[#FCFBF9] px-2.5 py-1 text-xs font-medium text-[#57534E] hover:text-[#141517]"
              >
                +7
              </button>
            </div>

            {showAllLangs && (
              <select
                value={cloneLang}
                disabled={isRecording || isInitializingMic}
                onChange={(e) => setCloneLang(e.target.value)}
                className="w-full rounded-xl border border-[#E6E3DC] bg-[#F6F5F1] px-3 py-2 text-xs font-medium text-[#141517] focus:border-[#1B4D3E] focus:outline-none"
              >
                {VOICE_LANGUAGE_OPTIONS.map((opt) => (
                  <option key={opt.code} value={opt.code}>
                    {opt.label} ({opt.code})
                  </option>
                ))}
              </select>
            )}

            {/* Serif teleprompter */}
            <div className="rounded-2xl border border-[#E6E3DC] bg-[#F6F5F1]/90 p-5">
              <p className="font-serif text-[21px] leading-[1.35] text-[#141517]">
                “{scriptText}”
              </p>
            </div>

            {/* Live waveform strip */}
            <div className="rounded-xl border border-[#E6E3DC] bg-[#F2F0EA]/70 px-3 py-2">
              <canvas
                ref={waveCanvasRef}
                className="block h-14 w-full"
                aria-label="Microphone waveform"
              />
            </div>

            {qualityReport && qualityReport.warnings.length > 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                {qualityReport.warnings.join(" ")}
              </div>
            )}

            {voiceError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
                {voiceError}
              </div>
            )}

            {voiceNotice && (
              <div className="rounded-xl border border-[#1B4D3E]/20 bg-[#E8F3EE] px-3.5 py-2.5 text-xs text-[#143B2F]">
                {voiceNotice}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              {!isRecording ? (
                <button
                  type="button"
                  disabled={isInitializingMic || voiceLoading}
                  onClick={handleStartRecording}
                  className="inline-flex items-center gap-2 rounded-full bg-[#141517] px-5 py-2.5 text-sm font-medium text-[#FCFBF9] transition-colors hover:bg-[#1B4D3E] disabled:opacity-60"
                >
                  <MicIcon className="h-4 w-4" />
                  <span>
                    {isInitializingMic
                      ? "Opening mic…"
                      : t.studio.startRecording}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleStopRecording}
                  className="inline-flex items-center gap-2 rounded-full bg-[#E11D48] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#BE123C]"
                >
                  <span className="h-2 w-2 rounded-full bg-white animate-pulse" />
                  <span className="font-mono tabular-nums">
                    Stop · {recordingSeconds}s
                  </span>
                </button>
              )}

              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#78716C]">
                {isRecording ? (
                  <>
                    <span
                      className="h-2 w-2 rounded-full bg-[#10B981] animate-pulse"
                      aria-hidden="true"
                    />
                    <span className="text-[#1B4D3E]">
                      Recording live · Speak now
                    </span>
                  </>
                ) : isInitializingMic ? (
                  <span>Opening mic…</span>
                ) : (
                  <span>Starts instantly · 12s max</span>
                )}
              </span>
            </div>

            {recordedUrl && (
              <div className="space-y-3 border-t border-[#E6E3DC] pt-4">
                <audio controls src={recordedUrl} className="w-full" />
                <label className="flex items-start gap-2 text-xs text-[#57534E]">
                  <input
                    type="checkbox"
                    checked={consentChecked}
                    onChange={(e) => setConsentChecked(e.target.checked)}
                    className="mt-0.5 accent-[#1B4D3E]"
                  />
                  <span>
                    I confirm this is my own voice and consent to cloning it in
                    memory with Sarvam.
                  </span>
                </label>
                <button
                  type="button"
                  disabled={!consentChecked || voiceLoading}
                  onClick={handleCloneVoice}
                  className="w-full rounded-full bg-[#1B4D3E] py-2.5 text-sm font-semibold text-[#FCFBF9] transition-colors hover:bg-[#143B2F] disabled:opacity-50"
                >
                  {voiceLoading ? "Cloning voice..." : "Clone My Voice"}
                </button>
              </div>
            )}

            {user?.voiceId && (
              <div className="flex justify-end border-t border-[#E6E3DC] pt-3">
                <button
                  type="button"
                  disabled={voiceLoading}
                  onClick={handleDeleteVoice}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#78716C] transition-colors hover:text-[#E11D48] disabled:opacity-50"
                >
                  <TrashIcon className="h-3.5 w-3.5" />
                  <span>Delete cloned voice</span>
                </button>
              </div>
            )}
          </div>

          {/* Right: Inner Voice Tone */}
          <div className="flex flex-col justify-between space-y-6 border-t border-[#E6E3DC] p-6 sm:p-8 lg:border-t-0">
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-semibold tracking-tight text-[#141517]">
                  {t.studio.toneTitle}
                </h3>
                {toneSaving && (
                  <span className="text-[11px] text-[#78716C]">Saving…</span>
                )}
              </div>

              <div className="flex flex-col items-center py-6 text-center">
                <span className="rounded-full border border-[#1B4D3E]/20 bg-[#E8F3EE] px-3.5 py-1 font-mono text-xs font-medium text-[#1B4D3E]">
                  Tone {activeTone.level} · {activeTone.label}
                </span>

                <div className="mt-8 w-full max-w-sm">
                  <input
                    type="range"
                    min={1}
                    max={5}
                    step={1}
                    value={strictness}
                    disabled={toneSaving}
                    onChange={(e) => void handleToneChange(Number(e.target.value))}
                    aria-label="Inner Voice tone level"
                    className="tone-slider w-full"
                  />
                  <div className="mt-3 flex items-center justify-between text-xs font-medium">
                    {TONE_STOPS.map((stop) => (
                      <button
                        key={stop.level}
                        type="button"
                        disabled={toneSaving}
                        onClick={() => void handleToneChange(stop.level)}
                        className={`transition-colors ${
                          strictness === stop.level
                            ? "font-semibold text-[#141517]"
                            : "text-[#8A847A] hover:text-[#141517]"
                        }`}
                      >
                        {stop.label}
                      </button>
                    ))}
                  </div>
                </div>

                <p className="mt-6 max-w-xs text-sm text-[#57534E]">
                  {activeTone.desc}
                </p>
              </div>
            </div>

            <div className="space-y-4 border-t border-[#E6E3DC] pt-5">
              <div className="flex items-center justify-center gap-2 text-xs text-[#57534E]">
                <span className="h-2 w-2 rounded-full bg-[#1B4D3E]" />
                <span>
                  {t.studio.toneNote}{" "}
                  <span className="font-mono font-medium tabular-nums text-[#141517]">
                    {MINDFUL_UNLOCK_THRESHOLD}%
                  </span>
                </span>
              </div>

              {toneError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs text-rose-800">
                  {toneError}
                </div>
              )}

              <button
                type="button"
                disabled={previewLoading}
                onClick={handlePreviewVoice}
                className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#141517] py-3 text-sm font-medium text-[#FCFBF9] transition-colors hover:bg-[#1B4D3E] disabled:opacity-60"
              >
                <PlayIcon className="h-3.5 w-3.5" />
                <span>
                  {previewLoading
                    ? t.studio.synthesizing
                    : t.studio.previewVoice}
                </span>
              </button>

              <p className="text-center text-[11px] leading-relaxed text-[#78716C]">
                {user?.voiceId
                  ? "Plays a short one-shot sample of your cloned voice so you can hear how it sounds before starting a call."
                  : "Record and clone your voice on the left to unlock this sample preview."}
              </p>

              {previewUrl && (
                <audio
                  ref={previewAudioRef}
                  controls
                  src={previewUrl}
                  className="w-full"
                />
              )}
            </div>
          </div>
        </div>
        </Reveal>
      </div>
    </section>
  );
}

