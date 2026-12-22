import type Decimal from "decimal.js";
import type { AssessmentInput } from "../../shared/health";
import { CONSTANTS } from "./constants";
import type { Gender } from "./bmr";
import { roundToNearest10, toDecimal } from "./numeric";

type Goal = AssessmentInput["primaryGoal"];

export interface DailyIntakeResult {
  dailyKcal: number;
  dailyAdjustmentKcal: number;
}

export interface DailyIntakeInput {
  goal: Goal;
  gender: Gender;
  tdeeKcal: number;
}

function maxDecimal(left: Decimal, right: Decimal): Decimal {
  return left.gte(right) ? left : right;
}

/**
 * Step 4: recommended daily intake and its signed difference from rounded TDEE.
 * Intake uses the already-rounded tdeeKcal so persisted fields reproduce dailyKcal.
 */
export function calculateDailyIntake(input: DailyIntakeInput): DailyIntakeResult {
  const tdee = toDecimal(input.tdeeKcal);
  const minimum = toDecimal(CONSTANTS.minDailyKcal[input.gender]);

  let dailyKcal: Decimal;
  if (input.goal === "maintain_weight") {
    dailyKcal = maxDecimal(tdee, minimum);
  } else {
    const factor = toDecimal(1).plus(toDecimal(CONSTANTS.adjustmentRate[input.goal]));
    dailyKcal = roundToNearest10(maxDecimal(tdee.times(factor), minimum));
  }

  return {
    dailyKcal: dailyKcal.toNumber(),
    dailyAdjustmentKcal: dailyKcal.minus(tdee).toNumber(),
  };
}

/** R5: after the intake floor, a lose/gain plan must still have a usable deficit/surplus. */
export function isPlanFeasible(goal: Goal, dailyAdjustmentKcal: number): boolean {
  const minimum = toDecimal(CONSTANTS.minEffectiveAdjustmentKcal);
  if (goal === "lose_weight") {
    return toDecimal(dailyAdjustmentKcal).lte(minimum.negated());
  }
  if (goal === "gain_weight") {
    return toDecimal(dailyAdjustmentKcal).gte(minimum);
  }
  return true;
}
