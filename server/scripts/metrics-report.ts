import "dotenv/config";
import mongoose from "mongoose";
import { computeMetricsSummary } from "../src/routes/metrics";

function fmtMs(value: number | null): string {
  return value === null ? "-" : `${value} ms`;
}

function fmtPct(value: number | null): string {
  return value === null ? "-" : `${value}%`;
}

async function main(): Promise<void> {
  const mongoUri = process.env.MONGODB_URI;
  if (!mongoUri) {
    console.error("MONGODB_URI is not set.");
    process.exitCode = 1;
    return;
  }

  await mongoose.connect(mongoUri);
  try {
    const s = await computeMetricsSummary();
    const lines = [
      `## KhudSe Live Metrics Report`,
      ``,
      `_Sample size: ${s.sampleSize} recent assistant turns · Generated: ${s.generatedAt}_`,
      ``,
      `### Voice Pipeline Latency`,
      ``,
      `| Stage | p50 (median) | p95 |`,
      `| --- | ---: | ---: |`,
      `| Total TTFA (\`vad.speech_end\` → first \`ai_audio\`) | ${fmtMs(s.latencyMs.totalTtfa.p50)} | ${fmtMs(s.latencyMs.totalTtfa.p95)} |`,
      `| STT Finalization (\`vad.speech_end\` → \`transcript.final\`) | ${fmtMs(s.latencyMs.sttFinal.p50)} | ${fmtMs(s.latencyMs.sttFinal.p95)} |`,
      `| Prism Scoring (\`sarvam-prism\`) | ${fmtMs(s.latencyMs.prism.p50)} | ${fmtMs(s.latencyMs.prism.p95)} |`,
      `| LLM TTFT (fetch → first visible delta) | ${fmtMs(s.latencyMs.llmTtft.p50)} | ${fmtMs(s.latencyMs.llmTtft.p95)} |`,
      `| TTS TTFB (WS text sent → first \`ai_audio\`) | ${fmtMs(s.latencyMs.ttsTtfb.p50)} | ${fmtMs(s.latencyMs.ttsTtfb.p95)} |`,
      `| Barge-In Cut (server-side \`vad.speech_start\` → \`interrupt\` dispatch) | ${fmtMs(s.latencyMs.bargeInCut.p50)} | ${fmtMs(s.latencyMs.bargeInCut.p95)} |`,
      ``,
      `### Reliability & AI Depth`,
      ``,
      `| Metric | Value |`,
      `| --- | ---: |`,
      `| Clean Turn Completion Rate | ${fmtPct(s.reliability.turnCompletionRatePct)} |`,
      `| Semantic Memory Recall Rate | ${fmtPct(s.reliability.memoryRecallRatePct)} |`,
      `| Languages Observed | ${s.reliability.languagesObserved.length > 0 ? s.reliability.languagesObserved.join(", ") : "-"} |`,
      ``,
      `### Product Impact`,
      ``,
      `| Metric | Value |`,
      `| --- | ---: |`,
      `| Total Calls | ${s.product.totalCalls} |`,
      `| Vaulted Calls | ${s.product.vaultedCalls} |`,
      `| Unlocked Calls | ${s.product.unlockedCalls} |`,
      `| Pause Rate (vaulted / decided) | ${fmtPct(s.product.pauseRatePct)} |`,
      `| Total Saved in Cool-Off Vault | ₹${s.product.totalSavedInr.toLocaleString("en-IN")} |`,
      `| Avg Turns per Call (all messages) | ${s.product.avgTurnsPerCall ?? "-"} |`,
      `| Receipts Scanned (Document AI) | ${s.product.receiptsScanned} |`,
    ];
    console.log(lines.join("\n"));
  } finally {
    await mongoose.disconnect();
  }
}

void main();

