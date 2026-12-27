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
  goalAware: number;
  thoughtfulPause: number;
  clearReasoning: number;
  notDismissive: number;
}

export interface PrismStateInput {
  item: string;
  price: number;
  goalName: string;
  goalRemaining: number;
  strictnessLevel: number;
  turnNumber: number;
  latestExcuse: string;
  conversationSummary: string;
  recent7dSpendInr?: number;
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

/**
 * Evaluates mindful purchase awareness using Sarvam Prism (/v2/systemone).
 * Uses 5 transparent yes/no (noul) checks + 1 category choice in ONE call:
 *   - goalAware (30 pts): acknowledged their goal or cost trade-off
 *   - thoughtfulPause (30 pts): calm, reflective tone rather than reactive urge
 *   - clearReasoning (25 pts): articulated an honest, clear personal reason
 *   - notDismissive (15 pts): genuinely engaged instead of brushing off the reminder
 *   - decidedToSkip (verdict gate): explicitly chose to skip/postpone & save money
 * Never passes generation params (temperature, max_tokens, stream, images).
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
        turn_number: state.turnNumber,
        latest_user_message: state.latestExcuse,
        full_conversation: state.conversationSummary,
        ...(typeof state.recent7dSpendInr === "number"
          ? { recent_7d_logged_spend_inr: state.recent7dSpendInr }
          : {}),
      },
      questions: {
        goalAware: {
          type: "noul",
          instructions:
            "Across the full conversation so far, has the user acknowledged their savings goal, their budget, or the real cost trade-off of this purchase (even if they still consciously choose to buy it)?",
          criteria: {
            true: "User shows awareness of the money, goal impact, priority, or trade-off involved",
            false: "User ignores the cost and goal impact completely or brushes past it",
          },
        },
        thoughtfulPause: {
          type: "noul",
          instructions:
            "Across the full conversation so far, does the user sound like they actually paused and thought calmly about their choice rather than acting on a rushed or reactive impulse?",
          criteria: {
            true: "Calm, honest, self-aware, and deliberate decision-making",
            false: "Rushed, defensive, purely craving-driven, or reacting without thinking",
          },
        },
        clearReasoning: {
          type: "noul",
          instructions:
            "Across the full conversation so far, has the user given a clear, specific, honest personal reason for why this purchase makes sense for them right now?",
          criteria: {
            true: "Clear, specific personal reason (need, planned choice, meaningful occasion, or deliberate trade-off)",
            false: "Vague, empty, or missing reason such as just wanting it or not thinking about it",
          },
        },
        notDismissive: {
          type: "noul",
          instructions:
            "Is the user engaging sincerely with the reminder instead of trying to dismiss, dodge, or skip the check-in?",
          criteria: {
            true: "Engages honestly and responds directly to the reflection prompt",
            false: "Brushes off the reminder, gives a low-effort dodge, or refuses to reflect",
          },
        },
        decidedToSkip: {
          type: "noul",
          instructions:
            "Has the user explicitly decided to skip, cancel, or postpone buying this item to save their money?",
          criteria: {
            true: "User commits to skipping, cancelling, waiting, not buying now, or saving the money toward their goal instead",
            false: "User still wants to buy it, is undecided, or has not committed to skipping it",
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

    const a = response.answers;
    const goalAwareA = a.goalAware;
    const thoughtfulA = a.thoughtfulPause;
    const clearReasonA = a.clearReasoning;
    const notDismissiveA = a.notDismissive;
    const decidedToSkipA = a.decidedToSkip;
    const excuseAnswer = a.excuseType;

    if (
      !goalAwareA ||
      goalAwareA.type !== "noul" ||
      !thoughtfulA ||
      thoughtfulA.type !== "noul" ||
      !clearReasonA ||
      clearReasonA.type !== "noul" ||
      !notDismissiveA ||
      notDismissiveA.type !== "noul" ||
      !decidedToSkipA ||
      decidedToSkipA.type !== "noul" ||
      !excuseAnswer ||
      excuseAnswer.type !== "choice"
    ) {
      return null;
    }

    const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
    const goalAware = clamp01(goalAwareA.noul);
    const thoughtfulPause = clamp01(thoughtfulA.noul);
    const clearReasoning = clamp01(clearReasonA.noul);
    const notDismissive = clamp01(notDismissiveA.noul);
    const decidedToSkip = clamp01(decidedToSkipA.noul);

    const excuseType: ExcuseType = isExcuseType(excuseAnswer.choice)
      ? excuseAnswer.choice
      : "vague_excuse";
    const excuseConfidence = excuseAnswer.probabilities[excuseAnswer.choice] ?? 0;
    const genuineNeedProbability = clamp01(
      excuseAnswer.probabilities.genuine_need ?? 0
    );

    // Fair, universal 0-100 mindful awareness score (zero hardcoded keywords).
    // Clear honest reasoning gets slightly more weight than reciting the savings goal.
    const baseScore = Math.round(
      goalAware * 25 +
        thoughtfulPause * 25 +
        clearReasoning * 30 +
        notDismissive * 20
    );

    // If Prism itself judges the reason as a sincere, genuine real-world need
    // (across any domain), do not punish the user for not reciting their goal name.
    const genuineNeedLift =
      genuineNeedProbability >= 0.6 && notDismissive >= 0.45
        ? Math.round(genuineNeedProbability * 78 + notDismissive * 20)
        : 0;
    const convictionScore = Math.min(100, Math.max(baseScore, genuineNeedLift));

    return {
      convictionScore,
      isImpulseProbability: Number((1 - thoughtfulPause).toFixed(3)),
      decidedToSkipProbability: Number(decidedToSkip.toFixed(3)),
      genuineNeedProbability: Number(genuineNeedProbability.toFixed(3)),
      excuseType,
      excuseConfidence: Number(excuseConfidence.toFixed(3)),
      threshold,
      inputTokens: response.usage?.input_tokens ?? 0,
      breakdown: {
        goalAware: Math.round(goalAware * 100),
        thoughtfulPause: Math.round(thoughtfulPause * 100),
        clearReasoning: Math.round(clearReasoning * 100),
        notDismissive: Math.round(notDismissive * 100),
      },
    };
  } catch (err) {
    console.error("Sarvam Prism evaluation failed:", err);
    return null;
  }
}
