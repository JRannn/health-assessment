import type Decimal from "decimal.js";
import type { AssessmentInput } from "../../shared/health";
import { CONSTANTS } from "./constants";
import { toDecimal } from "./numeric";

export type ActivityLevel = AssessmentInput["activityLevel"];

export function computeTdeeExact(bmrExact: Decimal, activityLevel: ActivityLevel): Decimal {
  return bmrExact.times(toDecimal(CONSTANTS.activityFactor[activityLevel]));
}
