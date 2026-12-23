import { Prisma, type Assessment } from "@prisma/client";
import { evaluateHealth } from "../domain/algorithm/index.ts";
import { HealthEvaluationError, assessmentInputSchema } from "../shared/health.ts";
import { answers, completion } from "./assessments.ts";
import { db } from "./db.ts";
import { ApiError, parse } from "./http.ts";
import { resultRecord } from "./resultRecord.ts";

function receipt(row: Assessment, resultId: string, alreadySubmitted: boolean) {
  return {
    assessmentId: row.id, resultId, status: row.status, version: row.version,
    submittedAt: row.submittedAt, alreadySubmitted,
    resultUrl: `/api/assessments/${row.id}/result`,
  };
}

function conflict(currentVersion: number) {
  return new ApiError(409, "VERSION_CONFLICT", "答案已更新，请重新核对", { currentVersion });
}

function calculate(row: Assessment, submittedAt: Date) {
  const missingSteps = completion(row).steps.filter(s => !s.completed).map(s => s.key);
  if (missingSteps.length) {
    throw new ApiError(422, "SUBMISSION_INCOMPLETE", "请完成剩余问题", { missingSteps });
  }
  const input = parse(assessmentInputSchema, answers(row));
  try {
    return evaluateHealth(input, submittedAt);
  } catch (e) {
    if (!(e instanceof HealthEvaluationError)) throw e;
    throw new ApiError(e.code === "VALIDATION_ERROR" ? 400 : 422, e.code,
      "请核对测评数据与目标", { ...e.issues[0].details, issues: e.issues });
  }
}

export async function submit(userId: string, id: string, version: number) {
  return db.$transaction(async tx => {
    const read = async () => {
      const row = await tx.assessment.findFirst({ where: { id, userId } });
      if (!row) throw new ApiError(404, "NOT_FOUND", "未找到测评");
      return row;
    };
    const replay = async (row: Assessment) => {
      const result = await tx.result.findUniqueOrThrow({
        where: { assessmentId: id }, select: { id: true },
      });
      return receipt(row, result.id, true);
    };
    const row = await read();
    if (row.status === "completed") return replay(row);
    if (row.version !== version) throw conflict(row.version);
    const submittedAt = new Date();
    const output = calculate(row, submittedAt);
    const [locked] = await tx.assessment.updateManyAndReturn({
      where: { id, userId, version, status: "in_progress" },
      data: { status: "completed", submittedAt, version: { increment: 1 } },
    });
    if (!locked) {
      // At READ COMMITTED this read observes the winning edit or submission.
      const latest = await read();
      if (latest.status === "completed") return replay(latest);
      throw conflict(latest.version);
    }
    const result = await tx.result.create({
      data: { assessmentId: id, ...resultRecord(output, submittedAt) },
      select: { id: true },
    });
    return receipt(locked, result.id, false);
  }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
}
