import { createHash, randomBytes } from "node:crypto";
import { PrismaClient } from "@prisma/client";

import { resultRecord } from "../src/server/resultRecord.ts";
import { evaluateHealth } from "../src/domain/algorithm/index.ts";

const plan = {code:"demo_30d", name:"30 天体验会员", durationDays:30, priceCents:2499, currency:"CNY"};
const day = 86400000;
const hash = (token: string) => createHash("sha256").update(token).digest("hex");

const sample = {
  primaryGoal:"lose_weight",gender:"female",age:32,heightCm:170,
  currentWeightKg:65,targetWeightKg:60,activityLevel:"moderate",
} as const;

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
          ...sample,
          result:{create:resultRecord(evaluateHealth(sample,now),now)},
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
