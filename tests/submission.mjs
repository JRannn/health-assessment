import { submit } from "../src/server/submit.ts";
import { progress } from "../src/server/assessments.ts";
import { report } from "../src/server/results.ts";
import assert from "node:assert/strict";
import { POST } from "../src/app/api/assessments/[id]/submit/route.ts";
import { PATCH } from "../src/app/api/assessments/[id]/route.ts";
import { db } from "../src/server/db.ts";

export async function submission(seeds) {
  const { userId } = await db.assessment.findUniqueOrThrow({where:{id:seeds.FREE_ASSESSMENT_ID}});
  const origin = process.env.APP_ORIGIN;
  const draft = await db.assessment.create({data:{userId}});
  let id = draft.id;
  async function call(body, token=seeds.FREE_SESSION_ID, handler=POST) {
    const req = new Request(origin,{method:handler===POST?"POST":"PATCH",
      headers:{"content-type":"application/json",authorization:"Bearer "+token},
      body:JSON.stringify(body)});
    const res = await handler(req,{params:Promise.resolve({id})});
    return {status:res.status,body:await res.json()};
  }
  const sample = {gender:"female",age:32,heightCm:170,currentWeightKg:65,
    primaryGoal:"lose_weight",targetWeightKg:60,activityLevel:"moderate"};
  try {
    assert.equal((await call({})).status,400);
    assert.equal((await call({version:1},seeds.PAID_SESSION_ID)).status,404);
    const missing = await call({version:1});
    assert.equal(missing.status,422);
    assert.equal(missing.body.error.details.missingSteps.length,7);
    await db.assessment.update({where:{id},data:{...sample,currentWeightKg:48,targetWeightKg:47,version:2}});
    assert.equal((await call({version:1})).status,409);
    const blocked=progress(await db.assessment.findUniqueOrThrow({where:{id}}));
    assert.equal(blocked.nextStep,null);
    assert.equal(blocked.canSubmit,false);
    assert.equal(blocked.validationCode,"TARGET_BMI_OUT_OF_RANGE");
    const invalid = await call({version:2});
    assert.equal(invalid.status,422);
    assert.deepEqual(invalid.body.error.details.issues.map(i=>i.code),
      ["TARGET_BMI_OUT_OF_RANGE","GOAL_INCOMPATIBLE_WITH_BMI"]);
    assert.equal(await db.result.count({where:{assessmentId:id}}),0);
    await db.assessment.update({where:{id},data:{...sample,version:3}});
    // Only the isolated embedded database may receive this fault injection.
    assert.match(process.env.DATABASE_URL??"",/^postgresql:\/\/postgres:[a-f0-9]{48}@127\.0\.0\.1:\d+\/health_test$/);
    await db.$executeRaw`ALTER TABLE result_curve_points ADD CONSTRAINT test_fail_curve CHECK (false) NOT VALID`;
    try {
      await assert.rejects(submit(userId,id,3),/test_fail_curve/);
      const row=await db.assessment.findUniqueOrThrow({where:{id},include:{result:true}});
      assert.equal(row.status,"in_progress");
      assert.equal(row.version,3);
      assert.equal(row.submittedAt,null);
      assert.equal(row.result,null);
    } finally {
      await db.$executeRaw`ALTER TABLE result_curve_points DROP CONSTRAINT test_fail_curve`;
    }
    const pair = await Promise.all([call({version:3}),call({version:3})]);
    assert.deepEqual(pair.map(r=>r.status),[200,200]);
    assert.deepEqual(pair.map(r=>r.body.alreadySubmitted).sort(),[false,true]);
    assert.equal(pair[0].body.resultId,pair[1].body.resultId);
    assert.equal(pair[0].body.version,4);
    for (const {body} of pair) {
      assert.deepEqual(Object.keys(body).sort(),[
        "alreadySubmitted","assessmentId","resultId","resultUrl","status","submittedAt","version",
      ]);
    }
    assert.equal(await db.resultCurvePoint.count({where:{resultId:pair[0].body.resultId}}),18);

    const next = await db.assessment.create({data:{...sample,userId}});
    id = next.id;
    const [submitted,edited] = await Promise.all([
      call({version:1}),
      call({version:1,step:"weight",data:{currentWeightKg:66}},seeds.FREE_SESSION_ID,PATCH),
    ]);
    assert.deepEqual([submitted.status,edited.status].sort(),[200,409]);
    if (edited.status===200) {
      assert.equal(submitted.body.error.code,"VERSION_CONFLICT");
      assert.equal(await db.result.count({where:{assessmentId:id}}),0);
      assert.equal((await call({version:2})).status,200);
    } else assert.equal(edited.body.error.code,"ASSESSMENT_LOCKED");
    const final = await db.assessment.findUniqueOrThrow({where:{id},include:{result:true}});
    assert.equal(+final.result.weightChangeKg,60-Number(final.currentWeightKg));
    assert.equal(+final.result.computedAt,+final.submittedAt);

    id = (await db.assessment.create({data:{...sample,userId,primaryGoal:"maintain_weight",targetWeightKg:65}})).id;
    assert.equal((await call({version:1})).status,200);
    const flat = await db.result.findUniqueOrThrow({where:{assessmentId:id},include:{curvePoints:true}});
    assert.equal(flat.durationDays,null);
    assert.equal(flat.targetDate,null);
    assert.equal(flat.curvePoints.length,1);
    id=(await db.assessment.create({data:{...sample,userId,primaryGoal:"maintain_weight",
      age:100,heightCm:90,currentWeightKg:25,targetWeightKg:25,activityLevel:"sedentary"}})).id;
    assert.equal((await call({version:1})).status,200);
    assert.equal((await report(userId,id)).access,"preview");
    await db.subscription.updateMany({where:{userId},data:{startsAt:new Date(Date.now()-1000),expiresAt:new Date(Date.now()+60000)}});
    const {details}=await report(userId,id);
    assert.equal(details.maintenanceFloorApplied,true);
    assert.equal(details.dailyAdjustmentKcal,1018);
    assert.equal(details.estimatedWeeklyRateKg,null);
    assert.equal(details.curve.length,1);
    assert.equal((await report(userId,flat.assessmentId)).details.estimatedWeeklyRateKg,0);
    console.log("Rollback, retry and intake floor passed");
    console.log("Submission validation, duplicate submit, edit race and maintenance passed");
  } finally {
    await db.$disconnect();
  }
}
