import { useEffect, useRef, useState } from "react";
import {
  ApiError,
  cloneVoice,
  deleteClonedVoice,
  fetchMe,
  fetchVoiceCatalog,
  fetchVoiceScript,
  previewBulbulVoice,
  speakInVoice,
  updatePreferences,
  type BulbulVoiceItem,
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
import { MicIcon, PlayIcon, RefreshIcon, TrashIcon } from "./Icons";

const TOP_LANG_PILLS = [
  { code: "en-IN", short: "English" },
  { code: "hi-IN", short: "Hindi" },
  { code: "kn-IN", short: "Kannada" },
  { code: "ta-IN", short: "Tamil" },
  { code: "te-IN", short: "Telugu" },
] as const;

const DEFAULT_SCRIPTS: Partial<Record<string, string>> = {
  "en-IN":
    "Wait, seriously? Pause for ten seconds and think. Do you actually need to spend that money today, or are you just bored and scrolling again? Your inner voice is going to thank you for closing this app right now!",
  "hi-IN":
    "रुक जाओ, सच में? दस सेकंड रुको और सोचो! क्या तुम्हें आज वाकई इस चीज़ की ज़रूरत है, या बस बोर होकर स्क्रॉल कर रहे हो? अभी ये ऐप बंद कर दो, बाद वाला तुम खुद को शुक्रिया कहेगा!",
  "kn-IN":
    "ನಿಲ್ಸು, ನಿಜವಾಗ್ಲೂನಾ? ಹತ್ತು ಸೆಕೆಂಡ್ ಯೋಚಿಸು! ನಿನಗೆ ಇವತ್ತು ಇದು ನಿಜಕ್ಕೂ ಬೇಕಾ, ಅಥವಾ ಬೋರ್ ಆಗಿ ಸ್ಕ್ರಾಲ್ ಮಾಡ್ತಿದ್ದೀಯಾ? ಈಗಲೇ ಈ ಆಪ್ ಕ್ಲೋಸ್ ಮಾಡು, ಮುಂದಿನ ನೀನು ನಿನಗೆ ಥ್ಯಾಂಕ್ಸ್ ಹೇಳ್ತೀಯಾ!",
  "ta-IN":
    "நில்லு, நிஜமாவா? பத்து வினாடி யோசி! இது இன்னைக்கு உண்மையிலேயே தேவையா, இல்ல சும்மா போர் அடிக்குதுன்னு ஆர்டர் பண்றியா? இப்பவே இந்த ஆப்பை மூடு, நாளைக்கு நீயே சந்தோஷப்படுவ!",
  "te-IN":
    "ఆగు, నిజంగానా? పది సెకన్లు ఆలోచించు! ఇది ఈరోజు నిజంగా అవసరమా, లేక బోర్ కొట్టి స్క్రోల్ చేస్తున్నావా? ఇప్పుడే ఈ యాప్ మూసేయ్, రేపు నువ్వే హ్యాపీగా ఫీల్ అవుతావ్!",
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

const WAVE_BAR_HEIGHTS = [
  32, 58, 42, 76, 90, 54, 40, 82, 68, 46, 94, 62, 48, 86, 72, 38, 66, 92, 56,
  44, 78, 52, 36, 48,
] as const;

interface VoiceStudioSectionProps {
  token: string | null;
  user: UserProfile | null;
  onUserUpdate: (user: UserProfile) => void;
  onEnsureSession: () => Promise<string>;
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

function formatSeconds(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const whole = Math.floor(sec);
  const mins = Math.floor(whole / 60);
  const rem = whole % 60;
  return `${mins}:${rem.toString().padStart(2, "0")}`;
}

function InlineWaveformPlayer({
  src,
  label,
  autoPlay = false,
}: {
  src: string;
  label: string;
  autoPlay?: boolean;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    setCurrentTime(0);
    setDuration(0);
    setIsPlaying(false);

    if (autoPlay) {
      audio
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => setIsPlaying(false));
    }
  }, [src, autoPlay]);

  function togglePlay() {
    const audio = audioRef.current;
    if (!audio) return;
    if (isPlaying) {
      audio.pause();
      setIsPlaying(false);
    } else {
      audio
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => setIsPlaying(false));
    }
  }

  function handleSeek(ratio: number) {
    const audio = audioRef.current;
    if (!audio || !Number.isFinite(audio.duration) || audio.duration <= 0) {
      return;
    }
    audio.currentTime = Math.max(0, Math.min(audio.duration, ratio * audio.duration));
    setCurrentTime(audio.currentTime);
  }

  const progress = duration > 0 ? Math.min(1, currentTime / duration) : 0;

  return (
    <div className="flex items-center gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3.5 py-2.5">
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
        onTimeUpdate={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0 && duration === 0) setDuration(d);
          setCurrentTime(e.currentTarget.currentTime || 0);
        }}
        onEnded={() => {
          setIsPlaying(false);
          setCurrentTime(0);
        }}
        onPause={() => setIsPlaying(false)}
        onPlay={() => setIsPlaying(true)}
        className="hidden"
      />

      <button
        type="button"
        onClick={togglePlay}
        aria-label={isPlaying ? `Pause ${label}` : `Play ${label}`}
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#10B981] text-[#04241B] transition-transform hover:scale-105 hover:bg-[#34D399]"
      >
        {isPlaying ? (
          <svg
            viewBox="0 0 16 16"
            className="h-3.5 w-3.5"
            fill="currentColor"
            aria-hidden="true"
          >
            <rect x="4" y="3" width="2.8" height="10" rx="1" />
            <rect x="9.2" y="3" width="2.8" height="10" rx="1" />
          </svg>
        ) : (
          <PlayIcon className="ml-0.5 h-3.5 w-3.5" />
        )}
      </button>

      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="truncate font-semibold text-[var(--text-primary)]">
            {label}
          </span>
          <span className="shrink-0 font-mono text-[10.5px] tabular-nums text-[var(--text-muted)]">
            {formatSeconds(currentTime)} / {formatSeconds(duration)}
          </span>
        </div>

        <div
          className="flex h-5 cursor-pointer items-center gap-[3px]"
          role="slider"
          aria-label="Audio playback progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress * 100)}
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "ArrowRight") {
              e.preventDefault();
              handleSeek(Math.min(1, progress + 0.08));
            } else if (e.key === "ArrowLeft") {
              e.preventDefault();
              handleSeek(Math.max(0, progress - 0.08));
            } else if (e.key === " " || e.key === "Enter") {
              e.preventDefault();
              togglePlay();
            }
          }}
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = (e.clientX - rect.left) / Math.max(1, rect.width);
            handleSeek(ratio);
          }}
        >
          {WAVE_BAR_HEIGHTS.map((pct, idx) => {
            const barPos = (idx + 0.5) / WAVE_BAR_HEIGHTS.length;
            const filled = barPos <= progress;
            return (
              <span
                key={idx}
                style={{ height: `${pct}%` }}
                className={`flex-1 rounded-full transition-colors duration-150 ${
                  filled
                    ? "bg-[#10B981]"
                    : isPlaying
                      ? "bg-[var(--border-strong)]"
                      : "bg-[var(--border-subtle)]"
                }`}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function VoiceStudioSection({
  token,
  user,
  onUserUpdate,
  onEnsureSession,
}: VoiceStudioSectionProps) {
  const { t } = useI18n();
  const [cloneLang, setCloneLang] = useState("en-IN");
  const [showAllLangs, setShowAllLangs] = useState(false);
  const [scriptText, setScriptText] = useState<string>(
    DEFAULT_SCRIPTS["en-IN"] ?? ""
  );
  const [scriptLoading, setScriptLoading] = useState(false);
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

  // Tone + Bulbul v4 Flash 16-voice catalog state
  const [toneSaving, setToneSaving] = useState(false);
  const [speakerSaving, setSpeakerSaving] = useState(false);
  const [voiceCatalog, setVoiceCatalog] = useState<BulbulVoiceItem[]>([]);
  const [genderFilter, setGenderFilter] = useState<"all" | "female" | "male">(
    "all"
  );
  const [showAllVoices, setShowAllVoices] = useState(false);
  const [previewSpeakerId, setPreviewSpeakerId] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewLabel, setPreviewLabel] = useState<string>("Voice Preview");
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
  const isRecordingRef = useRef(false);
  const handleStopRecordingRef = useRef<() => Promise<void>>(async () => {});
  const userRef = useRef<UserProfile | null>(user);
  isRecordingRef.current = isRecording;
  userRef.current = user;

  const strictness = user?.strictnessLevel ?? 3;
  const activeSpeaker = user?.defaultSpeaker ?? null;
  const activeSpeakerEntry = activeSpeaker
    ? voiceCatalog.find((v) => v.id === activeSpeaker) ?? null
    : null;
  const activeTone =
    TONE_STOPS.find((stop) => stop.level === strictness) ?? TONE_STOPS[2];

  useEffect(() => {
    let cancelled = false;
    fetchVoiceCatalog()
      .then((res) => {
        if (!cancelled) setVoiceCatalog(res.voices);
      })
      .catch(() => {
        // Keep section calm if catalog fetch fails briefly.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const fallback =
      DEFAULT_SCRIPTS[cloneLang] ?? DEFAULT_SCRIPTS["en-IN"] ?? "";
    setScriptText(fallback);
    if (!token) return;
    let cancelled = false;
    setScriptLoading(true);
    fetchVoiceScript(token, cloneLang)
      .then((res) => {
        if (!cancelled && res.script) {
          setScriptText(res.script);
        }
      })
      .catch(() => {
        // Keep local fallback script cleanly.
      })
      .finally(() => {
        if (!cancelled) setScriptLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [cloneLang, token]);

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

  useEffect(() => {
    const canvas = waveCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = canvas.clientWidth || 360;
    const height = 52;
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
        ctx.fillStyle = isRecording ? "#10B981" : "#8E939C";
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

  async function handleRefreshScript() {
    if (scriptLoading || isRecording) return;
    setScriptLoading(true);
    setVoiceError(null);
    try {
      const activeToken = token ?? (await onEnsureSession());
      const res = await fetchVoiceScript(activeToken, cloneLang, scriptText);
      if (res.script) {
        setScriptText(res.script);
      }
    } catch (err) {
      setVoiceError(getErrorMessage(err));
    } finally {
      setScriptLoading(false);
    }
  }

  async function handleStopRecording() {
    if (!isRecordingRef.current) return;
    isRecordingRef.current = false;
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
    if (isRecording || isInitializingMic) {
      return;
    }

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
      if (!token) {
        await onEnsureSession();
      }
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
      isRecordingRef.current = true;
      setIsRecording(true);
      timerRef.current = window.setInterval(() => {
        setRecordingSeconds((s) => s + 1);
      }, 1000);
      autoStopRef.current = window.setTimeout(() => {
        void handleStopRecordingRef.current();
      }, 12_500);
    } catch (err) {
      isRecordingRef.current = false;
      setIsInitializingMic(false);
      await cleanupRecordingGraph();
      setVoiceError(`Could not access microphone: ${getErrorMessage(err)}`);
    }
  }

  handleStopRecordingRef.current = handleStopRecording;

  async function handleCloneVoice() {
    if (!recordedBlob || !consentChecked) return;

    setVoiceLoading(true);
    setVoiceError(null);
    setVoiceNotice(null);
    try {
      const activeToken = token ?? (await onEnsureSession());
      const result = await cloneVoice(activeToken, recordedBlob, cloneLang);
      const currentUser = userRef.current ?? (await fetchMe(activeToken)).user;
      onUserUpdate({ ...currentUser, voiceId: result.voiceId });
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
    if (level === strictness && token) return;
    setToneSaving(true);
    setToneError(null);
    try {
      const activeToken = token ?? (await onEnsureSession());
      const res = await updatePreferences(activeToken, {
        strictnessLevel: level,
      });
      onUserUpdate(res.user);
    } catch (err) {
      setToneError(getErrorMessage(err));
    } finally {
      setToneSaving(false);
    }
  }

  async function handleSelectSpeaker(speakerId: string | null) {
    if (speakerId === activeSpeaker && token) return;
    setSpeakerSaving(true);
    setToneError(null);
    try {
      const activeToken = token ?? (await onEnsureSession());
      const res = await updatePreferences(activeToken, {
        defaultSpeaker: speakerId,
      });
      onUserUpdate(res.user);
    } catch (err) {
      setToneError(getErrorMessage(err));
    } finally {
      setSpeakerSaving(false);
    }
  }

  async function handlePreviewBulbul(voice: BulbulVoiceItem) {
    if (previewSpeakerId) return;
    setPreviewSpeakerId(voice.id);
    setToneError(null);
    try {
      const activeToken = token ?? (await onEnsureSession());
      const res = await previewBulbulVoice(activeToken, {
        speaker: voice.id,
        languageCode: voice.languageCode,
      });
      const blob = base64ToBlob(res.audioBase64, res.mimeType || "audio/wav");
      const url = URL.createObjectURL(blob);
      setPreviewLabel(`${voice.name} · ${voice.languageLabel}`);
      setPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return url;
      });
    } catch (err) {
      setToneError(getErrorMessage(err));
    } finally {
      setPreviewSpeakerId(null);
    }
  }

  async function handlePreviewClonedVoice() {
    if (!user?.voiceId) {
      setToneError("Record and clone your voice on the left to preview it.");
      return;
    }

    setPreviewLoading(true);
    setToneError(null);
    try {
      const activeToken = token ?? (await onEnsureSession());
      const res = await speakInVoice(activeToken, {
        text: "Hey, pause for ten seconds and think. Do you really need this right now?",
        languageCode: user.defaultLang || "en-IN",
      });
      const blob = base64ToBlob(res.audioBase64, res.mimeType || "audio/wav");
      const url = URL.createObjectURL(blob);
      setPreviewLabel("Your Cloned Voice");
      setPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return url;
      });
    } catch (err) {
      setToneError(getErrorMessage(err));
    } finally {
      setPreviewLoading(false);
    }
  }

  const filteredVoices = voiceCatalog.filter((v) =>
    genderFilter === "all" ? true : v.gender === genderFilter
  );
  const visibleVoices = showAllVoices
    ? filteredVoices
    : filteredVoices.slice(0, 6);

  return (
    <section id="voice-studio" className="py-16 sm:py-24">
      <div className="mx-auto max-w-6xl px-4 sm:px-8">
        <Reveal className="mx-auto max-w-2xl text-center">
          <h2 className="font-serif text-[2.2rem] font-normal leading-[1.08] tracking-[-0.025em] text-[var(--text-primary)] sm:text-5xl">
            {t.studio.title}
          </h2>
          <p className="mt-3 text-sm text-[var(--text-muted)] sm:text-base">
            {t.studio.subtitle}
          </p>
        </Reveal>

        <Reveal
          delay={0.08}
          className="khudse-stage-linen mt-8 min-w-0 w-full rounded-[26px] p-2.5 sm:mt-10 sm:rounded-[32px] sm:p-4"
        >
          <div className="khudse-browser grid overflow-hidden rounded-[20px] sm:rounded-[24px] lg:grid-cols-2">
            {/* Left: Voice Cloning Studio */}
            <div className="min-w-0 space-y-5 p-5 sm:p-8 lg:border-r lg:border-[var(--border-subtle)]">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-lg font-semibold tracking-tight text-[var(--text-primary)]">
                  {t.studio.voiceStudioTitle}
                </h3>
                {user?.voiceId && (
                  <span className="rounded-full border border-[#10B981]/30 bg-[#E8F3EE] px-2.5 py-1 text-[11px] font-medium text-[#165B46] dark:bg-[#10B981]/12 dark:text-[#34D399]">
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
                          ? "bg-[#0F1412] text-[#F3F6F4] dark:bg-[#34D399] dark:text-[#09090B]"
                          : "border border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {pill.short}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => setShowAllLangs((v) => !v)}
                  className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  +7
                </button>
              </div>

              {showAllLangs && (
                <select
                  value={cloneLang}
                  disabled={isRecording || isInitializingMic}
                  onChange={(e) => setCloneLang(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] focus:border-[#10B981] focus:outline-none"
                >
                  {VOICE_LANGUAGE_OPTIONS.map((opt) => (
                    <option key={opt.code} value={opt.code}>
                      {opt.label} ({opt.code})
                    </option>
                  ))}
                </select>
              )}

              {/* Refreshable serif teleprompter */}
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-4 sm:p-5">
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <span className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--text-faint)]">
                    Read aloud · 12s
                  </span>
                  <button
                    type="button"
                    disabled={scriptLoading || isRecording}
                    onClick={() => void handleRefreshScript()}
                    title="Generate a fresh voice-cloning script"
                    className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] transition-colors hover:border-[#10B981]/60 hover:text-[#165B46] disabled:opacity-50 dark:hover:text-[#34D399]"
                  >
                    <RefreshIcon
                      className={`h-3 w-3 ${scriptLoading ? "animate-spin" : ""}`}
                    />
                    <span>{scriptLoading ? "Generating..." : "New line"}</span>
                  </button>
                </div>
                <p className="font-serif text-[18px] leading-[1.4] text-[var(--text-primary)] sm:text-[20px]">
                  “{scriptText}”
                </p>
              </div>

              {/* Live mic waveform strip */}
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-2">
                <canvas
                  ref={waveCanvasRef}
                  className="block h-[52px] w-full"
                  aria-label="Microphone waveform"
                />
              </div>

              {qualityReport && qualityReport.warnings.length > 0 && (
                <div className="rounded-xl border border-cyan-300 bg-cyan-50 px-3.5 py-2.5 text-xs text-cyan-900 dark:border-cyan-500/30 dark:bg-cyan-500/10 dark:text-cyan-200">
                  {qualityReport.warnings.join(" ")}
                </div>
              )}

              {voiceError && (
                <div className="rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200">
                  {voiceError}
                </div>
              )}

              {voiceNotice && (
                <div className="rounded-xl border border-[#10B981]/30 bg-[#E8F3EE] px-3.5 py-2.5 text-xs text-[#104535] dark:bg-[#10B981]/12 dark:text-[#A7F3D0]">
                  {voiceNotice}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                {!isRecording ? (
                  <button
                    type="button"
                    disabled={isInitializingMic || voiceLoading}
                    onClick={handleStartRecording}
                    className="inline-flex items-center gap-2 rounded-full bg-[#0F1412] px-5 py-2.5 text-sm font-medium text-[#F3F6F4] transition-colors hover:bg-[#165B46] disabled:opacity-60 dark:bg-[#F3F6F4] dark:text-[#09090B] dark:hover:bg-[#34D399]"
                  >
                    <MicIcon className="h-4 w-4" />
                    <span>
                      {isInitializingMic
                        ? "Opening mic..."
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

                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)]">
                  {isRecording ? (
                    <>
                      <span
                        className="h-2 w-2 rounded-full bg-[#10B981] animate-pulse"
                        aria-hidden="true"
                      />
                      <span className="text-[#165B46] dark:text-[#34D399]">
                        Recording live · Speak now
                      </span>
                    </>
                  ) : isInitializingMic ? (
                    <span>Opening mic...</span>
                  ) : (
                    <span>Starts instantly · 12s max</span>
                  )}
                </span>
              </div>

              {recordedUrl && (
                <div className="space-y-3 border-t border-[var(--border-subtle)] pt-4">
                  <InlineWaveformPlayer
                    label="Your 12s Mic Recording"
                    src={recordedUrl}
                  />
                  <label className="flex items-start gap-2 text-xs text-[var(--text-muted)]">
                    <input
                      type="checkbox"
                      checked={consentChecked}
                      onChange={(e) => setConsentChecked(e.target.checked)}
                      className="mt-0.5 accent-[#10B981]"
                    />
                    <span>
                      I confirm this is my own voice and consent to cloning it
                      in memory with Sarvam.
                    </span>
                  </label>
                  <button
                    type="button"
                    disabled={!consentChecked || voiceLoading}
                    onClick={handleCloneVoice}
                    className="w-full rounded-full bg-[#10B981] py-2.5 text-sm font-bold text-[#04241B] transition-colors hover:bg-[#34D399] disabled:opacity-50"
                  >
                    {voiceLoading ? "Cloning voice..." : "Clone My Voice"}
                  </button>
                </div>
              )}

              {user?.voiceId && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3">
                  <button
                    type="button"
                    disabled={previewLoading}
                    onClick={() => void handlePreviewClonedVoice()}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[#10B981] hover:text-[#165B46] disabled:opacity-50 dark:hover:text-[#34D399]"
                  >
                    <PlayIcon className="h-3 w-3" />
                    <span>
                      {previewLoading
                        ? t.studio.synthesizing
                        : t.studio.previewVoice}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={voiceLoading}
                    onClick={handleDeleteVoice}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)] transition-colors hover:text-[#E11D48] disabled:opacity-50"
                  >
                    <TrashIcon className="h-3.5 w-3.5" />
                    <span>Delete cloned voice</span>
                  </button>
                </div>
              )}
            </div>

            {/* Right: Tone + Clean 6-Voice Picker with Show All & Custom Waveform Player */}
            <div className="flex min-w-0 flex-col justify-between space-y-6 border-t border-[var(--border-subtle)] p-5 sm:p-8 lg:border-t-0">
              {/* Top half: Tone slider */}
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-lg font-semibold tracking-tight text-[var(--text-primary)]">
                    {t.studio.toneTitle}
                  </h3>
                  <span className="rounded-full border border-[#10B981]/30 bg-[#E8F3EE] px-2.5 py-0.5 font-mono text-[11px] font-medium text-[#165B46] dark:bg-[#10B981]/12 dark:text-[#34D399]">
                    {toneSaving
                      ? "Saving..."
                      : `Tone ${activeTone.level} · ${activeTone.label}`}
                  </span>
                </div>

                <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-4 py-4 sm:px-5">
                  <input
                    type="range"
                    min={1}
                    max={5}
                    step={1}
                    value={strictness}
                    disabled={toneSaving}
                    onChange={(e) =>
                      void handleToneChange(Number(e.target.value))
                    }
                    aria-label="Inner Voice tone level"
                    className="tone-slider w-full"
                  />
                  <div className="mt-2.5 flex items-center justify-between text-xs font-medium">
                    {TONE_STOPS.map((stop) => (
                      <button
                        key={stop.level}
                        type="button"
                        disabled={toneSaving}
                        onClick={() => void handleToneChange(stop.level)}
                        className={`transition-colors ${
                          strictness === stop.level
                            ? "font-semibold text-[var(--text-primary)]"
                            : "text-[var(--text-faint)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        {stop.label}
                      </button>
                    ))}
                  </div>
                  <p className="mt-3 text-xs text-[var(--text-muted)]">
                    {activeTone.desc} {t.studio.toneNote}{" "}
                    <span className="font-mono font-medium tabular-nums text-[var(--text-primary)]">
                      {MINDFUL_UNLOCK_THRESHOLD}%
                    </span>
                    .
                  </p>
                </div>
              </div>

              {/* Bottom half: Bulbul v4 Flash Voices (no inner scroll trap) */}
              <div className="space-y-3 border-t border-[var(--border-subtle)] pt-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-semibold text-[var(--text-primary)]">
                      Bulbul v4 Flash Voices
                    </h4>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Syncs automatically to both web calls and the Chrome
                      extension.
                    </p>
                  </div>
                  {speakerSaving ? (
                    <span className="font-mono text-[10.5px] text-[#165B46] dark:text-[#34D399]">
                      Saving...
                    </span>
                  ) : activeSpeakerEntry ? (
                    <span className="rounded-full border border-[#10B981]/30 bg-[#E8F3EE] px-2.5 py-0.5 text-[10.5px] font-medium text-[#165B46] dark:bg-[#10B981]/12 dark:text-[#34D399]">
                      Active: {activeSpeakerEntry.name}
                    </span>
                  ) : null}
                </div>

                {/* Gender filter + Auto chip */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {(["all", "female", "male"] as const).map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => {
                        setGenderFilter(g);
                        setShowAllVoices(false);
                      }}
                      className={`rounded-full px-3 py-1 text-[11px] font-medium capitalize transition-colors ${
                        genderFilter === g
                          ? "bg-[#0F1412] text-[#F3F6F4] dark:bg-[#34D399] dark:text-[#09090B]"
                          : "border border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {g === "all"
                        ? `All (${voiceCatalog.length || 16})`
                        : g}
                    </button>
                  ))}

                  <button
                    type="button"
                    disabled={speakerSaving}
                    onClick={() => void handleSelectSpeaker(null)}
                    className={`sm:ml-auto rounded-full border px-3 py-1 text-[11px] font-medium transition-colors ${
                      activeSpeaker === null
                        ? "border-[#10B981]/60 bg-[#E8F3EE] text-[#165B46] dark:bg-[#10B981]/12 dark:text-[#34D399]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    Auto by language
                  </button>
                </div>

                {toneError && (
                  <div className="rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2 text-xs text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200">
                    {toneError}
                  </div>
                )}

                {/* Custom Waveform Preview Player (appears cleanly when previewing any voice) */}
                {previewUrl && (
                  <InlineWaveformPlayer
                    autoPlay={true}
                    label={previewLabel}
                    src={previewUrl}
                  />
                )}

                {/* Clean 6-card grid with Show All toggle */}
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {visibleVoices.map((voice) => {
                    const selected = activeSpeaker === voice.id;
                    const playingThis = previewSpeakerId === voice.id;
                    return (
                      <div
                        key={voice.id}
                        className={`flex items-center justify-between gap-2 rounded-xl border p-2.5 text-left transition-all ${
                          selected
                            ? "border-[#10B981] bg-[#E8F3EE]/80 dark:bg-[#10B981]/12"
                            : "border-[var(--border-subtle)] bg-[var(--bg-subtle)] hover:border-[var(--border-strong)]"
                        }`}
                      >
                        <button
                          type="button"
                          disabled={speakerSaving}
                          onClick={() => void handleSelectSpeaker(voice.id)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                            {voice.name}
                          </p>
                          <p className="truncate text-[10.5px] text-[var(--text-muted)]">
                            {voice.languageLabel} · {voice.style}
                          </p>
                        </button>

                        <button
                          type="button"
                          disabled={Boolean(previewSpeakerId)}
                          onClick={() => void handlePreviewBulbul(voice)}
                          aria-label={`Preview ${voice.name}`}
                          title={`Preview ${voice.name}`}
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] transition-colors hover:border-[#10B981] hover:text-[#165B46] disabled:opacity-50 dark:hover:text-[#34D399]"
                        >
                          {playingThis ? (
                            <span className="h-3 w-3 rounded-full border-2 border-current border-t-transparent animate-spin" />
                          ) : (
                            <PlayIcon className="h-3 w-3" />
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>

                {filteredVoices.length > 6 && (
                  <button
                    type="button"
                    onClick={() => setShowAllVoices((prev) => !prev)}
                    className="w-full rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-2 text-xs font-medium text-[var(--text-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                  >
                    {showAllVoices
                      ? "Show fewer voices"
                      : `Show all ${filteredVoices.length} voices`}
                  </button>
                )}
              </div>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
