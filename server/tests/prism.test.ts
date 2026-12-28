import test from "node:test";
import assert from "node:assert/strict";
import { computePrismScore } from "../src/lib/prism";

test("genuine essential like medicine scores high via genuine-need lift", () => {
  const result = computePrismScore({
    realWorldNeed: 0.9,
    clearReasoning: 0.8,
    consciousChoice: 0.85,
    goalAndBudgetFit: 0.9,
    genuineNeedProbability: 0.92,
    hasGoal: true,
    goalCompleted: false,
    languageCode: "en-IN",
  });
  assert.ok(result.convictionScore >= 85);
  assert.equal(result.breakdown.realWorldNeed, 90);
});

test("no-goal user does not receive free 15 points on an impulse buy", () => {
  const withNoGoal = computePrismScore({
    realWorldNeed: 0.1,
    clearReasoning: 0.1,
    consciousChoice: 0.1,
    goalAndBudgetFit: 1.0,
    genuineNeedProbability: 0.05,
    hasGoal: false,
    goalCompleted: false,
    languageCode: "en-IN",
  });
  assert.equal(withNoGoal.baseScore, 10);
  assert.equal(withNoGoal.convictionScore, 10);
});

test("completed goal also excludes goalAndBudgetFit from baseScore", () => {
  const result = computePrismScore({
    realWorldNeed: 0.2,
    clearReasoning: 0.2,
    consciousChoice: 0.2,
    goalAndBudgetFit: 1.0,
    genuineNeedProbability: 0.0,
    hasGoal: true,
    goalCompleted: true,
    languageCode: "en-IN",
  });
  assert.equal(result.baseScore, 20);
});

test("missing/null Prism field re-normalizes weights instead of scoring as 0", () => {
  const result = computePrismScore({
    realWorldNeed: 0.8,
    clearReasoning: null,
    consciousChoice: 0.8,
    goalAndBudgetFit: 0.8,
    genuineNeedProbability: 0.2,
    hasGoal: true,
    goalCompleted: false,
    languageCode: "en-IN",
  });
  assert.equal(result.baseScore, 80);
  assert.equal(result.breakdown.clearReasoning, 80);
});

