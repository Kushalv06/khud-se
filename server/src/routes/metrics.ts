import { Router, type Request, type Response } from "express";
import mongoose from "mongoose";
import { DebateSession } from "../models/DebateSession";
import { SpendLog } from "../models/SpendLog";
import { TurnMetric } from "../models/TurnMetric";

export const metricsRouter = Router();

const CACHE_TTL_MS = 30_000;
const METRIC_SAMPLE_LIMIT = 500;

export interface PercentilePair {
  p50: number | null;
  p95: number | null;
}

export interface MetricsSummary {
  sampleSize: number;
  latencyMs: {
    totalTtfa: PercentilePair;
    sttFinal: PercentilePair;
    prism: PercentilePair;
    llmTtft: PercentilePair;
    ttsTtfb: PercentilePair;
    /** Server-side vad.speech_start -> interrupt dispatch latency (excludes browser fade-out / RTT). */
    bargeInCut: PercentilePair;
  };
  reliability: {
    turnCompletionRatePct: number | null;
    memoryRecallRatePct: number | null;
    languagesObserved: string[];
  };
  product: {
    totalCalls: number;
    totalSavedInr: number;
    vaultedCalls: number;
    unlockedCalls: number;
    pauseRatePct: number | null;
    avgTurnsPerCall: number | null;
    receiptsScanned: number;
  };
  generatedAt: string;
}

let cachedSummary: MetricsSummary | null = null;
let cachedAt = 0;

export function percentile(sortedValues: number[], p: number): number | null {
  if (sortedValues.length === 0) {
    return null;
  }
  if (sortedValues.length === 1) {
    return Math.round(sortedValues[0]);
  }
  const rank = (p / 100) * (sortedValues.length - 1);
  const lower = Math.floor(rank);
  const upper = Math.ceil(rank);
  const weight = rank - lower;
  const interpolated =
    sortedValues[lower] * (1 - weight) + sortedValues[upper] * weight;
  return Math.round(interpolated);
}

function pairFromValues(values: Array<number | null | undefined>): PercentilePair {
  const cleaned = values
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0)
    .sort((a, b) => a - b);
  return {
    p50: percentile(cleaned, 50),
    p95: percentile(cleaned, 95),
  };
}

export async function computeMetricsSummary(): Promise<MetricsSummary> {
  const [recentMetrics, sessionStats, sessionLanguages, receiptsScanned] =
    await Promise.all([
      TurnMetric.find({})
        .sort({ createdAt: -1 })
        .limit(METRIC_SAMPLE_LIMIT)
        .select(
          "sttMs prismMs llmTtftMs ttsTtfbMs totalTtfaMs bargeInCutMs memoryRecalled succeeded languageCode"
        )
        .lean(),
      DebateSession.aggregate<{
        _id: string;
        count: number;
        totalPrice: number;
        totalTurns: number;
      }>([
        {
          $group: {
            _id: "$verdict",
            count: { $sum: 1 },
            totalPrice: { $sum: "$price" },
            totalTurns: { $sum: { $size: { $ifNull: ["$turns", []] } } },
          },
        },
      ]),
      DebateSession.distinct("languageCode"),
      SpendLog.countDocuments({ source: "document_ai" }),
    ]);

  const sampleSize = recentMetrics.length;
  const succeededCount = recentMetrics.filter((m) => m.succeeded !== false).length;
  const recalledCount = recentMetrics.filter((m) => Boolean(m.memoryRecalled)).length;

  const langSet = new Set<string>();
  for (const m of recentMetrics) {
    if (typeof m.languageCode === "string" && m.languageCode.trim().length > 0) {
      langSet.add(m.languageCode.trim());
    }
  }
  for (const lang of sessionLanguages) {
    if (typeof lang === "string" && lang.trim().length > 0) {
      langSet.add(lang.trim());
    }
  }

  let totalCalls = 0;
  let vaultedCalls = 0;
  let unlockedCalls = 0;
  let totalSavedInr = 0;
  let totalTurns = 0;

  for (const row of sessionStats) {
    totalCalls += row.count;
    totalTurns += row.totalTurns;
    if (row._id === "vaulted") {
      vaultedCalls = row.count;
      totalSavedInr = Math.round(row.totalPrice);
    } else if (row._id === "unlocked") {
      unlockedCalls = row.count;
    }
  }

  const decidedCalls = vaultedCalls + unlockedCalls;

  return {
    sampleSize,
    latencyMs: {
      totalTtfa: pairFromValues(recentMetrics.map((m) => m.totalTtfaMs)),
      sttFinal: pairFromValues(recentMetrics.map((m) => m.sttMs)),
      prism: pairFromValues(recentMetrics.map((m) => m.prismMs)),
      llmTtft: pairFromValues(recentMetrics.map((m) => m.llmTtftMs)),
      ttsTtfb: pairFromValues(recentMetrics.map((m) => m.ttsTtfbMs)),
      bargeInCut: pairFromValues(recentMetrics.map((m) => m.bargeInCutMs)),
    },
    reliability: {
      turnCompletionRatePct:
        sampleSize > 0
          ? Number(((succeededCount / sampleSize) * 100).toFixed(1))
          : null,
      memoryRecallRatePct:
        sampleSize > 0
          ? Number(((recalledCount / sampleSize) * 100).toFixed(1))
          : null,
      languagesObserved: Array.from(langSet).sort(),
    },
    product: {
      totalCalls,
      totalSavedInr,
      vaultedCalls,
      unlockedCalls,
      pauseRatePct:
        decidedCalls > 0
          ? Number(((vaultedCalls / decidedCalls) * 100).toFixed(1))
          : null,
      avgTurnsPerCall:
        totalCalls > 0 ? Number((totalTurns / totalCalls).toFixed(1)) : null,
      receiptsScanned,
    },
    generatedAt: new Date().toISOString(),
  };
}

metricsRouter.get("/summary", async (_req: Request, res: Response): Promise<void> => {
  if (mongoose.connection.readyState !== 1) {
    res.status(503).json({ error: "Database disconnected" });
    return;
  }

  const now = Date.now();
  if (cachedSummary && now - cachedAt < CACHE_TTL_MS) {
    res.status(200).json(cachedSummary);
    return;
  }

  try {
    const summary = await computeMetricsSummary();
    cachedSummary = summary;
    cachedAt = now;
    res.status(200).json(summary);
  } catch (err) {
    console.error("Metrics summary error:", err);
    res.status(500).json({ error: "Failed to compute metrics summary" });
  }
});

