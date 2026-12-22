import type { AssessmentInput } from "../../src/shared/health";
import { HealthEvaluationError } from "../../src/shared/health";

/** 算例 A 的基准输入：女，32 岁，170 cm，65 -> 60 kg，moderate，lose_weight。 */
export const EXAMPLE_A_INPUT = {
  primaryGoal: "lose_weight",
  gender: "female",
  age: 32,
  heightCm: 170,
  currentWeightKg: 65,
  targetWeightKg: 60,
  activityLevel: "moderate",
} satisfies AssessmentInput;

export const EXAMPLE_A_SUBMITTED_AT = new Date("2026-12-22T08:00:00Z");
export const EXAMPLE_A_START_DATE = "2026-12-22";

export function withInput(overrides: Partial<AssessmentInput>): AssessmentInput {
  return { ...EXAMPLE_A_INPUT, ...overrides };
}

export function captureHealthError(action: () => unknown): HealthEvaluationError {
  try {
    action();
  } catch (error) {
    if (error instanceof HealthEvaluationError) return error;
    throw error;
  }
  throw new Error("Expected HealthEvaluationError to be thrown");
}
