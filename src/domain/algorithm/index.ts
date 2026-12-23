import type {
  AssessmentInput,
  EvaluateHealth,
  HealthIssue,
  HealthResult,
} from "../../shared/health";
import { assessmentInputSchema, HealthEvaluationError } from "../../shared/health";
import { calculateBmi, computeBmiExact } from "./bmi";
import { computeBmrExact } from "./bmr";
import { ALGORITHM_VERSION, CONSTANTS } from "./constants";
import { resolveStartDate, addUtcDays } from "./date";
import { calculateDailyIntake, isPlanFeasible } from "./intake";
import { roundHalfUp, toDecimal } from "./numeric";
import { buildCurve, calculateDurationDays, calculateEstimatedWeeklyRateKg, calculateWeightChangeKg } from "./plan";
import { collectPreconditionIssues } from "./rules";
import { computeTdeeExact } from "./tdee";

function validationError(): HealthEvaluationError {
  return new HealthEvaluationError([{ code: "VALIDATION_ERROR" }]);
}

// Run the same feasibility checks for draft readiness without generating a curve.
export function calculatePlan(answers: AssessmentInput) {
  const currentWeightKg = toDecimal(answers.currentWeightKg);
  const targetWeightKg = toDecimal(answers.targetWeightKg);
  const heightCm = toDecimal(answers.heightCm);
  const goal = answers.primaryGoal;

  // Step 1 (exact values feed the rules and category; rounded BMI is output only).
  const bmi = calculateBmi(currentWeightKg, heightCm);
  const targetBmiExact = computeBmiExact(targetWeightKg, heightCm);

  const preconditionIssues: HealthIssue[] = collectPreconditionIssues({
    goal,
    currentWeightKg,
    targetWeightKg,
    currentBmiExact: bmi.exact,
    targetBmiExact,
  });
  if (preconditionIssues.length > 0) {
    const [first, ...rest] = preconditionIssues;
    throw new HealthEvaluationError([first, ...rest]);
  }

  // Steps 2–3: BMR and TDEE both use exact intermediates; only outputs are rounded.
  const bmrExact = computeBmrExact({
    gender: answers.gender,
    ageYears: answers.age,
    heightCm,
    weightKg: currentWeightKg,
  });
  const bmrKcal = roundHalfUp(bmrExact, 0);
  const tdeeExact = computeTdeeExact(bmrExact, answers.activityLevel);
  const tdeeKcal = roundHalfUp(tdeeExact, 0);

  // Step 4: intake/adjustment uses the rounded TDEE so stored fields reproduce dailyKcal.
  const intake = calculateDailyIntake({
    goal,
    gender: answers.gender,
    tdeeKcal,
  });

  let durationDays: number | null = null;

  // Steps 5–6: lose/gain only; maintain returns null duration/date and a single curve point.
  if (goal !== "maintain_weight") {
    if (!isPlanFeasible(goal, intake.dailyAdjustmentKcal)) {
      throw new HealthEvaluationError([
        { code: "PLAN_INFEASIBLE", details: { dailyAdjustmentKcal: intake.dailyAdjustmentKcal } },
      ]);
    }

    durationDays = calculateDurationDays(targetWeightKg.minus(currentWeightKg), intake.dailyAdjustmentKcal);
    if (durationDays > CONSTANTS.maxDurationDays) {
      throw new HealthEvaluationError([
        {
          code: "TARGET_DURATION_EXCEEDED",
          details: { estimatedDays: durationDays, maxDays: CONSTANTS.maxDurationDays },
        },
      ]);
    }
  }

  return { currentWeightKg, targetWeightKg, bmi, bmrKcal, tdeeKcal, intake, durationDays };
}

/**
 * Pure `health-eval@1.0.0` evaluator.
 * Time is injected through submittedAt; this function never reads the clock or external state.
 */
export const evaluateHealth: EvaluateHealth = (
  input: AssessmentInput,
  submittedAt: Date,
): HealthResult => {
  const parsed = assessmentInputSchema.safeParse(input);
  if (!parsed.success) throw validationError();

  const startDate = resolveStartDate(submittedAt);
  const answers = parsed.data;
  const { currentWeightKg, targetWeightKg, bmi, bmrKcal, tdeeKcal, intake, durationDays } = calculatePlan(answers);
  const targetDate = durationDays === null ? null : addUtcDays(startDate, durationDays);
  const curve = buildCurve({
    currentWeightKg,
    targetWeightKg,
    durationDays,
    dailyAdjustmentKcal: intake.dailyAdjustmentKcal,
    startDate,
  });

  return {
    algorithmVersion: ALGORITHM_VERSION,
    bmi: bmi.rounded,
    bmiCategory: bmi.category,
    bmrKcal,
    tdeeKcal,
    dailyKcal: intake.dailyKcal,
    dailyAdjustmentKcal: intake.dailyAdjustmentKcal,
    estimatedWeeklyRateKg: calculateEstimatedWeeklyRateKg(intake.dailyAdjustmentKcal),
    weightChangeKg: calculateWeightChangeKg(currentWeightKg, targetWeightKg),
    durationDays,
    targetDate,
    curve,
  };
};
