import Decimal from "decimal.js";

export function toDecimal(value: number | string): Decimal {
  return new Decimal(value.toString());
}

/** HALF_UP rounding at the output boundary, returned as a plain JSON number. */
export function roundHalfUp(value: Decimal, decimalPlaces: number): number {
  const rounded = value.toDecimalPlaces(decimalPlaces, Decimal.ROUND_HALF_UP).toNumber();
  return rounded === 0 ? 0 : rounded;
}

/** Round to the nearest multiple of 10 with HALF_UP (e.g. 1833.45 -> 1830, 1835 -> 1840). */
export function roundToNearest10(value: Decimal): Decimal {
  return value.div(10).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).times(10);
}
