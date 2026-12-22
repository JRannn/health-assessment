import { describe, expect, it } from "vitest";
import { evaluateHealth } from "../../src/domain/algorithm";
import { HealthEvaluationError } from "../../src/shared/health";
import type { AssessmentInput } from "../../src/shared/health";
import {
  EXAMPLE_A_INPUT,
  EXAMPLE_A_SUBMITTED_AT,
  captureHealthError,
  withInput,
} from "./fixtures";

describe("输入校验与日期校验", () => {
  it.each([
    ["缺少目标体重", (() => {
      const incomplete: Record<string, unknown> = { ...EXAMPLE_A_INPUT };
      delete incomplete.targetWeightKg;
      return incomplete;
    })()],
    ["年龄低于 18", withInput({ age: 17 })],
    ["年龄非整数", withInput({ age: 32.5 })],
    ["身高低于 90", withInput({ heightCm: 89.9 })],
    ["身高超过 243", withInput({ heightCm: 243.1 })],
    ["身高超过 1 位小数", withInput({ heightCm: 170.55 })],
    ["体重低于 25", withInput({ currentWeightKg: 24.9 })],
    ["体重超过 300", withInput({ currentWeightKg: 300.1 })],
    ["体重超过 1 位小数", withInput({ currentWeightKg: 65.55 })],
    ["目标体重非法", withInput({ targetWeightKg: 24 })],
    ["活动枚举非法", withInput({ activityLevel: "weekly" as AssessmentInput["activityLevel"] })],
    ["目标枚举非法", withInput({ primaryGoal: "lose" as AssessmentInput["primaryGoal"] })],
    ["附加目标重复", withInput({
      secondaryGoals: ["better_sleep", "better_sleep"],
    })],
    ["多余字段", { ...EXAMPLE_A_INPUT, admin: true }],
    ["null 输入", null],
    ["数组输入", []],
  ] as const)("%s -> VALIDATION_ERROR", (_name, payload) => {
    const error = captureHealthError(() =>
      evaluateHealth(payload as unknown as AssessmentInput, EXAMPLE_A_SUBMITTED_AT),
    );
    expect(error).toBeInstanceOf(HealthEvaluationError);
    expect(error.issues).toEqual([{ code: "VALIDATION_ERROR" }]);
  });

  it("无效 Date -> VALIDATION_ERROR", () => {
    const error = captureHealthError(() =>
      evaluateHealth(EXAMPLE_A_INPUT, new Date("not-a-date")),
    );
    expect(error.issues).toEqual([{ code: "VALIDATION_ERROR" }]);
  });

  it("非 Date 运行时输入 -> VALIDATION_ERROR", () => {
    const error = captureHealthError(() =>
      evaluateHealth(EXAMPLE_A_INPUT, "2026-12-22" as unknown as Date),
    );
    expect(error.issues).toEqual([{ code: "VALIDATION_ERROR" }]);
  });

  it("secondaryGoals 可省略且不参与计算", () => {
    const omitted = evaluateHealth(EXAMPLE_A_INPUT, EXAMPLE_A_SUBMITTED_AT);
    const present = evaluateHealth(
      {
        ...EXAMPLE_A_INPUT,
        secondaryGoals: ["better_sleep", "healthy_diet"],
      },
      EXAMPLE_A_SUBMITTED_AT,
    );
    expect(present).toEqual(omitted);
  });
});

describe("R1 方向/幅度边界", () => {
  it("lose Δ=0.4 拒绝，仅 GOAL_WEIGHT_CONFLICT", () => {
    const error = captureHealthError(() =>
      evaluateHealth(
        withInput({ age: 30, currentWeightKg: 60, targetWeightKg: 59.6 }),
        EXAMPLE_A_SUBMITTED_AT,
      ),
    );
    expect(error.issues).toEqual([
      {
        code: "GOAL_WEIGHT_CONFLICT",
        details: { currentWeightKg: 60, targetWeightKg: 59.6 },
      },
    ]);
  });

  it("lose Δ=0.5 通过", () => {
    const result = evaluateHealth(
      withInput({ age: 30, currentWeightKg: 60, targetWeightKg: 59.5 }),
      EXAMPLE_A_SUBMITTED_AT,
    );
    expect(result.weightChangeKg).toBe(-0.5);
    expect(result.durationDays).toBe(13);
    expect(result.targetDate).toBe("2027-01-04");
  });

  it("gain Δ=-0.5 拒绝", () => {
    const error = captureHealthError(() =>
      evaluateHealth(
        withInput({
          primaryGoal: "gain_weight",
          age: 30,
          currentWeightKg: 60,
          targetWeightKg: 59.5,
        }),
        EXAMPLE_A_SUBMITTED_AT,
      ),
    );
    expect(error.issues.map(issue => issue.code)).toEqual(["GOAL_WEIGHT_CONFLICT"]);
  });

  it("gain Δ=+0.5 通过", () => {
    const result = evaluateHealth(
      withInput({
        primaryGoal: "gain_weight",
        age: 30,
        currentWeightKg: 60,
        targetWeightKg: 60.5,
      }),
      EXAMPLE_A_SUBMITTED_AT,
    );
    expect(result.weightChangeKg).toBe(0.5);
    expect(result.durationDays).toBe(19);
    expect(result.dailyAdjustmentKcal).toBe(205);
  });

  it("maintain 目标=当前通过；目标偏差 1.0/1.1 均拒绝（与 §9.2 该行文案冲突，见算法开发记录）", () => {
    const pass = evaluateHealth(
      withInput({ primaryGoal: "maintain_weight", targetWeightKg: 65 }),
      EXAMPLE_A_SUBMITTED_AT,
    );
    expect(pass.durationDays).toBeNull();

    for (const targetWeightKg of [66, 64, 66.1, 63.9]) {
      const error = captureHealthError(() =>
        evaluateHealth(
          withInput({ primaryGoal: "maintain_weight", targetWeightKg }),
          EXAMPLE_A_SUBMITTED_AT,
        ),
      );
      expect(error.issues.map(issue => issue.code)).toEqual(["GOAL_WEIGHT_CONFLICT"]);
    }
  });
});

describe("R2 目标 BMI 边界 [18.5, 40]（精确值判定）", () => {
  it("170 cm 目标 53 kg（18.34）拒绝", () => {
    const error = captureHealthError(() =>
      evaluateHealth(
        withInput({ age: 30, currentWeightKg: 55, targetWeightKg: 53 }),
        EXAMPLE_A_SUBMITTED_AT,
      ),
    );
    expect(error.issues).toEqual([
      { code: "TARGET_BMI_OUT_OF_RANGE", details: { targetBmi: 18.34 } },
    ]);
  });

  it("170 cm 目标 53.5 kg（18.51）通过", () => {
    const result = evaluateHealth(
      withInput({ age: 30, currentWeightKg: 56, targetWeightKg: 53.5 }),
      EXAMPLE_A_SUBMITTED_AT,
    );
    expect(result.bmi).toBe(19.38);
    expect(result.durationDays).toBe(64);
    expect(result.targetDate).toBe("2027-02-24");
  });

  it("170 cm 目标 115.6 kg（恰为 40.00）通过", () => {
    const result = evaluateHealth(
      withInput({
        primaryGoal: "gain_weight",
        gender: "male",
        age: 30,
        currentWeightKg: 110,
        targetWeightKg: 115.6,
      }),
      EXAMPLE_A_SUBMITTED_AT,
    );
    expect(result.durationDays).toBe(138);
  });

  it("170 cm 目标 115.7 kg（40.03）拒绝", () => {
    const error = captureHealthError(() =>
      evaluateHealth(
        withInput({
          primaryGoal: "gain_weight",
          gender: "male",
          age: 30,
          currentWeightKg: 110,
          targetWeightKg: 115.7,
        }),
        EXAMPLE_A_SUBMITTED_AT,
      ),
    );
    expect(error.issues).toEqual([
      { code: "TARGET_BMI_OUT_OF_RANGE", details: { targetBmi: 40.03 } },
    ]);
  });
});

describe("R3 偏瘦禁止减重与多错误聚合", () => {
  it("当前 BMI 17.0 且减重：R2 与 R3 同时收集（按 R1-R3 顺序）", () => {
    const error = captureHealthError(() =>
      evaluateHealth(
        withInput({
          gender: "female",
          age: 30,
          heightCm: 200,
          currentWeightKg: 68,
          targetWeightKg: 67.5,
          activityLevel: "moderate",
        }),
        EXAMPLE_A_SUBMITTED_AT,
      ),
    );
    expect(error.issues).toEqual([
      { code: "TARGET_BMI_OUT_OF_RANGE", details: { targetBmi: 16.88 } },
      { code: "GOAL_INCOMPATIBLE_WITH_BMI", details: { currentBmi: 17 } },
    ]);
    expect(error.code).toBe("TARGET_BMI_OUT_OF_RANGE");
  });

  it("同时违反 R1、R2：一次返回两个错误", () => {
    const error = captureHealthError(() =>
      evaluateHealth(
        withInput({ age: 30, currentWeightKg: 60, targetWeightKg: 120 }),
        EXAMPLE_A_SUBMITTED_AT,
      ),
    );
    expect(error.issues).toEqual([
      {
        code: "GOAL_WEIGHT_CONFLICT",
        details: { currentWeightKg: 60, targetWeightKg: 120 },
      },
      { code: "TARGET_BMI_OUT_OF_RANGE", details: { targetBmi: 41.52 } },
    ]);
    expect(error.code).toBe("GOAL_WEIGHT_CONFLICT");
  });
});

describe("R4 周期上限 728/729 边界", () => {
  it("恰好 728 天通过（female 76 / 190.6 / 126.3 -> 74.8 / very_active）", () => {
    const result = evaluateHealth(
      withInput({
        gender: "female",
        age: 76,
        heightCm: 190.6,
        currentWeightKg: 126.3,
        targetWeightKg: 74.8,
        activityLevel: "very_active",
      }),
      EXAMPLE_A_SUBMITTED_AT,
    );
    expect(result.tdeeKcal).toBe(3635);
    expect(result.dailyKcal).toBe(3090);
    expect(result.dailyAdjustmentKcal).toBe(-545);
    expect(result.durationDays).toBe(728);
    expect(result.targetDate).toBe("2028-12-19");
    expect(result.curve.at(-1)?.dayOffset).toBe(728);
  });

  it("729 天拒绝（male 92 / 228.8 / 190.6 -> 141.7 / sedentary）", () => {
    const error = captureHealthError(() =>
      evaluateHealth(
        withInput({
          gender: "male",
          age: 92,
          heightCm: 228.8,
          currentWeightKg: 190.6,
          targetWeightKg: 141.7,
          activityLevel: "sedentary",
        }),
        EXAMPLE_A_SUBMITTED_AT,
      ),
    );
    expect(error.code).toBe("TARGET_DURATION_EXCEEDED");
    expect(error.issues).toEqual([
      {
        code: "TARGET_DURATION_EXCEEDED",
        details: { estimatedDays: 729, maxDays: 728 },
      },
    ]);
  });
});

describe("R5 完整调用：摄入下限导致差额方向错误", () => {
  it("减重时差额为正（+140）-> PLAN_INFEASIBLE，不进入除法/周期", () => {
    const error = captureHealthError(() =>
      evaluateHealth(
        withInput({
          gender: "female",
          age: 40,
          heightCm: 140,
          currentWeightKg: 36.9,
          targetWeightKg: 36.3,
          activityLevel: "sedentary",
        }),
        EXAMPLE_A_SUBMITTED_AT,
      ),
    );
    expect(error.issues).toEqual([
      { code: "PLAN_INFEASIBLE", details: { dailyAdjustmentKcal: 140 } },
    ]);
  });
});

describe("极端边界完整调用（无特判）", () => {
  it("最小边界：女 100 岁 / 90 cm / 25 kg / 维持（触及摄入下限时维持差额为正）", () => {
    const result = evaluateHealth(
      withInput({
        primaryGoal: "maintain_weight",
        gender: "female",
        age: 100,
        heightCm: 90,
        currentWeightKg: 25,
        targetWeightKg: 25,
        activityLevel: "sedentary",
      }),
      EXAMPLE_A_SUBMITTED_AT,
    );
    expect(result).toEqual({
      algorithmVersion: "health-eval@1.0.0",
      bmi: 30.86,
      bmiCategory: "obese",
      bmrKcal: 152,
      tdeeKcal: 182,
      dailyKcal: 1200,
      dailyAdjustmentKcal: 1018,
      estimatedWeeklyRateKg: 0.93,
      weightChangeKg: 0,
      durationDays: null,
      targetDate: null,
      curve: [{ dayOffset: 0, date: "2026-12-22", weightKg: 25 }],
    });
  });

  it("最大边界：男 18 岁 / 243 cm / 300 kg / 减重至 230 kg（very_active）", () => {
    const result = evaluateHealth(
      withInput({
        primaryGoal: "lose_weight",
        gender: "male",
        age: 18,
        heightCm: 243,
        currentWeightKg: 300,
        targetWeightKg: 230,
        activityLevel: "very_active",
      }),
      EXAMPLE_A_SUBMITTED_AT,
    );
    expect(result.bmi).toBe(50.81);
    expect(result.bmiCategory).toBe("obese");
    expect(result.bmrKcal).toBe(4434);
    expect(result.tdeeKcal).toBe(8424);
    expect(result.dailyKcal).toBe(7160);
    expect(result.dailyAdjustmentKcal).toBe(-1264);
    expect(result.estimatedWeeklyRateKg).toBe(1.15);
    expect(result.weightChangeKg).toBe(-70);
    expect(result.durationDays).toBe(427);
    expect(result.targetDate).toBe("2028-02-22");
    expect(result.curve).toHaveLength(62);
    expect(result.curve[0].weightKg).toBe(300);
    expect(result.curve.at(-1)?.weightKg).toBe(230);
  });
});

describe("纯函数约束", () => {
  it("不修改输入对象与 submittedAt，重复调用结果一致", () => {
    const input = withInput({});
    const before = JSON.stringify(input);
    const submittedAt = new Date("2026-12-22T08:00:00Z");
    const submittedTime = submittedAt.getTime();

    const first = evaluateHealth(input, submittedAt);
    const second = evaluateHealth(input, submittedAt);

    expect(first).toEqual(second);
    expect(JSON.stringify(input)).toBe(before);
    expect(submittedAt.getTime()).toBe(submittedTime);
  });

  it("不读取系统时钟（屏蔽 Date.now 仍可计算并返回注入日期）", () => {
    const originalNow = Date.now;
    Date.now = () => {
      throw new Error("clock must not be read");
    };
    try {
      const result = evaluateHealth(
        EXAMPLE_A_INPUT,
        new Date("2026-12-22T08:00:00Z"),
      );
      expect(result.targetDate).toBe("2027-04-19");
      expect(result.curve[0].date).toBe("2026-12-22");
    } finally {
      Date.now = originalNow;
    }
  });

  it("结果对象与曲线不跨调用共享", () => {
    const first = evaluateHealth(EXAMPLE_A_INPUT, EXAMPLE_A_SUBMITTED_AT);
    first.curve.push({ dayOffset: 999, date: "2030-01-01", weightKg: 1 });
    const second = evaluateHealth(EXAMPLE_A_INPUT, EXAMPLE_A_SUBMITTED_AT);
    expect(second.curve).toHaveLength(18);
  });
});
