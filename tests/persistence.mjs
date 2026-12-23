import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { POST as start } from "../src/app/api/sessions/route.ts";
import { GET as current } from "../src/app/api/sessions/current/route.ts";
import { POST as restart } from "../src/app/api/assessments/route.ts";
import { GET, PATCH } from "../src/app/api/assessments/[id]/route.ts";
import { db } from "../src/server/db.ts";

const origin = "https://assessment.test";
async function call(handler,headers={},id,body,raw=false) {
  const method = handler===PATCH ? "PATCH" : handler===GET || handler===current ? "GET" : "POST";
  const req = new Request(origin+"/api/test",{method,
    headers:{origin,"Content-Type":"application/json",...headers},
    body:method==="GET" ? undefined : raw ? body : JSON.stringify(body??{})});
  const res = await handler(req,{params:Promise.resolve({id})});
  const data = await res.json();
  assert.match(res.headers.get("cache-control"),/no-store/);
  assert.ok(res.headers.get("x-request-id"));
  if (!res.ok) assert.equal(res.headers.get("x-request-id"),data.requestId);
  return {status:res.status,data,cookie:res.headers.get("set-cookie")};
}

function error(result,status,code) {
  assert.equal(result.status,status);
  assert.equal(result.data.error.code,code);
}

export async function exercise(seeds) {
  try {
    const initial = await call(start);
    assert.equal(initial.status,201);
    for(const flag of ["HttpOnly","SameSite=Lax","Secure","Max-Age=2592000"]) assert.ok(initial.cookie.includes(flag));
    const {currentAssessment:{id}} = initial.data;
    const auth = {cookie:initial.cookie.split(";")[0]};
    const sessionId = auth.cookie.slice("sid=".length);
    const tokenHash = createHash("sha256").update(sessionId).digest("hex");
    const session = await db.session.findUniqueOrThrow({where:{tokenHash}});
    const again = await call(start,auth);
    for(const response of [initial,again,await call(current,auth),await call(current,{authorization:"Bearer "+sessionId})]){
      assert.ok([200,201].includes(response.status));
      assert.ok(!("sessionId" in response.data));
      assert.ok(!JSON.stringify(response.data).includes(sessionId));
    }
    assert.equal(again.status,200);
    assert.equal(again.data.currentAssessment.id,id);
    assert.equal(await db.session.count({where:{userId:session.userId}}),1);
    error(await call(current),401,"UNAUTHENTICATED");
    error(await call(restart,auth),409,"ASSESSMENT_IN_PROGRESS");
    const patch = (step,data,version) => call(PATCH,auth,id,{step,data,version});
    const height = (heightCm,version) => patch("height",{heightCm},version);
    const goal = (primaryGoal,version) => patch("goal",{primaryGoal},version);
    assert.equal((await patch("activity",{activityLevel:"moderate"},1)).data.nextStep,"goal");
    await goal("lose_weight",2);
    await patch("gender",{gender:"female"},3);
    await patch("age",{age:32},4);
    const restored = await call(current,auth);
    assert.equal(restored.data.currentAssessment.nextStep,"height");
    assert.equal(restored.data.currentAssessment.version,5);
    assert.deepEqual((await call(GET,auth,id)).data.answers,{
      primaryGoal:"lose_weight",secondaryGoals:[],gender:"female",age:32,activityLevel:"moderate",
    });
    const race = await Promise.all([height(170,5),height(171,5)]);
    const conflict = race.find(r=>r.status===409);
    error(conflict,409,"VERSION_CONFLICT");
    assert.equal(conflict.data.error.details.currentVersion,6);
    const winner = race[0].status===200 ? 170 : 171;
    assert.equal((await call(GET,auth,id)).data.answers.heightCm,winner);
    for (const v of [5,6]) assert.equal((await height(winner,v)).data.changed,false);
    const duplicate = await Promise.all([height(172,6),height(172,6)]);
    assert.deepEqual(duplicate.map(x=>x.data.changed).sort(),[false,true]);
    error(await height(172,5),409,"VERSION_CONFLICT");
    await patch("weight",{currentWeightKg:65},7);
    assert.equal((await patch("target_weight",{targetWeightKg:60},8)).data.canSubmit,true);
    const maintain = await goal("maintain_weight",9);
    assert.deepEqual(maintain.data.progress,{completed:6,total:6});
    error(await patch("target_weight",{targetWeightKg:65},10),400,"VALIDATION_ERROR");
    await patch("weight",{currentWeightKg:64},10);
    assert.equal((await call(GET,auth,id)).data.answers.targetWeightKg,64);
    assert.equal((await goal("gain_weight",11)).data.nextStep,"target_weight");
    assert.equal((await call(GET,auth,id)).data.answers.targetWeightKg,undefined);

    const other = {authorization:"Bearer "+seeds.PAID_SESSION_ID};
    assert.equal((await call(current,other)).data.subscription.active,true);
    error(await call(GET,other,id),404,"NOT_FOUND");
    const edit = {step:"age",data:{age:40},version:12};
    error(await call(PATCH,other,id,edit),404,"NOT_FOUND");
    error(await call(PATCH,other,seeds.PAID_ASSESSMENT_ID,edit),409,"ASSESSMENT_LOCKED");
    const retakes = await Promise.all([call(restart,other),call(restart,other)]);
    assert.deepEqual(retakes.map(r=>r.status).sort(),[201,409]);
    assert.equal((await call(current,other)).data.currentAssessment.id,retakes.find(r=>r.status===201).data.id);

    error(await call(GET,auth,"bad"),400,"VALIDATION_ERROR");
    error(await call(PATCH,{...auth,origin:"https://other.test"},id,edit),403,"CSRF_ORIGIN_MISMATCH");
    error(await call(PATCH,{...auth,"Content-Type":"text/plain"},id,edit),415,"UNSUPPORTED_MEDIA_TYPE");
    error(await call(PATCH,auth,id,"{",true),400,"INVALID_JSON");
    error(await call(PATCH,auth,id,"x".repeat(16385),true),413,"PAYLOAD_TOO_LARGE");
    for(const x of ['"170"','true','null','1e999','999','170.55','170,"__proto__":{}']) {
      error(await call(PATCH,auth,id,`{"version":12,"step":"height","data":{"heightCm":${x}}}`,true),400,"VALIDATION_ERROR");
    }
    assert.equal((await call(GET,auth,id)).data.version,12);
    await db.session.update({where:{tokenHash},data:{expiresAt:new Date(0)}});
    const expired = await call(current,auth);
    error(expired,401,"SESSION_EXPIRED");
    assert.match(expired.cookie,/Max-Age=0/);
    assert.equal((await call(start,auth)).status,201);
    await db.session.update({where:{tokenHash},data:{revokedAt:new Date()}});
    error(await call(current,auth),401,"UNAUTHENTICATED");
    console.log("Session, ownership, concurrency, recovery, validation and retake checks passed");
  } finally {
    await db.$disconnect();
  }
}
