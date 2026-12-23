import { calculatePlan } from "../domain/algorithm/index.ts";
import { assessmentInputSchema, HealthEvaluationError } from "../shared/health.ts";
import { Prisma, type Assessment } from "@prisma/client";
import { isDeepStrictEqual } from "node:util";
import { stepsFor, targetAfterEdit, type Patch } from "../shared/questionnaire/index.ts";
import { db } from "./db.ts";
import { ApiError } from "./http.ts";

export function answers(a: Assessment) {
  return {
    primaryGoal:a.primaryGoal ?? undefined,
    secondaryGoals:a.primaryGoal ? a.secondaryGoals : undefined,
    gender:a.gender ?? undefined, age:a.age ?? undefined,
    heightCm:a.heightCm?.toNumber(), currentWeightKg:a.currentWeightKg?.toNumber(),
    targetWeightKg:a.targetWeightKg?.toNumber(), activityLevel:a.activityLevel ?? undefined,
  };
}

export function completion(a: Assessment) {
  const values = {goal:a.primaryGoal,gender:a.gender,age:a.age,height:a.heightCm,
    weight:a.currentWeightKg,target_weight:a.targetWeightKg,activity:a.activityLevel};
  const steps = stepsFor(a.primaryGoal ?? undefined).map(key => ({key,completed:values[key] !== null}));
  const completedSteps = steps.filter(s => s.completed).map(s => s.key);
  const nextStep = steps.find(s => !s.completed)?.key ?? null;
  return {steps,completedSteps,nextStep};
}

function validationCode(a: Assessment) {
  const parsed = assessmentInputSchema.safeParse(answers(a));
  if (!parsed.success) return "VALIDATION_ERROR";
  try {
    calculatePlan(parsed.data);
    return null;
  } catch (error) {
    if (!(error instanceof HealthEvaluationError)) throw error;
    return error.code;
  }
}

export function progress(a: Assessment) {
  const {steps,completedSteps,nextStep} = completion(a);
  const complete = a.status === "in_progress" && nextStep === null;
  // Send only feasibility codes, never computed report values, before submission.
  const activityIssues: Record<string,string> = {};
  if (complete || (a.status === "in_progress" && nextStep === "activity")) {
    for (const activityLevel of assessmentInputSchema.shape.activityLevel.options) {
      const code = validationCode({...a,activityLevel});
      if (code) activityIssues[activityLevel] = code;
    }
  }
  const issue = complete && a.activityLevel ? activityIssues[a.activityLevel] ?? null : null;
  return {
    id:a.id, status:a.status, version:a.version, nextStep, completedSteps,
    canSubmit:complete && !issue, validationCode:issue, activityIssues,
    progress:{completed:completedSteps.length,total:steps.length},steps,
  };
}

export async function owned(userId: string, id: string) {
  const row = await db.assessment.findFirst({where:{id,userId}});
  if (!row) throw new ApiError(404,"NOT_FOUND","未找到测评");
  return row;
}

export function detail(a: Assessment) {
  return {...progress(a),answers:answers(a),questionnaireVersion:a.questionnaireVersion,
    editable:a.status==="in_progress", submittedAt:a.submittedAt,resultAvailable:a.status==="completed"};
}

export async function restart(userId: string) {
  try {
    return progress(await db.assessment.create({data:{userId}}));
  } catch (e) {
    if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code==="P2002")) throw e;
    const current = await db.assessment.findFirst({where:{userId,status:"in_progress"}});
    throw new ApiError(409,"ASSESSMENT_IN_PROGRESS","已有进行中的测评",{currentAssessmentId:current?.id});
  }
}

function saved(a: Assessment, changed: boolean) {
  return {saved:true,changed,...progress(a)};
}

export async function save(userId: string, id: string, patch: Patch) {
  // A failed conditional update means another request won. Re-read once to
  // distinguish a duplicate, a conflicting edit and a completed assessment.
  for (let attempt=0; attempt<2; attempt++) {
    const row = await owned(userId,id);
    if (row.status==="completed") throw new ApiError(409,"ASSESSMENT_LOCKED","测评已提交");
    const before = answers(row);
    const after = {...before,...patch.data};
    const delta = row.version - patch.version;
    if ((delta===0 || delta===1) && isDeepStrictEqual(before,after) &&
        !(row.primaryGoal==="maintain_weight" && patch.step==="target_weight")) {
      return saved(row,false);
    }
    if (delta!==0 || attempt>0) {
      throw new ApiError(409,"VERSION_CONFLICT","答案已更新，请重新读取",{currentVersion:row.version});
    }
    if (row.primaryGoal==="maintain_weight" && patch.step==="target_weight") {
      throw new ApiError(400,"VALIDATION_ERROR","维持体重时目标由系统自动填写");
    }
    const targetWeightKg = targetAfterEdit(before.primaryGoal,after.primaryGoal,
      after.currentWeightKg ?? null,after.targetWeightKg ?? null);
    const [updated] = await db.assessment.updateManyAndReturn({
      where:{id,userId,version:patch.version,status:"in_progress"},
      data:{...patch.data,targetWeightKg,version:{increment:1}},
    });
    if (updated) return saved(updated,true);
  }
  throw new Error("Unreachable update state");
}
