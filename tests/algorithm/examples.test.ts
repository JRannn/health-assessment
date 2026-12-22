import { describe, expect, it } from "vitest";
import { evaluateHealth } from "../../src/domain/algorithm";
import { computeBmrExact } from "../../src/domain/algorithm/bmr";
import { calculateDailyIntake } from "../../src/domain/algorithm/intake";
import { toDecimal } from "../../src/domain/algorithm/numeric";
import { calculateDurationDays } from "../../src/domain/algorithm/plan";
import { computeTdeeExact } from "../../src/domain/algorithm/tdee";
import {
  EXAMPLE_A_INPUT,
  EXAMPLE_A_START_DATE,
  EXAMPLE_A_SUBMITTED_AT,
  captureHealthError,
  withInput,
} from "./fixtures";

describe("§6.5 算例 A（减重 · 女性）", () => {
  it("核心指标、周期、目标日期与 18 点曲线完全一致", () => {
    const result = evaluateHealth(EXAMPLE_A_INPUT, EXAMPLE_A_SUBMITTED_AT);

    expect(result).toEqual({
      algorithmVersion: "health-eval@1.0.0",
      bmi: 22.49,
      bmiCategory: "normal",
      bmrKcal: 1392,
      tdeeKcal: 2157,
      dailyKcal: 1830,
      dailyAdjustmentKcal: -327,
      estimatedWeeklyRateKg: 0.3,
      weightChangeKg: -5,
      durationDays: 118,
      targetDate: "2027-04-19",
      curve: [
        { dayOffset: 0, date: EXAMPLE_A_START_DATE, weightKg: 65 },
        { dayOffset: 7, date: "2026-12-29", weightKg: 64.7 },
        { dayOffset: 14, date: "2027-01-05", weightKg: 64.41 },
        { dayOffset: 21, date: "2027-01-12", weightKg: 64.11 },
        { dayOffset: 28, date: "2027-01-19", weightKg: 63.81 },
        { dayOffset: 35, date: "2027-01-26", weightKg: 63.51 },
        { dayOffset: 42, date: "2027-02-02", weightKg: 63.22 },
        { dayOffset: 49, date: "2027-02-09", weightKg: 62.92 },
        { dayOffset: 56, date: "2027-02-16", weightKg: 62.62 },
        { dayOffset: 63, date: "2027-02-23", weightKg: 62.32 },
        { dayOffset: 70, date: "2027-03-02", weightKg: 62.03 },
        { dayOffset: 77, date: "2027-03-09", weightKg: 61.73 },
        { dayOffset: 84, date: "2027-03-16", weightKg: 61.43 },
        { dayOffset: 91, date: "2027-03-23", weightKg: 61.14 },
        { dayOffset: 98, date: "2027-03-30", weightKg: 60.84 },
        { dayOffset: 105, date: "2027-04-06", weightKg: 60.54 },
        { dayOffset: 112, date: "2027-04-13", weightKg: 60.24 },
        { dayOffset: 118, date: "2027-04-19", weightKg: 60 },
      ],
    });
  });
});

describe("§6.5 算例 B（减重 · 男性对照）", () => {
  it("BMR/TDEE/摄入/差额/周变化/周期/日期", () => {
    const result = evaluateHealth(withInput({ gender: "male" }), EXAMPLE_A_SUBMITTED_AT);
    expect(result.bmrKcal).toBe(1558);
    expect(result.tdeeKcal).toBe(2414);
    expect(result.dailyKcal).toBe(2050);
    expect(result.dailyAdjustmentKcal).toBe(-364);
    expect(result.estimatedWeeklyRateKg).toBe(0.33);
    expect(result.durationDays).toBe(106);
    expect(result.targetDate).toBe("2027-04-07");
    expect(result.curve).toHaveLength(17);
    expect(result.curve[0]).toEqual({ dayOffset: 0, date: "2026-12-22", weightKg: 65 });
    expect(result.curve.at(-1)).toEqual({ dayOffset: 106, date: "2027-04-07", weightKg: 60 });
  });
});

describe("§6.5 算例 C（维持体重）", () => {
  it("duration/targetDate 为 null，曲线仅起点，差额为 0", () => {
    const result = evaluateHealth(
      withInput({ primaryGoal: "maintain_weight", targetWeightKg: 65 }),
      EXAMPLE_A_SUBMITTED_AT,
    );
    expect(result).toEqual({
      algorithmVersion: "health-eval@1.0.0",
      bmi: 22.49,
      bmiCategory: "normal",
      bmrKcal: 1392,
      tdeeKcal: 2157,
      dailyKcal: 2157,
      dailyAdjustmentKcal: 0,
      estimatedWeeklyRateKg: 0,
      weightChangeKg: 0,
      durationDays: null,
      targetDate: null,
      curve: [{ dayOffset: 0, date: "2026-12-22", weightKg: 65 }],
    });
  });
});

describe("§6.5 算例 D（不可行 · 触及摄入下限）", () => {
  it("差额 -2 -> PLAN_INFEASIBLE，details 带 dailyAdjustmentKcal", () => {
    const error = captureHealthError(() =>
      evaluateHealth(
        withInput({
          gender: "female",
          age: 45,
          heightCm: 150,
          currentWeightKg: 45,
          targetWeightKg: 44,
          activityLevel: "sedentary",
        }),
        EXAMPLE_A_SUBMITTED_AT,
      ),
    );
    expect(error.code).toBe("PLAN_INFEASIBLE");
    expect(error.issues).toEqual([
      { code: "PLAN_INFEASIBLE", details: { dailyAdjustmentKcal: -2 } },
    ]);
  });
});

describe("§6.5 算例 E（周期超限）", () => {
  it("逐步复算数值：TDEE 4857 / 摄入 4130 / 差额 -727 / 1483 天", () => {
    const bmrExact = computeBmrExact({
      gender: "male",
      ageYears: 18,
      heightCm: toDecimal(195),
      weightKg: toDecimal(200),
    });
    expect(bmrExact.toFixed()).toBe("3133.75");
    const tdeeExact = computeTdeeExact(bmrExact, "moderate");
    expect(tdeeExact.toFixed()).toBe("4857.3125");
    expect(
      calculateDailyIntake({ goal: "lose_weight", gender: "male", tdeeKcal: 4857 }),
    ).toEqual({ dailyKcal: 4130, dailyAdjustmentKcal: -727 });
    expect(calculateDurationDays(toDecimal(140), -727)).toBe(1483);
  });

  it("但按 §6.2 顺序 R2 先拦截（目标 60 kg / 195 cm 的 BMI=15.78 <18.5），不会到达 R4", () => {
    const error = captureHealthError(() =>
      evaluateHealth(
        withInput({
          gender: "male",
          age: 18,
          heightCm: 195,
          currentWeightKg: 200,
          targetWeightKg: 60,
          activityLevel: "moderate",
        }),
        EXAMPLE_A_SUBMITTED_AT,
      ),
    );
    expect(error.code).toBe("TARGET_BMI_OUT_OF_RANGE");
    expect(error.issues).toEqual([
      { code: "TARGET_BMI_OUT_OF_RANGE", details: { targetBmi: 15.78 } },
    ]);
  });
});
