import type Decimal from "decimal.js";
import type { AssessmentInput, HealthIssue } from "../../shared/health";
import { CONSTANTS } from "./constants";
import { roundHalfUp, toDecimal } from "./numeric";

type Goal = AssessmentInput["primaryGoal"];

export interface PreconditionInput {
  goal: Goal;
  currentWeightKg: Decimal;
  targetWeightKg: Decimal;
  currentBmiExact: Decimal;
  targetBmiExact: Decimal;
}

/**
 * §6.2 R1–R3, evaluated independently in order and collected for a single 422 response.
 * Boundary comparisons use exact decimals, never rounded display values.
 */
export function collectPreconditionIssues(input: PreconditionInput): HealthIssue[] {
  const issues: HealthIssue[] = [];
  const minChange = toDecimal(CONSTANTS.minWeightChangeKg);
  const change = input.targetWeightKg.minus(input.currentWeightKg);

  let r1Passed: boolean;
  if (input.goal === "lose_weight") {
    r1Passed = change.negated().gte(minChange);
  } else if (input.goal === "gain_weight") {
    r1Passed = change.gte(minChange);
  } else {
    r1Passed = change.abs().lte(toDecimal(CONSTANTS.maintainToleranceKg));
  }
  if (!r1Passed) {
    issues.push({
      code: "GOAL_WEIGHT_CONFLICT",
      details: {
        currentWeightKg: input.currentWeightKg.toNumber(),
        targetWeightKg: input.targetWeightKg.toNumber(),
      },
    });
  }

  const targetBmiMin = toDecimal(CONSTANTS.targetBmiRange.min);
  const targetBmiMax = toDecimal(CONSTANTS.targetBmiRange.max);
  if (input.targetBmiExact.lt(targetBmiMin) || input.targetBmiExact.gt(targetBmiMax)) {
    issues.push({
      code: "TARGET_BMI_OUT_OF_RANGE",
      details: { targetBmi: roundHalfUp(input.targetBmiExact, 2) },
    });
  }

  if (
    input.goal === "lose_weight" &&
    input.currentBmiExact.lt(toDecimal(CONSTANTS.bmi.underweightBelow))
  ) {
    issues.push({
      code: "GOAL_INCOMPATIBLE_WITH_BMI",
      details: { currentBmi: roundHalfUp(input.currentBmiExact, 2) },
    });
  }

  return issues;
}
