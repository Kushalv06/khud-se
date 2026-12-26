import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ApiError,
  createGoal,
  dictateGoal,
  fetchGoals,
  updateGoal,
  updatePreferences,
  type GoalItem,
  type GoalStats,
  type UserProfile,
} from "../lib/api";
import { getThresholdForLevel } from "../lib/languages";
import {
  encodeWavFromPcm16,
  trimAndNormalizePcm16,
} from "../lib/wavEncoder";

interface GoalsCardProps {
  token: string | null;
  user: UserProfile | null;
  refreshKey: number;
  onUserUpdate: (user: UserProfile) => void;
}

function getErrorMessage(err: unknown): string {
  if (err instanceof ApiError || err instanceof Error) {
    return err.message;
  }
  return "Something went wrong";
}

export function GoalsCard({
  token,
  user,
  refreshKey,
  onUserUpdate,
}: GoalsCardProps) {
  const [goals, setGoals] = useState<GoalItem[]>([]);
  const [activeGoal, setActiveGoal] = useState<GoalItem | null>(null);
  const [stats, setStats] = useState<GoalStats>({
    totalSaved: 0,
    totalCalls: 0,
    vaultedCount: 0,
    unlockedCount: 0,
  });
  const [goalName, setGoalName] = useState("");
  const [goalTarget, setGoalTarget] = useState("");
  const [saving, setSaving] = useState(false);
  const [strictnessSaving, setStrictnessSaving] = useState(false);
  const [isDictating, setIsDictating] = useState(false);
  const [dictateLoading, setDictateLoading] = useState(false);
  const [dictateTranscript, setDictateTranscript] = useState<string | null>(null);
  const [dictateWarning, setDictateWarning] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const workletNodeRef = useRef<AudioWorkletNode | null>(null);
  const silentGainRef = useRef<GainNode | null>(null);
  const chunksRef = useRef<Int16Array[]>([]);
  const sampleRateRef = useRef(16000);

  async function releaseDictateAudio() {
    const workletNode = workletNodeRef.current;
    const sourceNode = sourceNodeRef.current;
    const silentGain = silentGainRef.current;
    const stream = streamRef.current;
    const audioCtx = audioCtxRef.current;

    if (workletNode) {
      workletNode.port.onmessage = null;
    }
    sourceNode?.disconnect();
    workletNode?.disconnect();
    silentGain?.disconnect();
    stream?.getTracks().forEach((track) => track.stop());
    if (audioCtx && audioCtx.state !== "closed") {
      await audioCtx.close();
    }

    audioCtxRef.current = null;
    streamRef.current = null;
    sourceNodeRef.current = null;
    workletNodeRef.current = null;
    silentGainRef.current = null;
  }

  useEffect(() => {
    return () => {
      void releaseDictateAudio();
    };
  }, []);

  async function handleStartDictate() {
    if (!token || isDictating || dictateLoading) return;

    // User gesture rule: create/resume AudioContext and request mic immediately.
    const audioCtx = new AudioContext();
    const resumePromise = audioCtx.resume();
    const streamPromise = navigator.mediaDevices.getUserMedia({ audio: true });

    setError(null);
    setDictateWarning(null);
    setDictateTranscript(null);
    chunksRef.current = [];
    audioCtxRef.current = audioCtx;
    sampleRateRef.current = audioCtx.sampleRate;

    try {
      const [, stream] = await Promise.all([
        resumePromise,
        streamPromise,
        audioCtx.audioWorklet.addModule("/pcm-processor.js"),
      ]);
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
      setIsDictating(true);
    } catch (err) {
      await releaseDictateAudio();
      setError(`Could not start goal dictation: ${getErrorMessage(err)}`);
    }
  }

  async function handleStopDictate() {
    if (!token || !isDictating) return;
    setIsDictating(false);
    setDictateLoading(true);
    setError(null);

    try {
      const workletNode = workletNodeRef.current;
      if (workletNode) {
        workletNode.port.postMessage("flush");
        await new Promise((resolve) => window.setTimeout(resolve, 60));
      }
      const recordedChunks = chunksRef.current;
      const sampleRate = sampleRateRef.current;
      await releaseDictateAudio();

      if (recordedChunks.length === 0) {
        setDictateWarning("No audio captured. Try again and speak clearly.");
        return;
      }

      const normalized = trimAndNormalizePcm16(recordedChunks, sampleRate);
      const wavBlob = encodeWavFromPcm16(normalized.chunks, sampleRate);
      const res = await dictateGoal(token, wavBlob, user?.defaultLang);

      setDictateTranscript(res.cleanText || null);
      setDictateWarning(res.warning ?? null);

      if (res.suggestedGoal) {
        setGoalName(res.suggestedGoal.name);
        setGoalTarget(String(res.suggestedGoal.targetAmount));
      }
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setDictateLoading(false);
    }
  }

  const strictness = user?.strictnessLevel ?? 3;
  const threshold = getThresholdForLevel(strictness);

  useEffect(() => {
    if (!token) {
      setGoals([]);
      setActiveGoal(null);
      setStats({ totalSaved: 0, totalCalls: 0, vaultedCount: 0, unlockedCount: 0 });
      return;
    }

    let cancelled = false;
    fetchGoals(token)
      .then((res) => {
        if (cancelled) return;
        setGoals(res.goals);
        setActiveGoal(res.activeGoal);
        setStats(res.stats);
        setError(null);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(getErrorMessage(err));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [token, refreshKey]);

  async function handleCreateGoal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) return;
    const target = Number(goalTarget);
    if (!goalName.trim() || !Number.isFinite(target) || target < 1) {
      setError("Enter a goal name and a target amount of at least ₹1.");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await createGoal(token, {
        name: goalName.trim(),
        targetAmount: target,
        isActive: true,
      });
      setGoalName("");
      setGoalTarget("");
      const updated = await fetchGoals(token);
      setGoals(updated.goals);
      setActiveGoal(updated.activeGoal);
      setStats(updated.stats);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleActivateGoal(goalId: string) {
    if (!token) return;
    setError(null);
    try {
      await updateGoal(token, goalId, { isActive: true });
      const updated = await fetchGoals(token);
      setGoals(updated.goals);
      setActiveGoal(updated.activeGoal);
      setStats(updated.stats);
    } catch (err) {
      setError(getErrorMessage(err));
    }
  }

  async function handleStrictnessChange(level: number) {
    if (!token || !user || level === strictness) return;
    setStrictnessSaving(true);
    setError(null);
    try {
      const res = await updatePreferences(token, { strictnessLevel: level });
      onUserUpdate(res.user);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setStrictnessSaving(false);
    }
  }

  const progressRatio = activeGoal
    ? Math.max(0, Math.min(1, activeGoal.savedAmount / activeGoal.targetAmount))
    : 0;

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold text-white">
            Goals & Future You Tone
          </h2>
          <p className="text-xs text-slate-400">
            Save more money and spend mindfully. Tone changes how firm Future
            You sounds, not your awareness target.
          </p>
        </div>
        <span className="rounded-full bg-indigo-500/20 px-2.5 py-1 font-mono text-xs text-indigo-300">
          Awareness Target: {threshold}%
        </span>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-300">
          {error}
        </div>
      )}

      {!user ? (
        <p className="text-sm text-slate-400">
          Sign in on Card 1 to set your savings goal and strictness level.
        </p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl bg-slate-950/70 p-3">
              <p className="text-[11px] uppercase tracking-wide text-slate-500">
                Total Saved
              </p>
              <p className="mt-1 font-mono text-lg font-semibold text-emerald-300">
                ₹{stats.totalSaved}
              </p>
            </div>
            <div className="rounded-xl bg-slate-950/70 p-3">
              <p className="text-[11px] uppercase tracking-wide text-slate-500">
                Total Calls
              </p>
              <p className="mt-1 font-mono text-lg font-semibold text-white">
                {stats.totalCalls}
              </p>
            </div>
            <div className="rounded-xl bg-slate-950/70 p-3">
              <p className="text-[11px] uppercase tracking-wide text-slate-500">
                Vaulted
              </p>
              <p className="mt-1 font-mono text-lg font-semibold text-amber-300">
                {stats.vaultedCount}
              </p>
            </div>
            <div className="rounded-xl bg-slate-950/70 p-3">
              <p className="text-[11px] uppercase tracking-wide text-slate-500">
                Unlocked
              </p>
              <p className="mt-1 font-mono text-lg font-semibold text-sky-300">
                {stats.unlockedCount}
              </p>
            </div>
          </div>

          {activeGoal && (
            <div className="space-y-2 rounded-xl bg-slate-950/70 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="font-medium text-white">
                  Active Goal: {activeGoal.name}
                </span>
                <span className="font-mono text-xs text-emerald-300">
                  ₹{activeGoal.savedAmount} / ₹{activeGoal.targetAmount} (
                  {Math.round(progressRatio * 100)}%)
                </span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full origin-left rounded-full bg-emerald-500 transition-transform duration-300"
                  style={{ transform: `scaleX(${progressRatio})` }}
                />
              </div>
            </div>
          )}

          <div className="space-y-2">
            <div className="flex items-center justify-between text-sm">
              <span className="text-slate-300">Future You Voice Tone</span>
              <span className="font-mono text-xs text-slate-400">
                {strictnessSaving
                  ? "Saving..."
                  : `Tone ${strictness}/5 (constant ${threshold}% target)`}
              </span>
            </div>
            <div className="grid grid-cols-5 gap-2">
              {[
                { level: 1, tag: "Soft", desc: "Warm" },
                { level: 2, tag: "Gentle", desc: "Caring" },
                { level: 3, tag: "Real", desc: "Honest" },
                { level: 4, tag: "Firm", desc: "Direct" },
                { level: 5, tag: "Tough", desc: "Urgent" },
              ].map(({ level, tag, desc }) => {
                const selected = strictness === level;
                return (
                  <button
                    key={level}
                    type="button"
                    disabled={strictnessSaving}
                    onClick={() => handleStrictnessChange(level)}
                    className={`rounded-lg border px-2 py-2 text-xs font-medium transition-opacity duration-200 disabled:opacity-60 ${
                      selected
                        ? "border-indigo-500 bg-indigo-600/30 text-white"
                        : "border-slate-700 bg-slate-950 text-slate-400 hover:text-white"
                    }`}
                  >
                    <div className="font-semibold">L{level} {tag}</div>
                    <div className="text-[10px] opacity-80">{desc}</div>
                  </button>
                );
              })}
            </div>
          </div>

          <form onSubmit={handleCreateGoal} className="grid gap-3 sm:grid-cols-[1fr_140px_auto_auto]">
            <input
              type="text"
              value={goalName}
              onChange={(e) => setGoalName(e.target.value)}
              placeholder="New goal (e.g. Japan Trip, Emergency Fund)"
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-indigo-500"
            />
            <input
              type="number"
              min={1}
              value={goalTarget}
              onChange={(e) => setGoalTarget(e.target.value)}
              placeholder="Target ₹"
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-indigo-500"
            />
            <button
              type="button"
              disabled={dictateLoading}
              onClick={isDictating ? handleStopDictate : handleStartDictate}
              className={`rounded-lg px-3 py-2 text-sm font-medium text-white disabled:opacity-50 ${
                isDictating
                  ? "bg-rose-600 hover:bg-rose-500"
                  : "bg-emerald-700 hover:bg-emerald-600"
              }`}
            >
              {dictateLoading
                ? "Parsing..."
                : isDictating
                  ? "Stop Dictate"
                  : "Dictate Goal"}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              {saving ? "Saving..." : "Set Goal"}
            </button>
          </form>

          {(dictateTranscript || dictateWarning) && (
            <div className="space-y-1 rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2 text-xs">
              {dictateTranscript && (
                <p className="text-slate-200">
                  <span className="font-semibold text-emerald-300">
                    Dictate:
                  </span>{" "}
                  {dictateTranscript}
                </p>
              )}
              {dictateWarning && (
                <p className="text-amber-300">{dictateWarning}</p>
              )}
            </div>
          )}

          {goals.length > 1 && (
            <div className="flex flex-wrap gap-2">
              {goals.map((goal) => (
                <button
                  key={goal.id}
                  type="button"
                  onClick={() => handleActivateGoal(goal.id)}
                  className={`rounded-full px-3 py-1 text-xs transition-opacity duration-200 ${
                    goal.isActive
                      ? "bg-emerald-500/20 text-emerald-300"
                      : "bg-slate-800 text-slate-400 hover:text-white"
                  }`}
                >
                  {goal.name} (₹{goal.savedAmount}/{goal.targetAmount})
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}

