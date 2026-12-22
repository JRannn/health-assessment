export { ALGORITHM_VERSION } from "../../shared/health";

export const CONSTANTS = {
  bmi: { underweightBelow: 18.5, overweightFrom: 25, obeseFrom: 30 },
  activityFactor: {
    sedentary: 1.2,
    light: 1.375,
    moderate: 1.55,
    active: 1.725,
    very_active: 1.9,
  },
  adjustmentRate: { lose_weight: -0.15, maintain_weight: 0, gain_weight: 0.1 },
  minDailyKcal: { female: 1200, male: 1500 },
  kcalPerKg: 7700,
  minEffectiveAdjustmentKcal: 50,
  targetBmiRange: { min: 18.5, max: 40 },
  minWeightChangeKg: 0.5,
  maintainToleranceKg: 0,
  maxDurationDays: 728,
} as const;
