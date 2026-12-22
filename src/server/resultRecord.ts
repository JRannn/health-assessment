import type { Prisma } from "@prisma/client";
import type { HealthResult } from "../shared/health";

function utcDay(value: string) {
  const date = new Date(value + "T00:00:00.000Z");
  if (!Number.isFinite(+date) || date.toISOString().slice(0, 10) !== value) {
    throw new RangeError("Invalid UTC calendar date");
  }
  return date;
}

export function resultRecord(
  result: HealthResult,
  submittedAt: Date,
): Prisma.ResultCreateWithoutAssessmentInput {
  const { targetDate, curve, ...values } = result;
  return {
    ...values,
    computedAt: submittedAt,
    targetDate: targetDate === null ? null : utcDay(targetDate),
    curvePoints: {
      create: curve.map(({ date, dayOffset, weightKg }) => ({
        dayOffset, weightKg, onDate: utcDay(date),
      })),
    },
  };
}
