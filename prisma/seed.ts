import { createHash, randomBytes } from "node:crypto";
import { PrismaClient } from "@prisma/client";

import { resultRecord } from "../src/server/resultRecord.ts";
import type { HealthResult } from "../src/shared/health";

const plan = {code:"demo_30d", name:"30 天体验会员", durationDays:30, priceCents:2499, currency:"SGD"};
const day = 86400000;
const hash = (token: string) => createHash("sha256").update(token).digest("hex");

// Design example A. Replace this fixture with the shared evaluator in stage 3.
function example(now: Date): HealthResult {
  const date = (offset: number) => new Date(Math.floor(+now / day) * day + offset * day).toISOString().slice(0,10);
  const weights = [65,64.70,64.41,64.11,63.81,63.51,63.22,62.92,62.62,62.32,62.03,61.73,61.43,61.14,60.84,60.54,60.24,60];
  const offsets = [...Array.from({length:17}, (_,i) => i * 7), 118];
  return {
    algorithmVersion:"health-eval@1.0.0",
    bmi:22.49, bmiCategory:"normal" as const, bmrKcal:1392, tdeeKcal:2157,
    dailyKcal:1830, dailyAdjustmentKcal:-327, estimatedWeeklyRateKg:0.30,
    weightChangeKg:-5, durationDays:118, targetDate:date(118),
    curve:offsets.map((dayOffset,i) => ({
      dayOffset, date:date(dayOffset),
      weightKg:weights[i],
    })),
  };
}

export async function seed(db: PrismaClient, now = new Date()) {
  return db.$transaction(async tx => {
    await tx.plan.upsert({where:{code:plan.code},create:plan,update:{...plan,isActive:true}});
    const output: Record<string,string> = {};
    const expiresAt = new Date(+now + plan.durationDays*day);
    for (const role of ["FREE","PAID"]) {
      const id = "da272948-180c-49c8-8e63-aa5e06a8c20" + (role==="FREE" ? "1" : "2");
      const user = await tx.user.upsert({where:{id},create:{id},update:{}});
      const userId = user.id;
      if (role==="FREE" && await tx.subscription.count({where:{userId,status:"active",expiresAt:{gt:now}}})) {
        throw new Error("免费样例已开通会员，请在空白演示库重新生成，避免改写支付记录");
      }
      const token = "ses_" + randomBytes(32).toString("base64url");
      const session = {tokenHash:hash(token),expiresAt,revokedAt:null,lastSeenAt:now};
      await tx.session.upsert({where:{id},create:{id,userId,...session},update:session});
      const assessment = await tx.assessment.upsert({
        where:{id}, update:{}, create:{
          id,userId,version:9,status:"completed",submittedAt:now,
          primaryGoal:"lose_weight",gender:"female",age:32,heightCm:170,
          currentWeightKg:65,targetWeightKg:60,activityLevel:"moderate",
          result:{create:resultRecord(example(now),now)},
        },
      });
      if (role==="PAID") {
        const eventId = "evt_seed_paid_0001";
        const event = await tx.paymentEvent.upsert({where:{eventId},update:{},create:{
          eventId,userId,planCode:plan.code,amountCents:plan.priceCents,currency:plan.currency,
        }});
        if (event.userId!==userId || event.planCode!==plan.code) throw new Error("演示事件冲突");
        const window = {startsAt:now,expiresAt,status:"active" as const};
        await tx.subscription.upsert({where:{paymentEventId:event.id},update:window,
          create:{userId,planCode:plan.code,paymentEventId:event.id,...window}});
      }
      output[role+"_SESSION_ID"]=token;
      output[role+"_ASSESSMENT_ID"]=assessment.id;
    }
    return output;
  });
}

if (import.meta.main) {
  if (process.env.ALLOW_MOCK_PAY!=="true") throw new Error("仅在演示库启用 ALLOW_MOCK_PAY=true 后执行");
  const db = new PrismaClient();
  try {
    const result = await seed(db);
    for (const [key,value] of Object.entries(result)) console.log(key+"="+value);
  } finally {
    await db.$disconnect();
  }
}
