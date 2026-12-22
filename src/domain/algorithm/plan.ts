import type Decimal from "decimal.js";
import type { CurvePoint } from "../../shared/health";
import { CONSTANTS } from "./constants";
import { addUtcDays } from "./date";
import { roundHalfUp, toDecimal } from "./numeric";

export function calculateDurationDays(weightChangeKg: Decimal, dailyAdjustmentKcal: number): number {
  const totalKcal = weightChangeKg.abs().times(CONSTANTS.kcalPerKg);
  const adjustment = toDecimal(dailyAdjustmentKcal).abs();
  return totalKcal.div(adjustment).ceil().toNumber();
}

export function calculateEstimatedWeeklyRateKg(dailyAdjustmentKcal: number): number {
  const weekly = toDecimal(dailyAdjustmentKcal)
    .abs()
    .times(7)
    .div(CONSTANTS.kcalPerKg);
  return roundHalfUp(weekly, 2);
}

export function calculateWeightChangeKg(currentWeightKg: Decimal, targetWeightKg: Decimal): number {
  return roundHalfUp(targetWeightKg.minus(currentWeightKg), 1);
}

export interface CurveInput {
  currentWeightKg: Decimal;
  targetWeightKg: Decimal;
  durationDays: number | null;
  dailyAdjustmentKcal: number;
  startDate: string;
}

/**
 * Step 6: weekly linear points plus an exact target endpoint.
 * Maintain weight (durationDays === null) returns a single starting point.
 */
export function buildCurve(input: CurveInput): CurvePoint[] {
  const curve: CurvePoint[] = [
    {
      dayOffset: 0,
      date: input.startDate,
      weightKg: roundHalfUp(input.currentWeightKg, 2),
    },
  ];

  if (input.durationDays === null) {
    return curve;
  }

  const difference = input.targetWeightKg.minus(input.currentWeightKg);
  const sign = difference.isNegative() ? -1 : 1;
  const absDifference = difference.abs();
  const ratePerDay = toDecimal(input.dailyAdjustmentKcal).abs().div(CONSTANTS.kcalPerKg);

  for (let day = 7; day < input.durationDays; day += 7) {
    const travelled = ratePerDay.times(day);
    const capped = travelled.gt(absDifference) ? absDifference : travelled;
    const weight = input.currentWeightKg.plus(toDecimal(sign).times(capped));
    curve.push({
      dayOffset: day,
      date: addUtcDays(input.startDate, day),
      weightKg: roundHalfUp(weight, 2),
    });
  }

  curve.push({
    dayOffset: input.durationDays,
    date: addUtcDays(input.startDate, input.durationDays),
    weightKg: roundHalfUp(input.targetWeightKg, 2),
  });

  return curve;
}
