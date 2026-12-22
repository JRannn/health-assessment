import { describe, expect, it } from "vitest";
import { evaluateHealth } from "../../src/domain/algorithm";
import { HealthEvaluationError } from "../../src/shared/health";
import type { AssessmentInput, HealthResult } from "../../src/shared/health";
import { buildCurve } from "../../src/domain/algorithm/plan";
import { toDecimal } from "../../src/domain/algorithm/numeric";
import {
  EXAMPLE_A_START_DATE,
  EXAMPLE_A_SUBMITTED_AT,
  withInput,
} from "./fixtures";

describe("预测曲线：边界形态", () => {
  it("带余数周期：1 kg / 327 kcal -> 24 天，5 点 0/7/14/21/24", () => {
    const result = evaluateHealth(
      withInput({ targetWeightKg: 64 }),
      EXAMPLE_A_SUBMITTED_AT,
    );
    expect(result.dailyAdjustmentKcal).toBe(-327);
    expect(result.durationDays).toBe(24);
    expect(result.curve.map(point => point.dayOffset)).toEqual([0, 7, 14, 21, 24]);
    expect(result.curve).toHaveLength(5);
    expect(result.curve[0].weightKg).toBe(65);
    expect(result.curve[1].weightKg).toBe(64.7);
    expect(result.curve.at(-1)?.weightKg).toBe(64);
  });

  it("不足一周：0.5 kg / 727 kcal -> 6 天，仅起点与终点 2 点", () => {
    const curve = buildCurve({
      currentWeightKg: toDecimal(65),
      targetWeightKg: toDecimal("64.5"),
      durationDays: 6,
      dailyAdjustmentKcal: -727,
      startDate: EXAMPLE_A_START_DATE,
    });
    expect(curve).toEqual([
      { dayOffset: 0, date: "2026-12-22", weightKg: 65 },
      { dayOffset: 6, date: "2026-12-28", weightKg: 64.5 },
    ]);
  });

  it("恰好整周：durationDays = 14 -> 3 点 0/7/14，末点等于目标且 dayOffset 不重复", () => {
    const curve = buildCurve({
      currentWeightKg: toDecimal(65),
      targetWeightKg: toDecimal(64),
      durationDays: 14,
      dailyAdjustmentKcal: -550,
      startDate: EXAMPLE_A_START_DATE,
    });
    expect(curve).toEqual([
      { dayOffset: 0, date: "2026-12-22", weightKg: 65 },
      { dayOffset: 7, date: "2026-12-29", weightKg: 64.5 },
      { dayOffset: 14, date: "2027-01-05", weightKg: 64 },
    ]);
  });

  it("维持体重：durationDays=null 仅 1 个起点", () => {
    const curve = buildCurve({
      currentWeightKg: toDecimal(65),
      targetWeightKg: toDecimal(65),
      durationDays: null,
      dailyAdjustmentKcal: 0,
      startDate: EXAMPLE_A_START_DATE,
    });
    expect(curve).toEqual([{ dayOffset: 0, date: "2026-12-22", weightKg: 65 }]);
  });

  it("增量方向反向（增重）线性上升且不越过目标", () => {
    const result = evaluateHealth(
      withInput({
        primaryGoal: "gain_weight",
        age: 30,
        currentWeightKg: 60,
        targetWeightKg: 62,
        activityLevel: "moderate",
      }),
      EXAMPLE_A_SUBMITTED_AT,
    );
    expect(result.durationDays).not.toBeNull();
    expect(result.curve[0]).toEqual({ dayOffset: 0, date: "2026-12-22", weightKg: 60 });
    expect(result.curve.at(-1)?.weightKg).toBe(62);
    for (let index = 1; index < result.curve.length; index += 1) {
      expect(result.curve[index].weightKg).toBeGreaterThan(result.curve[index - 1].weightKg);
      expect(result.curve[index].weightKg).toBeLessThanOrEqual(62);
    }
  });

  it("已知两位取整张力：非末点权重可与目标显示同为 99.00（公式照常执行）", () => {
    const result = evaluateHealth(
      withInput({
        gender: "male",
        age: 22,
        heightCm: 159.3,
        currentWeightKg: 107.3,
        targetWeightKg: 99,
        activityLevel: "active",
      }),
      EXAMPLE_A_SUBMITTED_AT,
    );
    expect(result.dailyAdjustmentKcal).toBe(-507);
    expect(result.durationDays).toBe(127);
    expect(result.curve).toHaveLength(20);
    expect(result.curve.at(-2)).toEqual({
      dayOffset: 126,
      date: "2027-04-27",
      weightKg: 99,
    });
    expect(result.curve.at(-1)).toEqual({
      dayOffset: 127,
      date: "2027-04-28",
      weightKg: 99,
    });
  });
});

describe("预测曲线：随机合法输入属性", () => {
  it("首尾、方向、不越界、dayOffset 递增、点数公式与日期终点", () => {
    let seed = 20261222;
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const tenth = (min: number, max: number) =>
      Math.round((min + random() * (max - min)) * 10) / 10;
    const goals = ["lose_weight", "maintain_weight", "gain_weight"] as const;
    const genders = ["female", "male"] as const;
    const activities = ["sedentary", "light", "moderate", "active", "very_active"] as const;

    const samples: Array<{ input: AssessmentInput; result: HealthResult }> = [];
    const goalsSeen = new Set<string>();
    for (let attempt = 0; attempt < 20000 && samples.length < 40; attempt += 1) {
      const primaryGoal = goals[Math.floor(random() * goals.length)];
      const currentWeightKg = tenth(25, 300);
      const targetWeightKg =
        primaryGoal === "maintain_weight" ? currentWeightKg : tenth(25, 300);
      const input: AssessmentInput = {
        primaryGoal,
        gender: genders[Math.floor(random() * genders.length)],
        age: 18 + Math.floor(random() * 83),
        heightCm: tenth(90, 243),
        currentWeightKg,
        targetWeightKg,
        activityLevel: activities[Math.floor(random() * activities.length)],
      };
      try {
        const result = evaluateHealth(input, EXAMPLE_A_SUBMITTED_AT);
        samples.push({ input, result });
        goalsSeen.add(primaryGoal);
      } catch (error) {
        if (!(error instanceof HealthEvaluationError)) throw error;
      }
    }

    expect(samples.length).toBe(40);
    expect(Array.from(goalsSeen).sort()).toEqual([
      "gain_weight",
      "lose_weight",
      "maintain_weight",
    ]);

    for (const { input, result } of samples) {
      expect(result.curve[0]).toEqual({
        dayOffset: 0,
        date: EXAMPLE_A_START_DATE,
        weightKg: input.currentWeightKg,
      });

      for (let index = 1; index < result.curve.length; index += 1) {
        expect(result.curve[index].dayOffset).toBeGreaterThan(result.curve[index - 1].dayOffset);
      }

      if (input.primaryGoal === "maintain_weight") {
        expect(result.durationDays).toBeNull();
        expect(result.targetDate).toBeNull();
        expect(result.curve).toHaveLength(1);
        continue;
      }

      const durationDays = result.durationDays;
      expect(durationDays).not.toBeNull();
      if (durationDays === null) continue;

      expect(result.targetDate).not.toBeNull();
      expect(result.curve).toHaveLength(Math.floor((durationDays - 1) / 7) + 2);
      expect(result.curve.at(-1)).toEqual({
        dayOffset: durationDays,
        date: result.targetDate,
        weightKg: input.targetWeightKg,
      });

      for (const point of result.curve) {
        expect(point.weightKg).toBeGreaterThanOrEqual(
          Math.min(input.currentWeightKg, input.targetWeightKg),
        );
        expect(point.weightKg).toBeLessThanOrEqual(
          Math.max(input.currentWeightKg, input.targetWeightKg),
        );
      }

      for (let index = 1; index < result.curve.length; index += 1) {
        const previous = result.curve[index - 1].weightKg;
        const current = result.curve[index].weightKg;
        // 使用非严格单调：两位 HALF_UP 可能让末期点与目标显示值相同（见专项用例）。
        if (input.primaryGoal === "lose_weight") {
          expect(current).toBeLessThanOrEqual(previous);
        } else {
          expect(current).toBeGreaterThanOrEqual(previous);
        }
      }
    }
  });
});
