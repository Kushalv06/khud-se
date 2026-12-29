import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from "react";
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
import { scrollToSection } from "./Navbar";
import {
  ArrowRightIcon,
  CheckCircleIcon,
  MicIcon,
  ReceiptIcon,
  SparklesIcon,
  TrashIcon,
  UploadIcon,
} from "./Icons";

interface VaultBentoSectionProps {
  token: string | null;
  user: UserProfile | null;
  goals: GoalItem[];
  activeGoal: GoalItem | null;
  stats: GoalStats;
  vaultItems: DebateSessionItem[];
  recentSessions: DebateSessionItem[];
  onGoalsUpdated: (overrideToken?: string) => Promise<void>;
  onEnsureSession: () => Promise<string>;
  onReDebateVaultItem?: (payload: { item: string; price: number }) => void;
  isCallActive?: boolean;
}

const SCAN_STAGE_MESSAGES = [
  "Uploading receipt to Sarvam Document AI...",
  "Reading merchant name and ₹ amount...",
  "Logging into your 7-day call memory...",
] as const;

const VAULT_EMPTY_STEPS = [
  {
    num: "01",
    title: "Pause at checkout",
    desc: "Hit Buy Now on any supported store or in the Playground above.",
  },
  {
    num: "02",
    title: "Hold for 24 hours",
    desc: "Unsure purchases rest here automatically so late-night urges cool off.",
  },
  {
    num: "03",
    title: "Build toward your goal",
    desc: "Every paused order credits straight into your active savings bar.",
  },
] as const;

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
  onEnsureSession,
  onReDebateVaultItem,
  isCallActive = false,
}: VaultBentoSectionProps) {
  const { t } = useI18n();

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
  const [dictateTranscript, setDictateTranscript] = useState<string | null>(
    null
  );
  const [dictateWarning, setDictateWarning] = useState<string | null>(null);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const workletRef = useRef<AudioWorkletNode | null>(null);
  const silentGainRef = useRef<GainNode | null>(null);
  const chunksRef = useRef<Int16Array[]>([]);
  const sampleRateRef = useRef(16000);

  const [vaultTab, setVaultTab] = useState<"vault" | "history">("vault");

  const [receipts, setReceipts] = useState<ReceiptItem[]>([]);
  const [last7DaysTotal, setLast7DaysTotal] = useState(0);
  const [byCategory, setByCategory] = useState<
    Partial<Record<SpendCategory, number>>
  >({});
  const [scanning, setScanning] = useState(false);
  const [scanPreviewUrl, setScanPreviewUrl] = useState<string | null>(null);
  const [scanStageIdx, setScanStageIdx] = useState(0);
  const [scanSuccessMsg, setScanSuccessMsg] = useState<string | null>(null);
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

  useEffect(() => {
    if (!scanning) {
      setScanStageIdx(0);
      return;
    }
    const timer = window.setInterval(() => {
      setScanStageIdx((prev) => (prev + 1) % SCAN_STAGE_MESSAGES.length);
    }, 1800);
    return () => window.clearInterval(timer);
  }, [scanning]);

  useEffect(() => {
    if (!scanSuccessMsg) return;
    const timer = window.setTimeout(() => setScanSuccessMsg(null), 4500);
    return () => window.clearTimeout(timer);
  }, [scanSuccessMsg]);

  useEffect(() => {
    return () => {
      if (scanPreviewUrl) URL.revokeObjectURL(scanPreviewUrl);
    };
  }, [scanPreviewUrl]);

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
      if (!token) {
        await onEnsureSession();
      }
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
    if (!isDictating) return;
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

      const activeToken = token ?? (await onEnsureSession());
      const normalized = trimAndNormalizePcm16(chunks, sr);
      const wavBlob = encodeWavFromPcm16(normalized.chunks, sr);
      const res = await dictateGoal(activeToken, wavBlob, user?.defaultLang);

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
    const target = Number(goalTarget);
    if (!goalName.trim() || !Number.isFinite(target) || target < 1) {
      setGoalError("Enter a goal name and a target of at least ₹1.");
      return;
    }

    setSavingGoal(true);
    setGoalError(null);
    try {
      const activeToken = token ?? (await onEnsureSession());
      await createGoal(activeToken, {
        name: goalName.trim(),
        targetAmount: target,
        isActive: true,
      });
      setGoalName("");
      setGoalTarget("");
      setShowManualForm(false);
      setDictateTranscript(null);
      await onGoalsUpdated(activeToken);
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
    setScanning(true);
    setReceiptError(null);
    setScanSuccessMsg(null);
    if (file.type.startsWith("image/")) {
      const localPreview = URL.createObjectURL(file);
      setScanPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return localPreview;
      });
    } else {
      setScanPreviewUrl(null);
    }

    try {
      const activeToken = token ?? (await onEnsureSession());
      const scanned = await scanReceipt(activeToken, file);
      await refreshReceipts(activeToken);
      setScanSuccessMsg(
        `Scanned: ${scanned.receipt.merchant} · ₹${scanned.receipt.amount.toLocaleString("en-IN")} added to 7-day memory`
      );
      if (fileInputRef.current) fileInputRef.current.value = "";
    } catch (err) {
      setReceiptError(getErrorMessage(err));
    } finally {
      setScanning(false);
      setScanPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
    }
  }

  async function handleTrySampleReceipt() {
    if (scanning) return;
    setReceiptError(null);
    try {
      const response = await fetch("/sample-upi-receipt.png");
      if (!response.ok) {
        throw new Error("Sample receipt asset not found.");
      }
      const blob = await response.blob();
      const file = new File([blob], "sample-upi-receipt.png", {
        type: "image/png",
      });
      await processReceiptFile(file);
    } catch (err) {
      setReceiptError(getErrorMessage(err));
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
    <section id="vault" className="py-16 sm:py-24">
      <div className="mx-auto max-w-6xl px-4 sm:px-8">
        <Reveal className="mx-auto max-w-2xl text-center">
          <h2 className="font-serif text-[2.2rem] font-normal leading-[1.08] tracking-[-0.025em] text-[var(--text-primary)] sm:text-5xl">
            {t.vault.title}
          </h2>
          <p className="mt-3 text-sm text-[var(--text-muted)] sm:text-base">
            {t.vault.subtitle}
          </p>
        </Reveal>

        <Reveal delay={0.08} className="mt-8 grid gap-5 sm:mt-10 lg:grid-cols-2">
          {/* Top wide card: Active Goal + Sarvam Dictate */}
          <div className="khudse-card min-w-0 rounded-[24px] p-5 sm:rounded-[26px] sm:p-8 lg:col-span-2">
            <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-center">
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-[var(--text-faint)]">
                  {t.vault.activeGoalLabel}
                </p>
                <div className="flex flex-wrap items-center gap-2.5">
                  <h3 className="text-xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-2xl">
                    {activeGoal ? activeGoal.name : t.vault.noGoal}
                  </h3>
                  {activeGoal &&
                    activeGoal.savedAmount >= activeGoal.targetAmount && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-[#10B981]/30 bg-[#E8F3EE] px-2.5 py-0.5 text-[11px] font-semibold text-[#165B46] dark:bg-[#10B981]/12 dark:text-[#34D399]">
                        <CheckCircleIcon className="h-3 w-3" />
                        <span>Goal Reached</span>
                      </span>
                    )}
                  {activeGoal &&
                    token &&
                    (confirmDeleteGoalId === activeGoal.id ? (
                      <span className="inline-flex items-center gap-2 rounded-full border border-rose-300 bg-rose-50 px-3 py-1 text-xs font-medium text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-200">
                        <span>Delete goal?</span>
                        <button
                          type="button"
                          disabled={deletingGoalId === activeGoal.id}
                          onClick={() => void handleDeleteGoal(activeGoal.id)}
                          className="font-semibold text-rose-700 underline underline-offset-2 hover:text-rose-900 disabled:opacity-50 dark:text-rose-300"
                        >
                          {deletingGoalId === activeGoal.id
                            ? "Deleting..."
                            : "Confirm"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteGoalId(null)}
                          className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                        >
                          Cancel
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        aria-label="Delete active goal"
                        onClick={() => setConfirmDeleteGoalId(activeGoal.id)}
                        className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-1 text-xs font-medium text-[var(--text-muted)] transition-colors hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 dark:hover:border-rose-500/40 dark:hover:bg-rose-500/15 dark:hover:text-rose-300"
                      >
                        <TrashIcon className="h-3.5 w-3.5" />
                        <span>Delete</span>
                      </button>
                    ))}
                </div>
                {activeGoal ? (
                  <p className="text-sm text-[var(--text-muted)]">
                    <span className="font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                      ₹{activeGoal.savedAmount.toLocaleString("en-IN")} of ₹
                      {activeGoal.targetAmount.toLocaleString("en-IN")}
                    </span>{" "}
                    <span className="text-[var(--text-faint)]">
                      · {progressPercent}% achieved
                    </span>
                  </p>
                ) : (
                  <p className="text-sm text-[var(--text-muted)]">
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
                    className="inline-flex items-center gap-2 rounded-full bg-[#0F1412] px-5 py-2.5 text-sm font-medium text-[#F3F6F4] transition-colors hover:bg-[#165B46] disabled:opacity-60 dark:bg-[#F3F6F4] dark:text-[#09090B] dark:hover:bg-[#34D399]"
                  >
                    <MicIcon className="h-4 w-4" />
                    <span>
                      {dictateLoading ? "Parsing goal..." : t.vault.speakGoal}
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
                <div className="flex items-center gap-3 text-[11px] text-[var(--text-faint)]">
                  <span>Sarvam Dictate · 22 Languages</span>
                  <button
                    type="button"
                    onClick={() => setShowManualForm((v) => !v)}
                    className="font-medium text-[#165B46] underline underline-offset-4 hover:text-[#104535] dark:text-[#34D399]"
                  >
                    {showManualForm ? "Hide" : t.vault.typeInstead}
                  </button>
                </div>
              </div>
            </div>

            {activeGoal && (
              <div className="mt-5 h-2.5 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                <div
                  className="h-full origin-left rounded-full bg-[#10B981] transition-transform duration-500"
                  style={{ transform: `scaleX(${progressRatio})` }}
                />
              </div>
            )}

            {(dictateTranscript || dictateWarning || goalError) && (
              <div className="mt-4 space-y-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-4 py-2.5 text-xs">
                {dictateTranscript && (
                  <p className="text-[var(--text-primary)]">
                    <span className="font-semibold text-[#165B46] dark:text-[#34D399]">
                      Heard:
                    </span>{" "}
                    {dictateTranscript}
                  </p>
                )}
                {dictateWarning && (
                  <p className="text-[#0284C7] dark:text-[#38BDF8]">
                    {dictateWarning}
                  </p>
                )}
                {goalError && (
                  <p className="text-rose-700 dark:text-rose-300">{goalError}</p>
                )}
              </div>
            )}

            {showManualForm && (
              <form
                onSubmit={handleSaveGoal}
                className="mt-4 grid gap-3 border-t border-[var(--border-subtle)] pt-4 sm:grid-cols-[1fr_160px_auto]"
              >
                <input
                  type="text"
                  value={goalName}
                  onChange={(e) => setGoalName(e.target.value)}
                  placeholder="Japan Trip, Emergency Fund..."
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3.5 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-faint)] focus:border-[#10B981] focus:outline-none"
                />
                <input
                  type="number"
                  min={1}
                  value={goalTarget}
                  onChange={(e) => setGoalTarget(e.target.value)}
                  placeholder="Target ₹"
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3.5 py-2 font-mono text-sm tabular-nums text-[var(--text-primary)] placeholder:text-[var(--text-faint)] focus:border-[#10B981] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={savingGoal}
                  className="rounded-full bg-[#10B981] px-5 py-2 text-sm font-semibold text-[#04241B] hover:bg-[#34D399] disabled:opacity-60"
                >
                  {savingGoal ? "Saving..." : "Save Goal"}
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
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition-colors ${
                        g.isActive
                          ? "border-[#10B981]/35 bg-[#E8F3EE] font-medium text-[#165B46] dark:bg-[#10B981]/12 dark:text-[#34D399]"
                          : "border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-muted)]"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => void handleActivateGoal(g.id)}
                        className={
                          g.isActive ? "" : "hover:text-[var(--text-primary)]"
                        }
                      >
                        {g.name} · ₹{g.savedAmount.toLocaleString("en-IN")}/₹
                        {g.targetAmount.toLocaleString("en-IN")}
                        {reached ? " · Reached" : ""}
                      </button>
                      {isConfirming ? (
                        <span className="ml-1 inline-flex items-center gap-1 border-l border-rose-300 pl-1.5 text-[11px]">
                          <span className="text-rose-700 dark:text-rose-300">
                            Delete?
                          </span>
                          <button
                            type="button"
                            disabled={deletingGoalId === g.id}
                            onClick={() => void handleDeleteGoal(g.id)}
                            className="font-semibold text-rose-700 underline underline-offset-2 hover:text-rose-900 disabled:opacity-50 dark:text-rose-300"
                          >
                            {deletingGoalId === g.id ? "..." : "Confirm"}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteGoalId(null)}
                            className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                          >
                            Cancel
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          aria-label={`Delete goal ${g.name}`}
                          onClick={() => setConfirmDeleteGoalId(g.id)}
                          className="ml-0.5 rounded-full bg-black/5 p-1 text-[var(--text-muted)] transition-colors hover:bg-rose-100 hover:text-[#E11D48] dark:bg-white/10 dark:hover:bg-rose-500/20 dark:hover:text-rose-300"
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
          <div className="khudse-card flex min-w-0 flex-col justify-between rounded-[24px] p-5 sm:rounded-[26px] sm:p-7">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-lg font-semibold tracking-tight text-[var(--text-primary)]">
                  {t.vault.vaultTitle}
                </h3>
                <span className="rounded-full border border-[#10B981]/30 bg-[#E8F3EE] px-3 py-1 font-mono text-xs font-medium tabular-nums text-[#165B46] dark:bg-[#10B981]/12 dark:text-[#34D399]">
                  ₹{stats.totalSaved.toLocaleString("en-IN")} Paused
                </span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-muted)]">
                {t.vault.vaultDesc}
              </p>

              <div className="mt-4 inline-flex rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-0.5 text-xs font-medium">
                <button
                  type="button"
                  onClick={() => setVaultTab("vault")}
                  className={`rounded-full px-3 py-1 transition-all ${
                    vaultTab === "vault"
                      ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm"
                      : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  Vault ({vaultItems.length})
                </button>
                <button
                  type="button"
                  onClick={() => setVaultTab("history")}
                  className={`rounded-full px-3 py-1 transition-all ${
                    vaultTab === "history"
                      ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm"
                      : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {t.vault.recentCalls} ({recentSessions.length})
                </button>
              </div>

              <div className="mt-4 space-y-2.5">
                {vaultTab === "vault" ? (
                  vaultItems.length === 0 ? (
                    <div className="space-y-3 rounded-2xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-4 sm:p-5">
                      <p className="text-xs font-semibold text-[var(--text-primary)]">
                        How your 24h Cool-Off Vault works
                      </p>
                      <div className="space-y-2.5">
                        {VAULT_EMPTY_STEPS.map((step) => (
                          <div
                            key={step.num}
                            className="flex items-start gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3"
                          >
                            <span className="mt-0.5 shrink-0 rounded-md bg-[#E8F3EE] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#165B46] dark:bg-[#10B981]/15 dark:text-[#34D399]">
                              {step.num}
                            </span>
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-[var(--text-primary)]">
                                {step.title}
                              </p>
                              <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--text-muted)]">
                                {step.desc}
                              </p>
                            </div>
                          </div>
                        ))}
                      </div>
                      <a
                        href="#playground"
                        onClick={(e) => {
                          e.preventDefault();
                          scrollToSection("playground");
                        }}
                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-2 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[#10B981] hover:text-[#165B46] dark:hover:text-[#34D399]"
                      >
                        <span>Try a live pause in Playground</span>
                        <ArrowRightIcon className="h-3.5 w-3.5" />
                      </a>
                    </div>
                  ) : (
                    vaultItems.slice(0, 5).map((entry) => (
                      <div
                        key={entry.id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3.5 py-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-medium text-[var(--text-primary)]">
                            {entry.item}
                          </p>
                          <p className="font-mono tabular-nums text-[var(--text-muted)]">
                            ₹{entry.price.toLocaleString("en-IN")}
                          </p>
                        </div>
                        <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                          <span className="rounded-full border border-[#10B981]/30 bg-[#E8F3EE] px-2.5 py-1 font-mono text-[10px] font-medium tabular-nums text-[#165B46] dark:bg-[#10B981]/12 dark:text-[#34D399]">
                            {formatRemainingTime(entry.vaultUntil)}
                          </span>
                          {onReDebateVaultItem && (
                            <button
                              type="button"
                              disabled={isCallActive}
                              onClick={() =>
                                onReDebateVaultItem({
                                  item: entry.item,
                                  price: entry.price,
                                })
                              }
                              className="rounded-full bg-[#0F1412] px-2.5 py-1 text-[10.5px] font-semibold text-[#F3F6F4] transition-colors hover:bg-[#165B46] disabled:opacity-50 dark:bg-[#34D399] dark:text-[#090C0B] dark:hover:bg-[#6EE7B7]"
                            >
                              Talk Again
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )
                ) : recentSessions.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-4 py-10 text-center text-xs text-[var(--text-muted)]">
                    No calls yet. Click Place Order in the playground to try
                    one.
                  </div>
                ) : (
                  recentSessions.slice(0, 5).map((entry) => (
                    <div
                      key={entry.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3.5 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium text-[var(--text-primary)]">
                          {entry.item} (₹{entry.price.toLocaleString("en-IN")})
                        </p>
                        <p className="capitalize text-[var(--text-faint)]">
                          {entry.convictionScore}% ·{" "}
                          {formatCategory(entry.excuseCategory)}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-medium capitalize ${
                          entry.verdict === "vaulted"
                            ? "bg-[#E8F3EE] text-[#165B46] dark:bg-[#10B981]/12 dark:text-[#34D399]"
                            : entry.verdict === "unlocked"
                              ? "bg-[#0F1412] text-[#F3F6F4] dark:bg-[#F3F6F4] dark:text-[#09090B]"
                              : "bg-[var(--bg-surface)] text-[var(--text-muted)]"
                        }`}
                      >
                        {entry.verdict.replace("_", " ")}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="mt-5 flex items-center justify-between border-t border-[var(--border-subtle)] pt-3.5 text-xs text-[var(--text-muted)]">
              <span>{stats.totalCalls} calls logged</span>
              <span className="font-mono tabular-nums">
                {stats.vaultedCount} paused · {stats.unlockedCount} unlocked
              </span>
            </div>
          </div>

          {/* Bottom-right: UPI & Receipt Scanner (Sarvam Document AI) */}
          <div className="khudse-card flex min-w-0 flex-col justify-between rounded-[24px] p-5 sm:rounded-[26px] sm:p-7">
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="space-y-1">
                  <p className="inline-flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#0284C7] dark:text-[#38BDF8]">
                    <ReceiptIcon className="h-3 w-3" />
                    <span>{t.vault.receiptChip}</span>
                  </p>
                  <h3 className="text-lg font-semibold tracking-tight text-[var(--text-primary)]">
                    {t.vault.receiptTitle}
                  </h3>
                </div>
                <ReceiptIcon className="h-4 w-4 shrink-0 text-[var(--text-faint)]" />
              </div>

              <ul className="space-y-1.5 text-xs text-[var(--text-muted)]">
                {[
                  t.vault.receiptBullet1,
                  t.vault.receiptBullet2,
                  t.vault.receiptBullet3,
                ].map((line) => (
                  <li key={line} className="flex items-start gap-2">
                    <CheckCircleIcon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#10B981]" />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>

              <ReceiptScanDemo />

              {/* Upload dropzone with live scanning overlay */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                onClick={() => {
                  if (!scanning) fileInputRef.current?.click();
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (!scanning && (e.key === "Enter" || e.key === " ")) {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                className={`relative overflow-hidden rounded-2xl border border-dashed px-4 py-5 text-center transition-colors ${
                  scanning
                    ? "cursor-wait border-[#10B981] bg-[#E8F3EE]/70 dark:bg-[#10B981]/10"
                    : isDragging
                      ? "cursor-pointer border-[#10B981] bg-[#E8F3EE] dark:bg-[#10B981]/12"
                      : "cursor-pointer border-[var(--border-strong)] bg-[var(--bg-subtle)] hover:border-[#10B981]"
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

                {scanning ? (
                  <div className="relative flex flex-col items-center justify-center gap-2.5 py-1">
                    <div className="relative h-14 w-12 overflow-hidden rounded-lg border border-[#10B981]/50 bg-white shadow-sm">
                      {scanPreviewUrl ? (
                        <img
                          src={scanPreviewUrl}
                          alt="Receipt scanning"
                          className="h-full w-full object-cover opacity-85"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center bg-[#E8F3EE]">
                          <ReceiptIcon className="h-5 w-5 text-[#165B46]" />
                        </div>
                      )}
                      <span className="animate-scan-sweep pointer-events-none absolute inset-x-0 h-0.5 bg-[#10B981] shadow-[0_0_10px_#34D399]" />
                    </div>
                    <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#165B46] dark:text-[#34D399]">
                      <span className="h-3.5 w-3.5 rounded-full border-2 border-current border-t-transparent animate-spin" />
                      <span>{SCAN_STAGE_MESSAGES[scanStageIdx]}</span>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center">
                    <UploadIcon className="h-5 w-5 text-[#165B46] dark:text-[#34D399]" />
                    <p className="mt-1.5 text-xs font-medium text-[var(--text-primary)]">
                      {t.vault.dropPrompt}
                    </p>
                    <p className="mt-0.5 text-[11px] text-[var(--text-faint)]">
                      Sarvam Document AI · PNG, JPEG, PDF
                    </p>
                  </div>
                )}
              </div>

              {/* 1-Click Demo UPI Receipt Button */}
              <button
                type="button"
                disabled={scanning}
                onClick={() => void handleTrySampleReceipt()}
                className="inline-flex w-full items-center justify-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[#10B981] hover:bg-[#E8F3EE]/60 hover:text-[#165B46] disabled:opacity-50 dark:hover:bg-[#10B981]/12 dark:hover:text-[#34D399]"
              >
                <SparklesIcon className="h-3.5 w-3.5 text-[#165B46] dark:text-[#34D399]" />
                <span>Try Sample super.money Receipt (₹480)</span>
              </button>

              {scanSuccessMsg && (
                <div className="flex items-center gap-2 rounded-xl border border-[#10B981]/30 bg-[#E8F3EE] px-3 py-2 text-xs font-medium text-[#104535] animate-caption-rise dark:bg-[#10B981]/12 dark:text-[#A7F3D0]">
                  <CheckCircleIcon className="h-4 w-4 shrink-0 text-[#10B981]" />
                  <span>{scanSuccessMsg}</span>
                </div>
              )}

              {receiptError && (
                <div className="rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200">
                  {receiptError}
                </div>
              )}

              {topCategories.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {topCategories.map(([cat, amount]) => (
                    <span
                      key={cat}
                      className="rounded-full bg-[var(--bg-subtle)] px-2.5 py-0.5 text-[10px] font-medium capitalize text-[var(--text-muted)]"
                    >
                      {formatCategory(cat)} ·{" "}
                      <span className="font-mono tabular-nums text-[var(--text-primary)]">
                        ₹{amount.toLocaleString("en-IN")}
                      </span>
                    </span>
                  ))}
                </div>
              )}

              <div className="space-y-2">
                {receipts.slice(0, 4).map((receipt) => (
                  <div
                    key={receipt.id}
                    className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-2 text-xs last:border-b-0 last:pb-0"
                  >
                    <span className="truncate font-medium text-[var(--text-primary)]">
                      {receipt.merchant}
                    </span>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="font-mono tabular-nums text-[var(--text-primary)]">
                        ₹{receipt.amount.toLocaleString("en-IN")}
                      </span>
                      <button
                        type="button"
                        disabled={deletingId === receipt.id}
                        onClick={() => void handleDeleteReceipt(receipt.id)}
                        aria-label={`Delete ${receipt.merchant}`}
                        className="text-[var(--text-faint)] transition-colors hover:text-[#E11D48] disabled:opacity-40"
                      >
                        <TrashIcon className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-5 flex items-center gap-2 border-t border-[var(--border-subtle)] pt-3.5 text-xs text-[var(--text-muted)]">
              <span className="h-2 w-2 rounded-full bg-[#10B981]" />
              <span>
                {t.vault.last7Days} (
                <span className="font-mono font-medium tabular-nums text-[var(--text-primary)]">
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
