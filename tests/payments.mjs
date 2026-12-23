import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { POST as pay } from "../src/app/api/pay/route.ts";
import { POST as alias } from "../src/app/pay/route.ts";
import { GET as plans } from "../src/app/api/plans/route.ts";
import { GET as subscription } from "../src/app/api/subscription/route.ts";
import { GET as result } from "../src/app/api/assessments/[id]/result/route.ts";
import { db } from "../src/server/db.ts";

export async function payments(seeds) {
  const planCode = "demo_30d";
  const free = seeds.FREE_SESSION_ID;
  const paid = seeds.PAID_SESSION_ID;
  const month = 30 * 86400000;
  async function request(route, expected, token = free, data, headers = {}, id = seeds.FREE_ASSESSMENT_ID) {
    const origin = process.env.APP_ORIGIN;
    const req = new Request(origin, {
      method:data ? "POST" : "GET", body:JSON.stringify(data),
      headers:{origin,"content-type":"application/json", ...(token ? {cookie:"sid="+token} : {}), ...headers},
    });
    const res = await route(req,{params:Promise.resolve({id})});
    const body = await res.json();
    assert.equal(res.status, expected, body.error?.code);
    assert.match(res.headers.get("cache-control"), /no-store/);
    return {body,cookie:res.headers.get("set-cookie")};
  }
  const order = {planCode,eventId:"evt_test_001"};
  try {
    process.env.ALLOW_MOCK_PAY = "false";
    assert.equal((await request(pay,403,free,order)).body.error.code,"MOCK_PAY_DISABLED");
    process.env.ALLOW_MOCK_PAY = "true";
    assert.equal((await request(plans,200,null)).body.plans[0].priceCents,2499);
    await request(pay,401,null,order);
    await request(result,401,null);
    await request(result,404,paid);
    await request(subscription,401,null);
    const draft = await db.assessment.findFirstOrThrow({
      where:{status:"in_progress",user:{sessions:{some:{tokenHash:createHash("sha256").update(paid).digest("hex")}}}},
    });
    await request(result,409,paid,undefined,{},draft.id);
    await request(pay,400,free,{planCode});
    await request(pay,400,free,{planCode,eventId:"bad"});
    await request(pay,400,free,order,{"Idempotency-Key":"evt_other_001"});
    await request(pay,404,free,{...order,planCode:"missing"});
    await db.plan.create({data:{code:"inactive",name:"test",isActive:false,durationDays:1,currency:"SGD",priceCents:0}});
    await request(pay,404,free,{...order,planCode:"inactive"});
    assert.equal((await request(plans,200,null)).body.plans.length,1);
    assert.equal(await db.paymentEvent.count(),1);
    const preview = (await request(result,200)).body;
    assert.equal(preview.access,"preview");
    assert.deepEqual(Object.keys(preview.summary).sort(),
      ["bmi","bmiCategory","currentWeightKg","targetDate","targetWeightKg","weightChangeKg"]);
    assert.doesNotMatch(JSON.stringify(preview),/dailyKcal|bmrKcal|tdeeKcal|dailyAdjustmentKcal|estimatedWeeklyRateKg|curve|durationDays|methodology|dayOffset|64\.7|subscription|details/);
    assert.equal((await request(subscription,200)).body.active,false);

    const tokenHash = createHash("sha256").update(free).digest("hex");
    const session = await db.session.update({where:{tokenHash},data:{expiresAt:new Date(Date.now()+86400000)}});
    const first = await request(alias,201,free,order);
    assert.match(first.cookie,/Max-Age=259[12]\d{3}/);
    const receipt = first.body.subscription;
    assert.equal(+new Date(receipt.expiresAt)-Date.parse(receipt.startsAt),month);
    assert.equal(first.body.idempotent,false);
    const full = (await request(result,200)).body;
    assert.equal(full.access,"full");
    assert.equal(full.resultId,preview.resultId);
    assert.deepEqual(full.summary,preview.summary);
    assert.equal(full.details.dailyKcal,1830);
    assert.equal(full.details.curve.length,18);
    assert.equal(full.details.curve[1].weightKg,64.7);
    assert.equal(full.subscription.expiresAt,receipt.expiresAt);
    assert.ok(full.methodology && !full.lockedFeatures);
    await request(pay,409,paid,order);
    const replay = await request(pay,200,free,{planCode},{"Idempotency-Key":order.eventId});
    assert.deepEqual(replay.body.subscription,receipt);
    assert.equal(replay.body.idempotent,true);

    await db.plan.update({where:{code:planCode},data:{isActive:false}});
    try {
      const retired = await request(alias,200,free,order);
      assert.equal(retired.body.idempotent,true);
      assert.deepEqual(retired.body.subscription,receipt);
      await request(pay,404,free,{planCode,eventId:"evt_retired_002"});
      await request(pay,409,paid,order);
      await request(pay,409,free,{...order,planCode:"inactive"});
      assert.equal(await db.subscription.count({where:{userId:session.userId}}),1);
    } finally {
      await db.plan.update({where:{code:planCode},data:{isActive:true}});
    }
    const repeat = {planCode,eventId:"evt_concurrent_001"};
    const races = await Promise.all(Array.from({length:5},async () => {
      const req = new Request(process.env.APP_ORIGIN,{method:"POST",headers:{
        "content-type":"application/json",authorization:"Bearer "+free,
      },body:JSON.stringify(repeat)});
      const res = await pay(req);
      assert.equal(res.headers.has("set-cookie"),false);
      return res.status;
    }));
    assert.deepEqual(races.sort(),[200,200,200,200,201]);
    await Promise.all(["renewal_1","renewal_2"].map(eventId=>request(pay,201,free,{eventId,planCode})));
    const latest = (await request(subscription,200)).body;
    assert.equal(Date.parse(latest.expiresAt),Date.parse(receipt.expiresAt)+3*month);
    assert.deepEqual((await request(pay,200,free,order)).body.subscription,receipt);
    assert.equal((await db.session.findUniqueOrThrow({where:{tokenHash}})).expiresAt.toISOString(),latest.expiresAt);
    const where = {userId:session.userId};
    assert.equal(await db.paymentEvent.count({where}),4);
    assert.equal(await db.subscription.count({where}),4);
    await db.subscription.updateMany({where,data:{startsAt:new Date(0),expiresAt:new Date(1)}});
    assert.deepEqual((await request(result,200)).body,preview);
    assert.equal((await request(subscription,200)).body.active,false);
    console.log("Payment replay, concurrent renewals, session extension, access and expiry passed");
  } finally {
    await db.$disconnect();
  }
}
