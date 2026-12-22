import type Decimal from "decimal.js";
import type { AssessmentInput } from "../../shared/health";
import { toDecimal } from "./numeric";

export type Gender = AssessmentInput["gender"];

export interface BmrInput {
  gender: Gender;
  ageYears: number;
  heightCm: Decimal;
  weightKg: Decimal;
}

export function computeBmrExact(input: BmrInput): Decimal {
  const genderOffset = input.gender === "male" ? 5 : -161;
  return input.weightKg
    .times(10)
    .plus(input.heightCm.times("6.25"))
    .minus(toDecimal(input.ageYears).times(5))
    .plus(genderOffset);
}
