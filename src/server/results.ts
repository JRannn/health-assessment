import { owned } from "./assessments.ts";
import { db } from "./db.ts";
import { ApiError } from "./http.ts";
import { subscription } from "./sessions.ts";

const day = (value: Date) => value.toISOString().slice(0, 10);

export async function report(userId: string, assessmentId: string) {
  const assessment = await owned(userId, assessmentId);
  if (assessment.status !== "completed") {
    throw new ApiError(409, "RESULT_NOT_READY", "请先提交测评");
  }
  const access = await subscription(userId);
  const result = await db.result.findUniqueOrThrow({
    where: { assessmentId },
    select: {
      id: true, algorithmVersion: true, computedAt: true, bmi: true,
      bmiCategory: true, weightChangeKg: true, targetDate: true,
    },
  });
  const common = {
    assessmentId, resultId: result.id, algorithmVersion: result.algorithmVersion,
    computedAt: result.computedAt,
    summary: {
      bmi: result.bmi.toNumber(), bmiCategory: result.bmiCategory,
      currentWeightKg: assessment.currentWeightKg?.toNumber(),
      targetWeightKg: assessment.targetWeightKg?.toNumber(),
      weightChangeKg: result.weightChangeKg.toNumber(),
      targetDate: result.targetDate ? day(result.targetDate) : null,
    },
  };
  if (!access.active) {
    const lockedFeatures = [
      { key: "dailyIntake", title: "每日建议摄入量" },
      { key: "estimateBasis", title: "估算依据与代谢数据" },
    ];
    if (assessment.primaryGoal !== "maintain_weight") {
      lockedFeatures.push({ key: "forecastCurve", title: "分阶段体重预测曲线" });
    }
    return {
      ...common, access: "preview", upgradeRequired: true, lockedFeatures,
      upgradeHint: "解锁" + lockedFeatures.map(f => f.title).join("、"),
    };
  }

  const full = await db.result.findUniqueOrThrow({
    where: { id: result.id },
    select: {
      bmrKcal: true, tdeeKcal: true, dailyKcal: true, dailyAdjustmentKcal: true,
      estimatedWeeklyRateKg: true, durationDays: true,
      curvePoints: { orderBy: { dayOffset: "asc" }, select: { dayOffset: true, onDate: true, weightKg: true } },
    },
  });
  // Preserve the stored arithmetic, but do not present a surplus as a maintenance prediction.
  const maintenanceFloorApplied = assessment.primaryGoal === "maintain_weight" && full.dailyAdjustmentKcal > 0;
  return {
    ...common, access: "full", upgradeRequired: false,
    details: {
      bmrKcal: full.bmrKcal, tdeeKcal: full.tdeeKcal, dailyKcal: full.dailyKcal,
      dailyAdjustmentKcal: full.dailyAdjustmentKcal,
      maintenanceFloorApplied,
      estimatedWeeklyRateKg: maintenanceFloorApplied ? null : full.estimatedWeeklyRateKg.toNumber(), durationDays: full.durationDays,
      curve: full.curvePoints.map(p => ({ dayOffset: p.dayOffset, date: day(p.onDate), weightKg: p.weightKg.toNumber() })),
    },
    methodology: {
      name: "Mifflin-St Jeor + 活动系数 + 热量差额模型",
      basis: ["根据测评时的年龄、性别、身高和体重估算基础代谢。",
        "结合运动频率估算每日总消耗，再按体重目标调整摄入量。",
        "预测采用线性模型，实际变化可能与估算不同。"],
      disclaimer: "以上结果为健康管理参考估算，不构成医疗建议。",
    },
    subscription: { planCode: access.planCode, expiresAt: access.expiresAt },
  };
}
