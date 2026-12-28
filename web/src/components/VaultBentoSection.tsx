import { useEffect, useRef, useState, type ChangeEvent, type DragEvent, type FormEvent } from "react";
import {
  ApiError,
  createGoal,
  deleteGoal,
  deleteReceipt,
  dictateGoal,
  fetchReceipts,
  scanReceipt,
  updateGoal,
  type DebateSessionItem,
  type GoalItem,
  type GoalStats,
  type ReceiptItem,
  type SpendCategory,
  type UserProfile,
} from "../lib/api";
import {
  encodeWavFromPcm16,
  trimAndNormalizePcm16,
} from "../lib/wavEncoder";
import { useI18n } from "../i18n/I18nContext";
import { Reveal } from "./MotionPrimitives";
import { ReceiptScanDemo } from "./ReceiptScanDemo";
import { CheckCircleIcon, MicIcon, ReceiptIcon, TrashIcon, UploadIcon } from "./Icons";

interface VaultBentoSectionProps {
  token: string | null;
  user: UserProfile | null;
  goals: GoalItem[];
  activeGoal: GoalItem | null;
  stats: GoalStats;
  vaultItems: DebateSessionItem[];
  recentSessions: DebateSessionItem[];
  onGoalsUpdated: () => Promise<void>;
  onRequireAuth: () => void;
}

function getErrorMessage(err: unknown): string {
  if (err instanceof ApiError || err instanceof Error) {
    return err.message;
  }
  return "Something went wrong";
}

function formatRemainingTime(isoDate: string | null): string {
  if (!isoDate) return "";
  const ms = new Date(isoDate).getTime() - Date.now();
  if (ms <= 0) return "Expired";
  const hours = Math.floor(ms / (1000 * 60 * 60));
  const mins = Math.floor((ms % (1000 * 60 * 60)) / (1000 * 60));
  return `${hours}h ${mins}m left`;
}

function formatCategory(raw: string): string {
  return raw.replace(/_/g, " ");
}

export function VaultBentoSection({
  token,
  user,
  goals,
  activeGoal,
  stats,
  vaultItems,
  recentSessions,
  onGoalsUpdated,
  onRequireAuth,
}: VaultBentoSectionProps) {
  const { t } = useI18n();

  // Goal & Dictate state
  const [showManualForm, setShowManualForm] = useState(false);
  const [goalName, setGoalName] = useState("");
  const [goalTarget, setGoalTarget] = useState("");
  const [savingGoal, setSavingGoal] = useState(false);
  const [confirmDeleteGoalId, setConfirmDeleteGoalId] = useState<string | null>(
    null
  );
  const [deletingGoalId, setDeletingGoalId] = useState<string | null>(null);
  const [goalError, setGoalError] = useState<string | null>(null);
  const [isDictating, setIsDictating] = useState(false);
  const [dictateLoading, setDictateLoading] = useState(false);
  const [dictateTranscript, setDictateTranscript] = useState<string | null>(null);
  const [dictateWarning, setDictateWarning] = useState<string | null>(null);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const workletRef = useRef<AudioWorkletNode | null>(null);
  const silentGainRef = useRef<GainNode | null>(null);
  const chunksRef = useRef<Int16Array[]>([]);
  const sampleRateRef = useRef(16000);

  // Vault vs History tab
  const [vaultTab, setVaultTab] = useState<"vault" | "history">("vault");

  // Receipt Scanner state
  const [receipts, setReceipts] = useState<ReceiptItem[]>([]);
  const [last7DaysTotal, setLast7DaysTotal] = useState(0);
  const [byCategory, setByCategory] = useState<
    Partial<Record<SpendCategory, number>>
  >({});
  const [scanning, setScanning] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [receiptError, setReceiptError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  async function refreshReceipts(activeToken: string) {
    const res = await fetchReceipts(activeToken);
    setReceipts(res.receipts);
    setLast7DaysTotal(res.last7DaysTotal);
    setByCategory(res.byCategory);
  }

  useEffect(() => {
    if (!token) {
      setReceipts([]);
      setLast7DaysTotal(0);
      setByCategory({});
      return;
    }
    let cancelled = false;
    fetchReceipts(token)
      .then((res) => {
        if (cancelled) return;
        setReceipts(res.receipts);
        setLast7DaysTotal(res.last7DaysTotal);
        setByCategory(res.byCategory);
      })
      .catch(() => {
        // Keep bento clean on transient load error.
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  async function releaseDictateAudio() {
    if (workletRef.current) {
      workletRef.current.port.onmessage = null;
    }
    sourceRef.current?.disconnect();
    workletRef.current?.disconnect();
    silentGainRef.current?.disconnect();
    streamRef.current?.getTracks().forEach((t) => t.stop());
    if (audioCtxRef.current && audioCtxRef.current.state !== "closed") {
      await audioCtxRef.current.close();
    }
    audioCtxRef.current = null;
    streamRef.current = null;
    sourceRef.current = null;
    workletRef.current = null;
    silentGainRef.current = null;
  }

  useEffect(() => {
    return () => {
      void releaseDictateAudio();
    };
  }, []);

  async function handleStartDictate() {
    if (!token) {
      onRequireAuth();
      return;
    }
    const audioCtx = new AudioContext();
    const resumePromise = audioCtx.resume();
    const streamPromise = navigator.mediaDevices.getUserMedia({ audio: true });

    setGoalError(null);
    setDictateTranscript(null);
    setDictateWarning(null);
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
      const source = audioCtx.createMediaStreamSource(stream);
      const worklet = new AudioWorkletNode(audioCtx, "pcm-processor");
      const silent = audioCtx.createGain();
      silent.gain.value = 0;

      worklet.port.onmessage = (event: MessageEvent<ArrayBuffer>) => {
        if (event.data instanceof ArrayBuffer) {
          chunksRef.current.push(new Int16Array(event.data));
        }
      };

      source.connect(worklet);
      worklet.connect(silent);
      silent.connect(audioCtx.destination);
      sourceRef.current = source;
      workletRef.current = worklet;
      silentGainRef.current = silent;
      setIsDictating(true);
    } catch (err) {
      await releaseDictateAudio();
      setGoalError(`Could not access mic: ${getErrorMessage(err)}`);
    }
  }

  async function handleStopDictate() {
    if (!token || !isDictating) return;
    setIsDictating(false);
    setDictateLoading(true);
    setGoalError(null);

    try {
      if (workletRef.current) {
        workletRef.current.port.postMessage("flush");
        await new Promise((resolve) => window.setTimeout(resolve, 60));
      }
      const chunks = chunksRef.current;
      const sr = sampleRateRef.current;
      await releaseDictateAudio();

      if (chunks.length === 0) {
        setDictateWarning("No audio captured. Try again.");
        return;
      }

      const normalized = trimAndNormalizePcm16(chunks, sr);
      const wavBlob = encodeWavFromPcm16(normalized.chunks, sr);
      const res = await dictateGoal(token, wavBlob, user?.defaultLang);

      setDictateTranscript(res.cleanText || null);
      setDictateWarning(res.warning ?? null);
      if (res.suggestedGoal) {
        setGoalName(res.suggestedGoal.name);
        setGoalTarget(String(res.suggestedGoal.targetAmount));
        setShowManualForm(true);
      }
    } catch (err) {
      setGoalError(getErrorMessage(err));
    } finally {
      setDictateLoading(false);
    }
  }

  async function handleSaveGoal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) {
      onRequireAuth();
      return;
    }
    const target = Number(goalTarget);
    if (!goalName.trim() || !Number.isFinite(target) || target < 1) {
      setGoalError("Enter a goal name and a target of at least ₹1.");
      return;
    }

    setSavingGoal(true);
    setGoalError(null);
    try {
      await createGoal(token, {
        name: goalName.trim(),
        targetAmount: target,
        isActive: true,
      });
      setGoalName("");
      setGoalTarget("");
      setShowManualForm(false);
      setDictateTranscript(null);
      await onGoalsUpdated();
    } catch (err) {
      setGoalError(getErrorMessage(err));
    } finally {
      setSavingGoal(false);
    }
  }

  async function handleActivateGoal(id: string) {
    if (!token) return;
    setConfirmDeleteGoalId(null);
    try {
      await updateGoal(token, id, { isActive: true });
      await onGoalsUpdated();
    } catch (err) {
      setGoalError(getErrorMessage(err));
    }
  }

  async function handleDeleteGoal(id: string) {
    if (!token || deletingGoalId) return;
    setDeletingGoalId(id);
    setGoalError(null);
    try {
      await deleteGoal(token, id);
      setConfirmDeleteGoalId(null);
      await onGoalsUpdated();
    } catch (err) {
      setGoalError(getErrorMessage(err));
    } finally {
      setDeletingGoalId(null);
    }
  }

  async function processReceiptFile(file: File) {
    if (!token) {
      onRequireAuth();
      return;
    }
    setScanning(true);
    setReceiptError(null);
    try {
      await scanReceipt(token, file);
      await refreshReceipts(token);
      if (fileInputRef.current) fileInputRef.current.value = "";
    } catch (err) {
      setReceiptError(getErrorMessage(err));
    } finally {
      setScanning(false);
    }
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (file) {
      void processReceiptFile(file);
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) {
      void processReceiptFile(file);
    }
  }

  async function handleDeleteReceipt(id: string) {
    if (!token || deletingId) return;
    setDeletingId(id);
    setReceiptError(null);
    try {
      await deleteReceipt(token, id);
      await refreshReceipts(token);
    } catch (err) {
      setReceiptError(getErrorMessage(err));
    } finally {
      setDeletingId(null);
    }
  }

  const progressRatio = activeGoal
    ? Math.max(0, Math.min(1, activeGoal.savedAmount / activeGoal.targetAmount))
    : 0;
  const progressPercent = (progressRatio * 100).toFixed(1);
  const topCategories = Object.entries(byCategory)
    .filter((e): e is [string, number] => typeof e[1] === "number" && e[1] > 0)
    .slice(0, 3);

  return (
    <section id="vault" className="py-20 sm:py-28">
      <div className="mx-auto max-w-6xl px-5 sm:px-8">
        <Reveal className="mx-auto max-w-2xl text-center">
          <h2 className="font-serif text-[2.45rem] font-normal leading-[1.08] tracking-[-0.025em] text-[#141517] sm:text-5xl">
            {t.vault.title}
          </h2>
          <p className="mt-3 text-sm text-[#57534E] sm:text-base">
            {t.vault.subtitle}
          </p>
        </Reveal>

        {/* Asymmetric 3-card Swiss bento grid */}
        <Reveal delay={0.1} className="mt-10 grid gap-5 lg:grid-cols-2">
          {/* Top wide card: Active Goal + Sarvam Dictate */}
          <div className="khudse-card rounded-[26px] p-6 sm:p-8 lg:col-span-2">
            <div className="flex flex-col justify-between gap-6 sm:flex-row sm:items-center">
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-[#78716C]">
                  {t.vault.activeGoalLabel}
                </p>
                <div className="flex flex-wrap items-center gap-2.5">
                  <h3 className="text-2xl font-semibold tracking-tight text-[#141517]">
                    {activeGoal ? activeGoal.name : t.vault.noGoal}
                  </h3>
                  {activeGoal && activeGoal.savedAmount >= activeGoal.targetAmount && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#1B4D3E]/25 bg-[#E8F3EE] px-2.5 py-0.5 text-[11px] font-semibold text-[#1B4D3E]">
                      <CheckCircleIcon className="h-3 w-3" />
                      <span>Goal Reached</span>
                    </span>
                  )}
                  {activeGoal && token && (
                    confirmDeleteGoalId === activeGoal.id ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[11px] font-medium text-rose-800">
                        <span>Delete?</span>
                        <button
                          type="button"
                          disabled={deletingGoalId === activeGoal.id}
                          onClick={() => void handleDeleteGoal(activeGoal.id)}
                          className="font-semibold text-rose-700 underline underline-offset-2 hover:text-rose-900 disabled:opacity-50"
                        >
                          {deletingGoalId === activeGoal.id ? "..." : "Confirm"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteGoalId(null)}
                          className="text-[#57534E] hover:text-[#141517]"
                        >
                          Cancel
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        aria-label="Delete active goal"
                        onClick={() => setConfirmDeleteGoalId(activeGoal.id)}
                        className="rounded-full p-1 text-[#A39E93] transition-colors hover:bg-rose-50 hover:text-[#E11D48]"
                      >
                        <TrashIcon className="h-3.5 w-3.5" />
                      </button>
                    )
                  )}
                </div>
                {activeGoal ? (
                  <p className="text-sm text-[#57534E]">
                    <span className="font-mono font-semibold tabular-nums text-[#141517]">
                      ₹{activeGoal.savedAmount.toLocaleString("en-IN")} of ₹
                      {activeGoal.targetAmount.toLocaleString("en-IN")}
                    </span>{" "}
                    <span className="text-[#78716C]">
                      · {progressPercent}% achieved
                    </span>
                  </p>
                ) : (
                  <p className="text-sm text-[#57534E]">
                    Every purchase you test is measured against this goal so
                    trade-offs feel real.
                  </p>
                )}
              </div>

              <div className="flex flex-col items-start gap-1.5 sm:items-end">
                {!isDictating ? (
                  <button
                    type="button"
                    disabled={dictateLoading}
                    onClick={handleStartDictate}
                    className="inline-flex items-center gap-2 rounded-full bg-[#141517] px-5 py-2.5 text-sm font-medium text-[#FCFBF9] transition-colors hover:bg-[#1B4D3E] disabled:opacity-60"
                  >
                    <MicIcon className="h-4 w-4" />
                    <span>
                      {dictateLoading ? "Parsing goal…" : t.vault.speakGoal}
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleStopDictate}
                    className="inline-flex items-center gap-2 rounded-full bg-[#E11D48] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#BE123C]"
                  >
                    <span className="h-2 w-2 rounded-full bg-white animate-pulse" />
                    <span>Stop & Parse</span>
                  </button>
                )}
                <div className="flex items-center gap-3 text-[11px] text-[#78716C]">
                  <span>Sarvam Dictate · 22 Languages</span>
                  <button
                    type="button"
                    onClick={() => setShowManualForm((v) => !v)}
                    className="font-medium text-[#1B4D3E] underline underline-offset-4 hover:text-[#143B2F]"
                  >
                    {showManualForm ? "Hide" : t.vault.typeInstead}
                  </button>
                </div>
              </div>
            </div>

            {activeGoal && (
              <div className="mt-5 h-2.5 w-full overflow-hidden rounded-full bg-[#EAE7DF]">
                <div
                  className="h-full origin-left rounded-full bg-[#1B4D3E] transition-transform duration-500"
                  style={{ transform: `scaleX(${progressRatio})` }}
                />
              </div>
            )}

            {(dictateTranscript || dictateWarning || goalError) && (
              <div className="mt-4 space-y-1 rounded-xl border border-[#E6E3DC] bg-[#F6F5F1] px-4 py-2.5 text-xs">
                {dictateTranscript && (
                  <p className="text-[#141517]">
                    <span className="font-semibold text-[#1B4D3E]">
                      Heard:
                    </span>{" "}
                    {dictateTranscript}
                  </p>
                )}
                {dictateWarning && (
                  <p className="text-amber-800">{dictateWarning}</p>
                )}
                {goalError && <p className="text-rose-700">{goalError}</p>}
              </div>
            )}

            {showManualForm && (
              <form
                onSubmit={handleSaveGoal}
                className="mt-4 grid gap-3 border-t border-[#E6E3DC] pt-4 sm:grid-cols-[1fr_160px_auto]"
              >
                <input
                  type="text"
                  value={goalName}
                  onChange={(e) => setGoalName(e.target.value)}
                  placeholder="Japan Trip, Emergency Fund..."
                  className="rounded-xl border border-[#E6E3DC] bg-[#F6F5F1] px-3.5 py-2 text-sm text-[#141517] placeholder:text-[#A39E93] focus:border-[#1B4D3E] focus:outline-none"
                />
                <input
                  type="number"
                  min={1}
                  value={goalTarget}
                  onChange={(e) => setGoalTarget(e.target.value)}
                  placeholder="Target ₹"
                  className="rounded-xl border border-[#E6E3DC] bg-[#F6F5F1] px-3.5 py-2 font-mono text-sm tabular-nums text-[#141517] placeholder:text-[#A39E93] focus:border-[#1B4D3E] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={savingGoal}
                  className="rounded-full bg-[#1B4D3E] px-5 py-2 text-sm font-medium text-[#FCFBF9] hover:bg-[#143B2F] disabled:opacity-60"
                >
                  {savingGoal ? "Saving…" : "Save Goal"}
                </button>
              </form>
            )}

            {goals.length > 1 && (
              <div className="mt-4 flex flex-wrap gap-2">
                {goals.map((g) => {
                  const isConfirming = confirmDeleteGoalId === g.id;
                  const reached = g.savedAmount >= g.targetAmount;
                  return (
                    <div
                      key={g.id}
                      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs transition-colors ${
                        g.isActive
                          ? "bg-[#E8F3EE] font-medium text-[#1B4D3E]"
                          : "bg-[#F2F0EA] text-[#57534E]"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => void handleActivateGoal(g.id)}
                        className={g.isActive ? "" : "hover:text-[#141517]"}
                      >
                        {g.name} · ₹{g.savedAmount.toLocaleString("en-IN")}/₹
                        {g.targetAmount.toLocaleString("en-IN")}
                        {reached ? " · Reached" : ""}
                      </button>
                      {isConfirming ? (
                        <span className="ml-1 inline-flex items-center gap-1 border-l border-rose-200 pl-1.5 text-[11px]">
                          <span className="text-rose-800">Delete?</span>
                          <button
                            type="button"
                            disabled={deletingGoalId === g.id}
                            onClick={() => void handleDeleteGoal(g.id)}
                            className="font-semibold text-rose-700 underline underline-offset-2 hover:text-rose-900 disabled:opacity-50"
                          >
                            {deletingGoalId === g.id ? "..." : "Confirm"}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteGoalId(null)}
                            className="text-[#57534E] hover:text-[#141517]"
                          >
                            Cancel
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          aria-label={`Delete goal ${g.name}`}
                          onClick={() => setConfirmDeleteGoalId(g.id)}
                          className="ml-0.5 rounded-full p-0.5 text-[#A39E93] transition-colors hover:text-[#E11D48]"
                        >
                          <TrashIcon className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Bottom-left: 24h Cool-Off Vault & Recent Calls */}
          <div className="khudse-card flex flex-col justify-between rounded-[26px] p-6 sm:p-7">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-lg font-semibold tracking-tight text-[#141517]">
                  {t.vault.vaultTitle}
                </h3>
                <span className="rounded-full bg-[#E8F3EE] px-3 py-1 font-mono text-xs font-medium tabular-nums text-[#1B4D3E]">
                  ₹{stats.totalSaved.toLocaleString("en-IN")} Saved
                </span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-[#57534E]">
                {t.vault.vaultDesc}
              </p>

              <div className="mt-4 inline-flex rounded-full border border-[#E6E3DC] bg-[#F2F0EA] p-0.5 text-xs font-medium">
                <button
                  type="button"
                  onClick={() => setVaultTab("vault")}
                  className={`rounded-full px-3 py-1 transition-all ${
                    vaultTab === "vault"
                      ? "bg-[#FCFBF9] text-[#141517] shadow-sm"
                      : "text-[#57534E] hover:text-[#141517]"
                  }`}
                >
                  Vault ({vaultItems.length})
                </button>
                <button
                  type="button"
                  onClick={() => setVaultTab("history")}
                  className={`rounded-full px-3 py-1 transition-all ${
                    vaultTab === "history"
                      ? "bg-[#FCFBF9] text-[#141517] shadow-sm"
                      : "text-[#57534E] hover:text-[#141517]"
                  }`}
                >
                  {t.vault.recentCalls} ({recentSessions.length})
                </button>
              </div>

              <div className="mt-4 space-y-2.5">
                {vaultTab === "vault" ? (
                  vaultItems.length === 0 ? (
                    <p className="py-6 text-center text-xs text-[#78716C]">
                      No items cooling off right now. Pause an order above to
                      save its ₹ value here.
                    </p>
                  ) : (
                    vaultItems.slice(0, 5).map((entry) => (
                      <div
                        key={entry.id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-[#E6E3DC]/80 bg-[#F6F5F1] px-3.5 py-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-medium text-[#141517]">
                            {entry.item}
                          </p>
                          <p className="font-mono tabular-nums text-[#57534E]">
                            ₹{entry.price.toLocaleString("en-IN")}
                          </p>
                        </div>
                        <span className="shrink-0 rounded-full bg-[#E8F3EE] px-2.5 py-1 font-mono text-[10px] font-medium tabular-nums text-[#1B4D3E]">
                          {formatRemainingTime(entry.vaultUntil)}
                        </span>
                      </div>
                    ))
                  )
                ) : recentSessions.length === 0 ? (
                  <p className="py-6 text-center text-xs text-[#78716C]">
                    No calls yet. Click Place Order in the playground to try one.
                  </p>
                ) : (
                  recentSessions.slice(0, 5).map((entry) => (
                    <div
                      key={entry.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-[#E6E3DC]/80 bg-[#F6F5F1] px-3.5 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium text-[#141517]">
                          {entry.item} (₹{entry.price.toLocaleString("en-IN")})
                        </p>
                        <p className="text-[#78716C] capitalize">
                          {entry.convictionScore}% ·{" "}
                          {formatCategory(entry.excuseCategory)}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-medium capitalize ${
                          entry.verdict === "vaulted"
                            ? "bg-[#E8F3EE] text-[#1B4D3E]"
                            : entry.verdict === "unlocked"
                              ? "bg-[#141517] text-[#FCFBF9]"
                              : "bg-[#EAE7DF] text-[#57534E]"
                        }`}
                      >
                        {entry.verdict.replace("_", " ")}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Bottom-right: UPI & Receipt Scanner (Sarvam Document AI) */}
          <div className="khudse-card flex flex-col justify-between rounded-[26px] p-6 sm:p-7">
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="space-y-1">
                  <span className="inline-flex items-center gap-1 rounded-full border border-[#E8DEC9] bg-[#FBF7EF] px-2.5 py-0.5 text-[10px] font-medium text-[#7C5B2C]">
                    <ReceiptIcon className="h-3 w-3" />
                    <span>{t.vault.receiptChip}</span>
                  </span>
                  <h3 className="text-lg font-semibold tracking-tight text-[#141517]">
                    {t.vault.receiptTitle}
                  </h3>
                </div>
                <ReceiptIcon className="h-4 w-4 shrink-0 text-[#78716C]" />
              </div>

              <ul className="space-y-1.5 text-xs text-[#57534E]">
                {[
                  t.vault.receiptBullet1,
                  t.vault.receiptBullet2,
                  t.vault.receiptBullet3,
                ].map((line) => (
                  <li key={line} className="flex items-start gap-2">
                    <CheckCircleIcon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#1B4D3E]" />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>

              <ReceiptScanDemo />

              <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-medium text-[#57534E]">
                <span className="rounded-full border border-[#E6E3DC] bg-[#F6F5F1] px-2.5 py-0.5 text-[#141517]">
                  {t.vault.receiptFlow1}
                </span>
                <span aria-hidden="true" className="text-[#A39E93]">
                  ›
                </span>
                <span className="rounded-full border border-[#E6E3DC] bg-[#F6F5F1] px-2.5 py-0.5 text-[#141517]">
                  {t.vault.receiptFlow2}
                </span>
                <span aria-hidden="true" className="text-[#A39E93]">
                  ›
                </span>
                <span className="rounded-full bg-[#141517] px-2.5 py-0.5 text-[#FCFBF9]">
                  {t.vault.receiptFlow3}
                </span>
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed px-4 py-5 text-center transition-colors ${
                  isDragging
                    ? "border-[#1B4D3E] bg-[#E8F3EE]"
                    : "border-[#D6D2C9] bg-[#F6F5F1] hover:border-[#1B4D3E]/60 hover:bg-[#F1EFE9]"
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,application/pdf"
                  disabled={scanning}
                  onChange={handleFileChange}
                  className="hidden"
                />
                <UploadIcon className="h-5 w-5 text-[#1B4D3E]" />
                <p className="mt-1.5 text-xs font-medium text-[#141517]">
                  {scanning ? t.vault.scanning : t.vault.dropPrompt}
                </p>
                <p className="mt-0.5 text-[11px] text-[#78716C]">
                  Sarvam Document AI · PNG, JPEG, PDF
                </p>
              </div>

              {receiptError && (
                <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                  {receiptError}
                </div>
              )}

              {topCategories.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {topCategories.map(([cat, amount]) => (
                    <span
                      key={cat}
                      className="rounded-full bg-[#F2F0EA] px-2.5 py-0.5 text-[10px] font-medium capitalize text-[#57534E]"
                    >
                      {formatCategory(cat)} ·{" "}
                      <span className="font-mono tabular-nums text-[#141517]">
                        ₹{amount.toLocaleString("en-IN")}
                      </span>
                    </span>
                  ))}
                </div>
              )}

              <div className="mt-4 space-y-2">
                {receipts.slice(0, 4).map((receipt) => (
                  <div
                    key={receipt.id}
                    className="flex items-center justify-between gap-2 border-b border-[#E6E3DC]/70 pb-2 text-xs last:border-b-0 last:pb-0"
                  >
                    <span className="truncate font-medium text-[#141517]">
                      {receipt.merchant}
                    </span>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="font-mono tabular-nums text-[#141517]">
                        ₹{receipt.amount.toLocaleString("en-IN")}
                      </span>
                      <button
                        type="button"
                        disabled={deletingId === receipt.id}
                        onClick={() => void handleDeleteReceipt(receipt.id)}
                        aria-label={`Delete ${receipt.merchant}`}
                        className="text-[#A39E93] transition-colors hover:text-[#E11D48] disabled:opacity-40"
                      >
                        <TrashIcon className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-5 flex items-center gap-2 border-t border-[#E6E3DC] pt-3.5 text-xs text-[#57534E]">
              <span className="h-2 w-2 rounded-full bg-[#1B4D3E]" />
              <span>
                {t.vault.last7Days} (
                <span className="font-mono font-medium tabular-nums text-[#141517]">
                  ₹{last7DaysTotal.toLocaleString("en-IN")}
                </span>
                ) factored into live calls
              </span>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

