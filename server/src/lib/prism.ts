import { isSarvamConfigured, sarvam } from "./sarvam";

export const MINDFUL_UNLOCK_THRESHOLD = 65;

export const STRICTNESS_THRESHOLDS: Record<number, number> = {
  1: MINDFUL_UNLOCK_THRESHOLD,
  2: MINDFUL_UNLOCK_THRESHOLD,
  3: MINDFUL_UNLOCK_THRESHOLD,
  4: MINDFUL_UNLOCK_THRESHOLD,
  5: MINDFUL_UNLOCK_THRESHOLD,
};

export const EXCUSE_TYPES = [
  "genuine_need",
  "stress_reward",
  "fomo_sale",
  "convenience_laziness",
  "social_pressure",
  "vague_excuse",
] as const;

export type ExcuseType = (typeof EXCUSE_TYPES)[number];

export interface AwarenessBreakdown {
  realWorldNeed: number;
  clearReasoning: number;
  consciousChoice: number;
  goalAndBudgetFit: number;
}

export interface PrismStateInput {
  item: string;
  price: number;
  goalName: string;
  goalRemaining: number;
  hasGoal: boolean;
  goalCompleted: boolean;
  strictnessLevel: number;
  turnNumber: number;
  latestExcuse: string;
  conversationSummary: string;
  recent7dSpendInr?: number;
  previousScore?: number;
  languageCode?: string;
}

export interface PrismEvaluation {
  convictionScore: number;
  isImpulseProbability: number;
  decidedToSkipProbability: number;
  genuineNeedProbability: number;
  excuseType: ExcuseType;
  excuseConfidence: number;
  threshold: number;
  inputTokens: number;
  breakdown: AwarenessBreakdown;
}

const EXCUSE_CRITERIA: Record<ExcuseType, string> = {
  genuine_need:
    "Essential, urgent, unavoidable, or a thoughtfully planned and conscious purchase",
  stress_reward:
    "Buying primarily to soothe stress, tiredness, or seek a quick emotional mood boost",
  fomo_sale:
    "Motivated mainly by urgency hype, discounts, scarcity, or fear of missing out",
  convenience_laziness:
    "Spending mainly to avoid minor effort, preparation, or waiting",
  social_pressure:
    "Buying mainly to fit in, impress others, or match peer trends",
  vague_excuse:
    "Unclear, off-topic, fleeting, or unconvincing justification that does not fit any other category",
};

export function getThresholdForStrictness(_level: number): number {
  return MINDFUL_UNLOCK_THRESHOLD;
}

function isExcuseType(value: string): value is ExcuseType {
  return (EXCUSE_TYPES as readonly string[]).includes(value);
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function readNoul(answers: Record<string, unknown>, field: string): number | null {
  const ans = answers[field];
  if (ans && typeof ans === "object") {
    const rec = ans as Record<string, unknown>;
    if (
      rec.type === "noul" &&
      typeof rec.noul === "number" &&
      Number.isFinite(rec.noul)
    ) {
      return clamp01(rec.noul);
    }
  }
  console.warn(`[Prism] missing/invalid noul field: ${field}`);
  return null;
}

export interface PrismScoreInput {
  realWorldNeed: number | null;
  clearReasoning: number | null;
  consciousChoice: number | null;
  goalAndBudgetFit: number | null;
  genuineNeedProbability: number;
  hasGoal: boolean;
  goalCompleted: boolean;
  languageCode?: string;
}

export interface PrismScoreResult {
  baseScore: number;
  needLift: number;
  convictionScore: number;
  breakdown: AwarenessBreakdown;
}

/**
 * Pure scoring helper matching evaluateWithPrism's exact weight re-normalization
 * and genuine-need lift math. Extracted for deterministic unit testing.
 */
export function computePrismScore(input: PrismScoreInput): PrismScoreResult {
  // Non-English calibration: Sarvam Prism probabilities tend to be slightly
  // more conservative on Indian languages than English.
  const isIndic = Boolean(input.languageCode) && input.languageCode !== "en-IN";
  const langScale = isIndic ? 1.12 : 1;
  const scalePct = (v: number): number =>
    Math.min(100, Math.round(v * 100 * langScale));

  const hasActiveUnfinishedGoal = input.hasGoal && !input.goalCompleted;

  // Re-normalize dynamically across valid fields only, and omit
  // goalAndBudgetFit when there is no active unfinished goal.
  const weightedEntries: Array<{ value: number; weight: number }> = [];
  if (input.realWorldNeed !== null) {
    weightedEntries.push({ value: scalePct(input.realWorldNeed), weight: 0.35 });
  }
  if (input.clearReasoning !== null) {
    weightedEntries.push({ value: scalePct(input.clearReasoning), weight: 0.3 });
  }
  if (input.consciousChoice !== null) {
    weightedEntries.push({ value: scalePct(input.consciousChoice), weight: 0.2 });
  }
  if (hasActiveUnfinishedGoal && input.goalAndBudgetFit !== null) {
    weightedEntries.push({ value: scalePct(input.goalAndBudgetFit), weight: 0.15 });
  }

  const totalWeight = weightedEntries.reduce((sum, e) => sum + e.weight, 0);
  const baseScore =
    totalWeight > 0
      ? Math.round(
          weightedEntries.reduce((sum, e) => sum + e.value * e.weight, 0) /
            totalWeight
        )
      : 0;

  const needPct = input.realWorldNeed !== null ? scalePct(input.realWorldNeed) : baseScore;
  const reasonPct =
    input.clearReasoning !== null ? scalePct(input.clearReasoning) : baseScore;
  const clarityPct =
    input.consciousChoice !== null ? scalePct(input.consciousChoice) : baseScore;
  const fitPct =
    input.goalAndBudgetFit !== null ? scalePct(input.goalAndBudgetFit) : baseScore;

  // Smooth genuine-need lift for main convictionScore only; keep 4 circles honest.
  const needRaw = input.realWorldNeed ?? 0;
  const reasonRaw = input.clearReasoning ?? 0;
  const needSignal = Math.max(
    clamp01(needRaw * langScale),
    clamp01(input.genuineNeedProbability * langScale)
  );
  const reasonScaled = clamp01(reasonRaw * langScale);
  let needLift = 0;
  if (needSignal >= 0.55 && reasonScaled >= 0.35) {
    needLift = Math.round(needSignal * 72 + reasonScaled * 24);
  }

  const convictionScore = Math.min(100, Math.max(baseScore, needLift));
  return {
    baseScore,
    needLift,
    convictionScore,
    breakdown: {
      realWorldNeed: needPct,
      clearReasoning: reasonPct,
      consciousChoice: clarityPct,
      goalAndBudgetFit: fitPct,
    },
  };
}

/**
 * Evaluates mindful purchase awareness using Sarvam Prism (/v2/systemone).
 * Uses 5 context-aware yes/no (noul) checks + 1 category choice in ONE call:
 *   - realWorldNeed (35 pts): essential or concrete real-life need/deadline
 *   - clearReasoning (30 pts): honest, specific personal reason for buying now
 *   - consciousChoice (20 pts): intentional choice vs blind impulse/FOMO
 *   - goalAndBudgetFit (15 pts, active unfinished goal only): fits priorities
 *   - decidedToSkip (verdict gate): explicitly committed to skipping now
 * Weights re-normalize across valid fields and skip goalAndBudgetFit when no
 * unfinished savings goal is active (preventing free points on impulse buys).
 */
export async function evaluateWithPrism(
  state: PrismStateInput
): Promise<PrismEvaluation | null> {
  if (!isSarvamConfigured()) {
    return null;
  }

  const threshold = getThresholdForStrictness(state.strictnessLevel);

  try {
    const response = await sarvam.decisions.create({
      model: "sarvam-prism",
      state: {
        item: state.item,
        price_inr: state.price,
        savings_goal: state.goalName,
        goal_remaining_inr: state.goalRemaining,
        has_savings_goal: state.hasGoal,
        savings_goal_completed: state.goalCompleted,
        turn_number: state.turnNumber,
        latest_user_message: state.latestExcuse,
        full_conversation: state.conversationSummary,
        previous_score: state.previousScore ?? 0,
        active_language: state.languageCode ?? "en-IN",
        ...(typeof state.recent7dSpendInr === "number"
          ? { recent_7d_logged_spend_inr: state.recent7dSpendInr }
          : {}),
      },
      questions: {
        realWorldNeed: {
          type: "noul",
          instructions:
            "Considering both what the item actually is (e.g., medicine, medical/health care, fruits, groceries, essentials, work/study necessities) AND the user's real-life situation across the conversation (e.g., an upcoming tournament/match/event tomorrow, replacing something broken, an unavoidable obligation), is this a genuinely important or practically needed purchase?",
          criteria: {
            true: "Item is a real essential (like medicine, basic food, health) OR solves a concrete, important real-life need/deadline the user explained (like a cricket bat needed for tomorrow's tournament).",
            false:
              "Purely optional want, luxury upgrade, boredom snack, sale hype, or no real practical need shown.",
          },
        },
        clearReasoning: {
          type: "noul",
          instructions:
            "Across the full conversation so far, has the user given an honest, clear, specific personal reason for buying this right now?",
          criteria: {
            true: "Clear, concrete, honest personal reason (essential need, specific upcoming event/use, planned purchase, or deliberate trade-off).",
            false: "Vague, empty, evasive, or purely craving/FOMO-based justification.",
          },
        },
        consciousChoice: {
          type: "noul",
          instructions:
            "Does the user sound grounded, honest, and intentional about this purchase rather than acting on blind impulse, boredom scrolling, or sale FOMO? NOTE: Needing something urgently for health, essentials, or an upcoming event counts as true, NOT impulse.",
          criteria: {
            true: "Intentional, honest, self-aware, or genuinely necessary urgency.",
            false:
              "Reactive craving, boredom scrolling, defensive dodging, or FOMO/sale-driven urge.",
          },
        },
        goalAndBudgetFit: {
          type: "noul",
          instructions:
            "Does this purchase make reasonable sense relative to its cost and their active savings goal/budget? Score true if the item is an essential need or fits reasonably with their priorities.",
          criteria: {
            true: "Reasonable fit for their budget/priorities, or genuine real-world essential.",
            false:
              "Clearly clashes with an active unfinished savings goal for a non-essential impulse buy.",
          },
        },
        decidedToSkip: {
          type: "noul",
          instructions:
            "Has the user explicitly and unambiguously decided to cancel, skip, or NOT buy this item right now?",
          criteria: {
            true: "Clear, firm commitment to skip/cancel/not buy now (not mere hesitation or 'maybe').",
            false:
              "Still wants to buy, explaining their reason, thinking out loud, or undecided.",
          },
        },
        excuseType: {
          type: "choice",
          instructions:
            "Which single category best describes the user's primary motivation in the full conversation?",
          criteria: EXCUSE_CRITERIA,
        },
      },
    });

    const answers = response.answers as Record<string, unknown>;
    const realWorldNeed = readNoul(answers, "realWorldNeed");
    const clearReasoning = readNoul(answers, "clearReasoning");
    const consciousChoice = readNoul(answers, "consciousChoice");
    const goalAndBudgetFit = readNoul(answers, "goalAndBudgetFit");
    const decidedToSkip = readNoul(answers, "decidedToSkip") ?? 0;

    if (
      realWorldNeed === null &&
      clearReasoning === null &&
      consciousChoice === null &&
      goalAndBudgetFit === null
    ) {
      console.warn("[Prism] all 4 core awareness fields were missing/invalid");
      return null;
    }

    let excuseType: ExcuseType = "vague_excuse";
    let excuseConfidence = 0;
    let genuineNeedProbability = 0;
    const rawExcuse = answers.excuseType;
    if (rawExcuse && typeof rawExcuse === "object") {
      const excRec = rawExcuse as Record<string, unknown>;
      if (excRec.type === "choice" && typeof excRec.choice === "string") {
        excuseType = isExcuseType(excRec.choice) ? excRec.choice : "vague_excuse";
        const probs =
          excRec.probabilities && typeof excRec.probabilities === "object"
            ? (excRec.probabilities as Record<string, unknown>)
            : null;
        const chosenProb = probs?.[excRec.choice];
        const genuineProb = probs?.genuine_need;
        excuseConfidence =
          typeof chosenProb === "number" && Number.isFinite(chosenProb)
            ? clamp01(chosenProb)
            : 0;
        genuineNeedProbability =
          typeof genuineProb === "number" && Number.isFinite(genuineProb)
            ? clamp01(genuineProb)
            : 0;
      } else {
        console.warn("[Prism] missing/invalid choice field: excuseType");
      }
    } else {
      console.warn("[Prism] missing/invalid choice field: excuseType");
    }

    const { baseScore, needLift, convictionScore, breakdown } =
      computePrismScore({
        realWorldNeed,
        clearReasoning,
        consciousChoice,
        goalAndBudgetFit,
        genuineNeedProbability,
        hasGoal: state.hasGoal,
        goalCompleted: state.goalCompleted,
        languageCode: state.languageCode,
      });
    const isImpulseProbability = Number(
      (1 - (consciousChoice ?? 0.5)).toFixed(3)
    );
    const skipProb = Number(decidedToSkip.toFixed(3));
    const inputTokens = response.usage?.input_tokens ?? 0;

    console.log("[Prism]", {
      turn: state.turnNumber,
      score: convictionScore,
      baseScore,
      needLift,
      excuseType,
      skipProb,
      genuineNeedProb: Number(genuineNeedProbability.toFixed(3)),
      inputTokens,
      breakdown,
    });

    return {
      convictionScore,
      isImpulseProbability,
      decidedToSkipProbability: skipProb,
      genuineNeedProbability: Number(genuineNeedProbability.toFixed(3)),
      excuseType,
      excuseConfidence: Number(excuseConfidence.toFixed(3)),
      threshold,
      inputTokens,
      breakdown,
    };
  } catch (err) {
    const details =
      err && typeof err === "object"
        ? {
            name: (err as { name?: unknown }).name,
            statusCode: (err as { statusCode?: unknown }).statusCode,
            message: (err as { message?: unknown }).message,
            body: (err as { body?: unknown }).body,
          }
        : { message: String(err) };
    console.error("[Prism] Sarvam Prism evaluation failed:", details);
    return null;
  }
}
