import { useCallback, useEffect, useState } from "react";
import {
  fetchMetricsSummary,
  type LatencyPercentiles,
  type MetricsSummaryResponse,
} from "../lib/api";
import { VOICE_LANGUAGE_OPTIONS } from "../lib/languages";
import { Reveal } from "./MotionPrimitives";
import { ActivityIcon, RefreshIcon } from "./Icons";

interface BenchmarksSectionProps {
  initialMetrics?: MetricsSummaryResponse | null;
  onMetricsLoaded?: (metrics: MetricsSummaryResponse) => void;
}

function formatMs(val: number | null | undefined): string {
  if (typeof val !== "number" || !Number.isFinite(val)) return "N/A";
  if (val >= 1000) return `${(val / 1000).toFixed(2)}s`;
  return `${Math.round(val)}ms`;
}

function formatPct(val: number | null | undefined): string {
  if (typeof val !== "number" || !Number.isFinite(val)) return "N/A";
  return `${val.toFixed(1)}%`;
}

const LANGUAGE_LABEL_BY_CODE = new Map<string, string>(
  VOICE_LANGUAGE_OPTIONS.map((opt) => [
    opt.code,
    opt.label.replace(/\s*\(India\)$/, ""),
  ])
);

function formatLanguageChip(code: string): string {
  const normalized = code === "or-IN" ? "od-IN" : code;
  const label = LANGUAGE_LABEL_BY_CODE.get(normalized);
  return label ? `${label} · ${code}` : code;
}

export function BenchmarksSection({
  initialMetrics = null,
  onMetricsLoaded,
}: BenchmarksSectionProps) {
  const [metrics, setMetrics] = useState<MetricsSummaryResponse | null>(
    initialMetrics
  );
  const [loading, setLoading] = useState(!initialMetrics);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadMetrics = useCallback(
    async (manual: boolean) => {
      if (manual) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const data = await fetchMetricsSummary();
        setMetrics(data);
        onMetricsLoaded?.(data);
      } catch {
        setError("Live telemetry server is waking up. Tap refresh in a moment.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [onMetricsLoaded]
  );

  useEffect(() => {
    if (initialMetrics) {
      setMetrics(initialMetrics);
      setLoading(false);
      return;
    }
    void loadMetrics(false);
  }, [initialMetrics, loadMetrics]);

  const rows: Array<{
    label: string;
    detail: string;
    stat: LatencyPercentiles | undefined;
    scaleMaxMs: number;
    accent: "emerald" | "cyan";
  }> = [
    {
      label: "Total Time-to-First-Audio (TTFA)",
      detail: "End of user speech to first AI audio packet",
      stat: metrics?.latencyMs.totalTtfa,
      scaleMaxMs: 3200,
      accent: "emerald",
    },
    {
      label: "STT Finalization",
      detail: "Saaras v4 realtime VAD speech_end to transcript.final",
      stat: metrics?.latencyMs.sttFinal,
      scaleMaxMs: 1200,
      accent: "cyan",
    },
    {
      label: "Prism Awareness Evaluation",
      detail: "Sarvam Prism 4-pillar scoring round-trip",
      stat: metrics?.latencyMs.prism,
      scaleMaxMs: 1800,
      accent: "emerald",
    },
    {
      label: "LLM First Token (TTFT)",
      detail: "Sarvam 105B streaming chat first delta",
      stat: metrics?.latencyMs.llmTtft,
      scaleMaxMs: 1500,
      accent: "cyan",
    },
    {
      label: "TTS First Audio (TTFB)",
      detail: "Bulbul v4 Flash / Clone WS first linear16 chunk",
      stat: metrics?.latencyMs.ttsTtfb,
      scaleMaxMs: 900,
      accent: "emerald",
    },
    {
      label: "Server Barge-In Dispatch",
      detail: "Server vad.speech_start to interrupt signal",
      stat: metrics?.latencyMs.bargeInCut,
      scaleMaxMs: 50,
      accent: "cyan",
    },
  ];

  const hasSamples = Boolean(metrics && metrics.sampleSize > 0);
  const recallPct = metrics?.reliability.memoryRecallRatePct;
  const hasRecallHits =
    typeof recallPct === "number" && Number.isFinite(recallPct) && recallPct > 0;

  return (
    <section id="benchmarks" className="py-16 sm:py-24">
      <div className="mx-auto max-w-6xl px-4 sm:px-8">
        <Reveal className="flex flex-col items-center justify-between gap-4 text-center sm:flex-row sm:items-end sm:text-left">
          <div className="max-w-2xl space-y-2.5">
            <p className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#165B46] dark:text-[#34D399]">
              <ActivityIcon className="h-3.5 w-3.5" />
              <span>Live Production Telemetry</span>
            </p>
            <h2 className="font-serif text-[2.2rem] font-normal leading-[1.08] tracking-[-0.025em] text-[var(--text-primary)] sm:text-5xl">
              Measured, not guessed.
            </h2>
            <p className="text-sm leading-relaxed text-[var(--text-muted)]">
              Real p50 median and p95 tail timings computed directly from live
              MongoDB turn logs. Zero synthetic benchmarks.
            </p>
          </div>

          <button
            type="button"
            disabled={refreshing || loading}
            onClick={() => void loadMetrics(true)}
            className="inline-flex items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2 text-xs font-medium text-[var(--text-primary)] khudse-pill-shadow transition-colors hover:bg-[var(--bg-subtle)] disabled:opacity-60"
          >
            <RefreshIcon
              className={`h-3.5 w-3.5 ${
                refreshing
                  ? "animate-spin text-[#165B46] dark:text-[#34D399]"
                  : ""
              }`}
            />
            <span>{refreshing ? "Refreshing..." : "Refresh Live Stats"}</span>
          </button>
        </Reveal>

        <Reveal
          delay={0.08}
          className="mt-8 grid gap-5 sm:mt-10 lg:grid-cols-[1.25fr_0.95fr]"
        >
          {/* Left Panel: Parallel Pipeline Strip + Live Latency Bars */}
          <div className="khudse-card min-w-0 rounded-[24px] p-5 sm:rounded-[26px] sm:p-7">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-4">
              <div>
                <h3 className="text-base font-semibold tracking-tight text-[var(--text-primary)]">
                  Voice Pipeline Latency
                </h3>
                <p className="text-xs text-[var(--text-muted)]">
                  Latest{" "}
                  <span className="font-mono font-medium tabular-nums text-[var(--text-primary)]">
                    {metrics?.sampleSize ?? 0}
                  </span>{" "}
                  recent turns (live MongoDB telemetry)
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#10B981]/30 bg-[#E8F3EE] px-2.5 py-1 font-mono text-[10.5px] font-medium text-[#165B46] dark:bg-[#10B981]/12 dark:text-[#34D399]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />
                <span>p50 / p95</span>
              </span>
            </div>

            {/* Compact Parallel Execution Architecture Strip */}
            {hasSamples && (
              <div className="mt-4 grid grid-cols-3 gap-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3 text-center">
                <div className="space-y-0.5">
                  <p className="text-[10px] font-medium uppercase tracking-wider text-[var(--text-faint)]">
                    1. Saaras STT
                  </p>
                  <p className="font-mono text-xs font-semibold tabular-nums text-[#0284C7] dark:text-[#38BDF8]">
                    {formatMs(metrics?.latencyMs.sttFinal.p50)}
                  </p>
                </div>
                <div className="space-y-0.5 border-x border-[var(--border-subtle)] px-1">
                  <p className="text-[10px] font-medium uppercase tracking-wider text-[var(--text-faint)]">
                    2. Prism || 105B
                  </p>
                  <p className="font-mono text-[11px] font-semibold tabular-nums text-[#165B46] dark:text-[#34D399] sm:text-xs">
                    {formatMs(metrics?.latencyMs.prism.p50)} /{" "}
                    {formatMs(metrics?.latencyMs.llmTtft.p50)}
                  </p>
                </div>
                <div className="space-y-0.5">
                  <p className="text-[10px] font-medium uppercase tracking-wider text-[var(--text-faint)]">
                    3. Bulbul TTS
                  </p>
                  <p className="font-mono text-xs font-semibold tabular-nums text-[var(--text-primary)]">
                    {formatMs(metrics?.latencyMs.ttsTtfb.p50)}
                  </p>
                </div>
              </div>
            )}

            {error ? (
              <div className="mt-6 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-5 text-center text-xs text-[var(--text-muted)]">
                {error}
              </div>
            ) : loading ? (
              <div className="mt-6 space-y-4">
                {Array.from({ length: 5 }).map((_, i) => (
                  <div key={i} className="space-y-2 animate-pulse">
                    <div className="h-3 w-44 rounded bg-[var(--bg-subtle)]" />
                    <div className="h-2 w-full rounded-full bg-[var(--bg-subtle)]" />
                  </div>
                ))}
              </div>
            ) : !hasSamples ? (
              <div className="mt-6 rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-subtle)] p-6 text-center">
                <p className="text-sm font-medium text-[var(--text-primary)]">
                  Waiting for first live turns on this server
                </p>
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  Place a test order in the Playground above and talk for 2 to 3
                  turns, then hit Refresh Live Stats to see real p50 and p95
                  timings populate automatically.
                </p>
              </div>
            ) : (
              <div className="mt-5 space-y-4">
                {rows.map((row) => {
                  const p50 = row.stat?.p50 ?? null;
                  const p95 = row.stat?.p95 ?? null;
                  const p50Width =
                    p50 !== null
                      ? Math.max(4, Math.min(100, (p50 / row.scaleMaxMs) * 100))
                      : 0;
                  const p95Width =
                    p95 !== null
                      ? Math.max(4, Math.min(100, (p95 / row.scaleMaxMs) * 100))
                      : 0;

                  return (
                    <div key={row.label} className="space-y-1.5">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                            {row.label}
                          </p>
                          <p className="truncate text-[11px] text-[var(--text-faint)]">
                            {row.detail}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2 font-mono text-xs tabular-nums">
                          <span
                            className={
                              row.accent === "emerald"
                                ? "font-semibold text-[#165B46] dark:text-[#34D399]"
                                : "font-semibold text-[#0284C7] dark:text-[#38BDF8]"
                            }
                          >
                            p50 {formatMs(p50)}
                          </span>
                          <span className="rounded-md bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10.5px] text-[var(--text-muted)]">
                            p95 {formatMs(p95)}
                          </span>
                        </div>
                      </div>

                      <div className="relative h-2 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                        {p95 !== null && (
                          <div
                            className={`absolute inset-y-0 left-0 rounded-full opacity-25 ${
                              row.accent === "emerald"
                                ? "bg-[#10B981]"
                                : "bg-[#0284C7]"
                            }`}
                            style={{ width: `${p95Width}%` }}
                          />
                        )}
                        {p50 !== null && (
                          <div
                            className={`absolute inset-y-0 left-0 rounded-full ${
                              row.accent === "emerald"
                                ? "bg-[#165B46] dark:bg-[#34D399]"
                                : "bg-[#0284C7] dark:bg-[#38BDF8]"
                            }`}
                            style={{ width: `${p50Width}%` }}
                          />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right Panel: Reliability & Product Impact */}
          <div className="flex min-w-0 flex-col justify-between gap-4">
            <div className="grid grid-cols-2 gap-3 sm:gap-4">
              <div className="khudse-card rounded-[20px] p-4 sm:rounded-[22px] sm:p-5">
                <p className="text-[11px] font-medium text-[var(--text-muted)]">
                  Turn Completion
                </p>
                <p className="mt-2 font-mono text-xl font-semibold tabular-nums text-[#165B46] dark:text-[#34D399] sm:text-2xl">
                  {formatPct(metrics?.reliability.turnCompletionRatePct)}
                </p>
                <p className="mt-1 text-[11px] text-[var(--text-faint)]">
                  Clean WS turns without error
                </p>
              </div>

              <div className="khudse-card rounded-[20px] p-4 sm:rounded-[22px] sm:p-5">
                <p className="text-[11px] font-medium text-[var(--text-muted)]">
                  Checkout Value Paused
                </p>
                <p className="mt-2 font-mono text-xl font-semibold tabular-nums text-[var(--text-primary)] sm:text-2xl">
                  ₹{(metrics?.product.totalSavedInr ?? 0).toLocaleString("en-IN")}
                </p>
                <p className="mt-1 text-[11px] text-[var(--text-faint)]">
                  Held in vault · {metrics?.product.totalCalls ?? 0} total calls
                </p>
              </div>

              <div className="khudse-card rounded-[20px] p-4 sm:rounded-[22px] sm:p-5">
                <p className="text-[11px] font-medium text-[var(--text-muted)]">
                  Cool-Off Pause Rate
                </p>
                <p className="mt-2 font-mono text-xl font-semibold tabular-nums text-[#0284C7] dark:text-[#38BDF8] sm:text-2xl">
                  {formatPct(metrics?.product.pauseRatePct)}
                </p>
                <p className="mt-1 text-[11px] text-[var(--text-faint)]">
                  Avg{" "}
                  {metrics?.product.avgTurnsPerCall != null
                    ? `${metrics.product.avgTurnsPerCall.toFixed(1)} turns/call`
                    : "N/A"}
                </p>
              </div>

              <div className="khudse-card rounded-[20px] p-4 sm:rounded-[22px] sm:p-5">
                <p className="text-[11px] font-medium text-[var(--text-muted)]">
                  Bills & Memory
                </p>
                <p className="mt-2 font-mono text-xl font-semibold tabular-nums text-[var(--text-primary)] sm:text-2xl">
                  {metrics?.product.receiptsScanned ?? 0}
                </p>
                <p className="mt-1 text-[11px] text-[var(--text-faint)]">
                  {hasRecallHits
                    ? `Bills scanned · ${formatPct(recallPct)} recall`
                    : "Bills scanned · Vector memory active"}
                </p>
              </div>
            </div>

            <div className="khudse-card rounded-[20px] p-4 sm:rounded-[22px] sm:p-5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[var(--text-primary)]">
                  Languages Observed Live
                </p>
                <span className="font-mono text-[10.5px] text-[var(--text-faint)]">
                  /api/metrics/summary
                </span>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {metrics && metrics.reliability.languagesObserved.length > 0 ? (
                  metrics.reliability.languagesObserved.map((code) => (
                    <span
                      key={code}
                      className="rounded-full border border-[#10B981]/30 bg-[#E8F3EE] px-2.5 py-0.5 font-mono text-[11px] font-medium text-[#165B46] dark:bg-[#10B981]/12 dark:text-[#34D399]"
                    >
                      {formatLanguageChip(code)}
                    </span>
                  ))
                ) : (
                  <span className="text-xs text-[var(--text-faint)]">
                    Auto-populated as multilingual calls run
                  </span>
                )}
              </div>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
