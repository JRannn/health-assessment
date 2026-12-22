import Decimal from "decimal.js";
import { describe, expect, it } from "vitest";
import { calculateBmi, classifyBmi, computeBmiExact } from "../../src/domain/algorithm/bmi";
import { computeBmrExact } from "../../src/domain/algorithm/bmr";
import { ALGORITHM_VERSION, CONSTANTS } from "../../src/domain/algorithm/constants";
import { addUtcDays, resolveStartDate } from "../../src/domain/algorithm/date";
import { calculateDailyIntake, isPlanFeasible } from "../../src/domain/algorithm/intake";
import { roundHalfUp, roundToNearest10, toDecimal } from "../../src/domain/algorithm/numeric";
import {
  calculateDurationDays,
  calculateEstimatedWeeklyRateKg,
  calculateWeightChangeKg,
} from "../../src/domain/algorithm/plan";
import { computeTdeeExact } from "../../src/domain/algorithm/tdee";
import { ALGORITHM_VERSION as SHARED_VERSION } from "../../src/shared/health";

describe("常量与版本", () => {
  it("版本号与公共契约一致", () => {
    expect(ALGORITHM_VERSION).toBe("health-eval@1.0.0");
    expect(ALGORITHM_VERSION).toBe(SHARED_VERSION);
  });

  it("常量与设计文档 §6.1 一致", () => {
    expect(CONSTANTS.activityFactor).toEqual({
      sedentary: 1.2,
      light: 1.375,
      moderate: 1.55,
      active: 1.725,
      very_active: 1.9,
    });
    expect(CONSTANTS.adjustmentRate).toEqual({
      lose_weight: -0.15,
      maintain_weight: 0,
      gain_weight: 0.1,
    });
    expect(CONSTANTS.minDailyKcal).toEqual({ female: 1200, male: 1500 });
    expect(CONSTANTS.kcalPerKg).toBe(7700);
    expect(CONSTANTS.minEffectiveAdjustmentKcal).toBe(50);
    expect(CONSTANTS.targetBmiRange).toEqual({ min: 18.5, max: 40 });
    expect(CONSTANTS.minWeightChangeKg).toBe(0.5);
    expect(CONSTANTS.maxDurationDays).toBe(728);
  });
});

describe("BMI 与分级", () => {
  it("常规：170 cm / 65 kg -> 22.49 normal", () => {
    const result = calculateBmi(toDecimal(65), toDecimal(170));
    expect(result.rounded).toBe(22.49);
    expect(result.category).toBe("normal");
  });

  it("HALF_UP 取整：x.xx5 进位（200 cm / 100.1 kg = 25.025 -> 25.03）", () => {
    expect(computeBmiExact(toDecimal(100.1), toDecimal(200)).toFixed()).toBe("25.025");
    expect(calculateBmi(toDecimal(100.1), toDecimal(200)).rounded).toBe(25.03);
    expect(roundHalfUp(new Decimal("22.345"), 2)).toBe(22.35);
    expect(roundHalfUp(new Decimal("22.3449"), 2)).toBe(22.34);
    expect(roundHalfUp(new Decimal("1391.5"), 0)).toBe(1392);
  });

  it.each([
    ["18.49", "underweight"],
    ["18.5", "normal"],
    ["24.99", "normal"],
    ["25", "overweight"],
    ["29.99", "overweight"],
    ["30", "obese"],
    ["30.01", "obese"],
  ] as const)("分级边界：精确 BMI %s -> %s", (exact, category) => {
    expect(classifyBmi(toDecimal(exact))).toBe(category);
  });

  it("200 cm 配 73.9 / 74 / 99.9 / 100 / 119.9 / 120 kg 的分级边界", () => {
    const height = toDecimal(200);
    expect(calculateBmi(toDecimal(73.9), height).category).toBe("underweight");
    expect(calculateBmi(toDecimal(74), height).category).toBe("normal");
    expect(calculateBmi(toDecimal(99.9), height).category).toBe("normal");
    expect(calculateBmi(toDecimal(100), height).category).toBe("overweight");
    expect(calculateBmi(toDecimal(119.9), height).category).toBe("overweight");
    expect(calculateBmi(toDecimal(120), height).category).toBe("obese");
  });

  it("取整陷阱：未取整 24.996 显示为 25.00 但分级仍为 normal", () => {
    const exact = new Decimal("24.996");
    expect(classifyBmi(exact)).toBe("normal");
    expect(roundHalfUp(exact, 2)).toBe(25);
  });
});

describe("BMR 与 TDEE", () => {
  it("BMR：女 32 / 170 / 65 -> 1391.5 -> 1392；男 -> 1557.5 -> 1558", () => {
    const female = computeBmrExact({
      gender: "female",
      ageYears: 32,
      heightCm: toDecimal(170),
      weightKg: toDecimal(65),
    });
    const male = computeBmrExact({
      gender: "male",
      ageYears: 32,
      heightCm: toDecimal(170),
      weightKg: toDecimal(65),
    });
    expect(female.toFixed()).toBe("1391.5");
    expect(roundHalfUp(female, 0)).toBe(1392);
    expect(male.toFixed()).toBe("1557.5");
    expect(roundHalfUp(male, 0)).toBe(1558);
  });

  it.each([
    ["sedentary", "1669.8", 1670],
    ["light", "1913.3125", 1913],
    ["moderate", "2156.825", 2157],
    ["active", "2400.3375", 2400],
    ["very_active", "2643.85", 2644],
  ] as const)("TDEE 五档活动系数（BMR 1391.5）：%s -> %i", (level, exact, rounded) => {
    const tdeeExact = computeTdeeExact(toDecimal("1391.5"), level);
    expect(tdeeExact.toFixed()).toBe(exact);
    expect(roundHalfUp(tdeeExact, 0)).toBe(rounded);
  });

  it("极端边界输入公式照常计算，无特判", () => {
    const minFemaleBmr = computeBmrExact({
      gender: "female",
      ageYears: 100,
      heightCm: toDecimal(90),
      weightKg: toDecimal(25),
    });
    expect(minFemaleBmr.toFixed()).toBe("151.5");
    expect(roundHalfUp(computeTdeeExact(minFemaleBmr, "sedentary"), 0)).toBe(182);

    const maxMaleBmr = computeBmrExact({
      gender: "male",
      ageYears: 18,
      heightCm: toDecimal(243),
      weightKg: toDecimal(300),
    });
    expect(maxMaleBmr.toFixed()).toBe("4433.75");
    expect(roundHalfUp(maxMaleBmr, 0)).toBe(4434);
    expect(roundHalfUp(computeTdeeExact(maxMaleBmr, "very_active"), 0)).toBe(8424);

    const boundaryBmi = calculateBmi(toDecimal(300), toDecimal(243));
    expect(boundaryBmi.rounded).toBe(50.81);
    expect(boundaryBmi.category).toBe("obese");
  });
});

describe("每日建议摄入与热量差额", () => {
  it("减重 -15% + 取整到 10：TDEE 2157 -> 1830，差额 -327", () => {
    expect(
      calculateDailyIntake({ goal: "lose_weight", gender: "female", tdeeKcal: 2157 }),
    ).toEqual({ dailyKcal: 1830, dailyAdjustmentKcal: -327 });
  });

  it("增重 +10%：TDEE 2157 -> 2370，差额 +213", () => {
    expect(
      calculateDailyIntake({ goal: "gain_weight", gender: "male", tdeeKcal: 2157 }),
    ).toEqual({ dailyKcal: 2370, dailyAdjustmentKcal: 213 });
  });

  it("维持：TDEE 2157 -> 2157，差额 0", () => {
    expect(
      calculateDailyIntake({ goal: "maintain_weight", gender: "female", tdeeKcal: 2157 }),
    ).toEqual({ dailyKcal: 2157, dailyAdjustmentKcal: 0 });
  });

  it("女性下限 1200：TDEE 1202 -> 1200，差额 -2", () => {
    expect(
      calculateDailyIntake({ goal: "lose_weight", gender: "female", tdeeKcal: 1202 }),
    ).toEqual({ dailyKcal: 1200, dailyAdjustmentKcal: -2 });
  });

  it("男性下限 1500：TDEE 1251 的减重原始值 1063.35 被抬到 1500，差额 +249", () => {
    expect(
      calculateDailyIntake({ goal: "lose_weight", gender: "male", tdeeKcal: 1251 }),
    ).toEqual({ dailyKcal: 1500, dailyAdjustmentKcal: 249 });
  });

  it("roundToNearest10 的 HALF_UP 边界", () => {
    expect(roundToNearest10(toDecimal("1833.45")).toNumber()).toBe(1830);
    expect(roundToNearest10(toDecimal("1835")).toNumber()).toBe(1840);
    expect(roundToNearest10(toDecimal("1834.999")).toNumber()).toBe(1830);
    expect(roundToNearest10(toDecimal("1835.001")).toNumber()).toBe(1840);
  });

  it("摄取下限后仍可复算：dailyKcal 仅依赖已取整 TDEE", () => {
    const intake = calculateDailyIntake({ goal: "gain_weight", gender: "female", tdeeKcal: 2157 });
    expect(intake.dailyKcal).toBe(2370);
    expect(intake.dailyAdjustmentKcal).toBe(intake.dailyKcal - 2157);
  });
});

describe("R5 计划可行性边界（热量差额方向与幅度）", () => {
  it.each([
    ["lose_weight", -51, true],
    ["lose_weight", -50, true],
    ["lose_weight", -49, false],
    ["lose_weight", 0, false],
    ["lose_weight", 100, false],
    ["gain_weight", 51, true],
    ["gain_weight", 50, true],
    ["gain_weight", 49, false],
    ["gain_weight", 0, false],
    ["gain_weight", -100, false],
    ["maintain_weight", 0, true],
  ] as const)("%s 差额 %i -> %s", (goal, adjustment, feasible) => {
    expect(isPlanFeasible(goal, adjustment)).toBe(feasible);
  });
});

describe("周变化、周期与日期", () => {
  it("周变化 HALF_UP 保留 2 位：327 kcal -> 0.30；364 kcal -> 0.33", () => {
    expect(calculateEstimatedWeeklyRateKg(-327)).toBe(0.3);
    expect(calculateEstimatedWeeklyRateKg(364)).toBe(0.33);
  });

  it("周期向上取整：5 kg / 327 kcal -> 118 天", () => {
    expect(calculateDurationDays(toDecimal(5), -327)).toBe(118);
  });

  it("周期整除边界：1 kg / 100 kcal -> 77 天（不 +1）", () => {
    expect(calculateDurationDays(toDecimal(1), -100)).toBe(77);
  });

  it("周期非整除 +1：1 kg / 300 kcal -> 26 天", () => {
    expect(calculateDurationDays(toDecimal(1), -300)).toBe(26);
  });

  it("带余数周期：1 kg / 327 kcal -> 24 天；0.5 kg / 727 kcal -> 6 天", () => {
    expect(calculateDurationDays(toDecimal(1), -327)).toBe(24);
    expect(calculateDurationDays(toDecimal("0.5"), -727)).toBe(6);
  });

  it("weightChangeKg 带符号并保留 1 位", () => {
    expect(calculateWeightChangeKg(toDecimal(65), toDecimal(60))).toBe(-5);
    expect(calculateWeightChangeKg(toDecimal(60), toDecimal("62.5"))).toBe(2.5);
    expect(calculateWeightChangeKg(toDecimal(65), toDecimal(65))).toBe(0);
  });

  it("日期：跨年 2026-12-22 + 118 天 -> 2027-04-19", () => {
    expect(addUtcDays("2026-12-22", 118)).toBe("2027-04-19");
  });

  it("日期：闰年 2027-12-20 + 60 天 -> 2028-02-18", () => {
    expect(addUtcDays("2027-12-20", 60)).toBe("2028-02-18");
  });

  it("日期：UTC 语义（带 -05:00 偏移的 23:30 属于次日 UTC）", () => {
    const submittedAt = new Date("2026-12-22T23:30:00-05:00");
    expect(submittedAt.toISOString()).toBe("2026-12-23T04:30:00.000Z");
    expect(resolveStartDate(submittedAt)).toBe("2026-12-23");
    expect(resolveStartDate(new Date("2026-12-22T08:00:00Z"))).toBe("2026-12-22");
  });

  it("日期：仅做纯 UTC 加减，不改变传入 Date，且跨多次调用稳定", () => {
    const submittedAt = new Date("2028-02-28T23:59:59Z");
    const snapshot = submittedAt.getTime();
    expect(resolveStartDate(submittedAt)).toBe("2028-02-28");
    expect(addUtcDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addUtcDays("2028-02-28", 2)).toBe("2028-03-01");
    expect(submittedAt.getTime()).toBe(snapshot);
  });
});
