import type { AssessmentInput } from "./questionnaire";
export { assessmentInputSchema, type AssessmentInput } from "./questionnaire";

export const ALGORITHM_VERSION = "health-eval@1.0.0" as const;
export type BmiCategory = "underweight" | "normal" | "overweight" | "obese";
export interface CurvePoint {
  dayOffset: number;
  date: string; // UTC YYYY-MM-DD
  weightKg: number;
}

export interface HealthResult {
  algorithmVersion: typeof ALGORITHM_VERSION;
  bmi: number;
  bmiCategory: BmiCategory;
  bmrKcal: number;
  tdeeKcal: number;
  dailyKcal: number;
  dailyAdjustmentKcal: number;
  estimatedWeeklyRateKg: number;
  weightChangeKg: number;
  durationDays: number | null;
  targetDate: string | null; // UTC YYYY-MM-DD
  curve: CurvePoint[];
}

export type EvaluateHealth = (input: AssessmentInput, submittedAt: Date) => HealthResult;

export type HealthErrorCode =
  | "VALIDATION_ERROR"
  | "GOAL_WEIGHT_CONFLICT"
  | "TARGET_BMI_OUT_OF_RANGE"
  | "GOAL_INCOMPATIBLE_WITH_BMI"
  | "PLAN_INFEASIBLE"
  | "TARGET_DURATION_EXCEEDED";

export interface HealthIssue {
  code: HealthErrorCode;
  details?: Record<string, unknown>;
}

export class HealthEvaluationError extends Error {
  readonly code: HealthErrorCode;
  constructor(public readonly issues: [HealthIssue, ...HealthIssue[]]) {
    super(issues[0].code);
    this.name = "HealthEvaluationError";
    this.code = issues[0].code;
  }
}
