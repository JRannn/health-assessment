import Decimal from "decimal.js";
import { HealthEvaluationError } from "../../shared/health";

const DAY_MS = 86_400_000;

function pad(value: number, length: number): string {
  return String(value).padStart(length, "0");
}

function validationError(): HealthEvaluationError {
  return new HealthEvaluationError([{ code: "VALIDATION_ERROR" }]);
}

function formatUtcParts(date: Date): string {
  const year = date.getUTCFullYear();
  if (year < 0 || year > 9999) throw validationError();
  return `${pad(year, 4)}-${pad(date.getUTCMonth() + 1, 2)}-${pad(date.getUTCDate(), 2)}`;
}

/** Extract the UTC calendar date of an injected timestamp as YYYY-MM-DD. */
export function resolveStartDate(submittedAt: Date): string {
  if (!(submittedAt instanceof Date) || !Number.isFinite(submittedAt.getTime())) {
    throw validationError();
  }
  return formatUtcParts(submittedAt);
}

/** Pure UTC calendar-day addition; never reads the system clock or local timezone. */
export function addUtcDays(isoDate: string, days: number): string {
  const parts = isoDate.split("-");
  if (parts.length !== 3) throw validationError();
  const [year, month, day] = parts.map(Number);
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    throw validationError();
  }

  const base = new Date(0);
  base.setUTCFullYear(year, month - 1, day);
  base.setUTCHours(0, 0, 0, 0);
  const shifted = new Date(base.getTime() + new Decimal(days).times(DAY_MS).toNumber());
  return formatUtcParts(shifted);
}
