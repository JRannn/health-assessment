import type Decimal from "decimal.js";
import type { BmiCategory } from "../../shared/health";
import { CONSTANTS } from "./constants";
import { roundHalfUp, toDecimal } from "./numeric";

export function computeBmiExact(weightKg: Decimal, heightCm: Decimal): Decimal {
  const heightM = heightCm.div(100);
  return weightKg.div(heightM.times(heightM));
}

export function classifyBmi(bmiExact: Decimal): BmiCategory {
  if (bmiExact.lt(toDecimal(CONSTANTS.bmi.underweightBelow))) return "underweight";
  if (bmiExact.lt(toDecimal(CONSTANTS.bmi.overweightFrom))) return "normal";
  if (bmiExact.lt(toDecimal(CONSTANTS.bmi.obeseFrom))) return "overweight";
  return "obese";
}

export interface BmiResult {
  exact: Decimal;
  rounded: number;
  category: BmiCategory;
}

export function calculateBmi(weightKg: Decimal, heightCm: Decimal): BmiResult {
  const exact = computeBmiExact(weightKg, heightCm);
  return {
    exact,
    rounded: roundHalfUp(exact, 2),
    category: classifyBmi(exact),
  };
}
