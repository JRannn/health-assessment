import { createHash, randomBytes } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { db } from "./db.ts";
import { ApiError, sidCookie } from "./http.ts";
import { progress } from "./assessments.ts";

const digest = (token: string) => createHash("sha256").update(token).digest("hex");

export async function authenticate(req: Request) {
  const auth = req.headers.get("authorization");
  const token = auth === null
    ? req.headers.get("cookie")?.match(/(?:^|;\s*)sid=([^;]+)/)?.[1]
    : auth.match(/^Bearer (\S+)$/i)?.[1];
  const denied = new ApiError(401,"UNAUTHENTICATED","请先建立会话");
  if (!token || !/^ses_[A-Za-z0-9_-]{43}$/.test(token)) throw denied;
  const session = await db.session.findUnique({where:{tokenHash:digest(token)}});
  if (!session || session.revokedAt) throw denied;
  if (+session.expiresAt <= Date.now()) throw new ApiError(401,"SESSION_EXPIRED","会话已过期");
  return {session,token};
}

export async function subscription(userId: string, now = new Date(), client: Prisma.TransactionClient = db) {
  const sub = await client.subscription.findFirst({
    where:{userId,status:"active",startsAt:{lte:now},expiresAt:{gt:now}},
    orderBy:{expiresAt:"desc"},select:{planCode:true,startsAt:true,expiresAt:true},
  });
  return {active:!!sub,startsAt:sub?.startsAt ?? null,planCode:sub?.planCode ?? null,expiresAt:sub?.expiresAt ?? null};
}

export async function sessionResponse(req: Request, create: boolean) {
  let identity;
  try {
    identity = await authenticate(req);
  } catch (e) {
    if (!create || !(e instanceof ApiError) || e.status!==401 || req.headers.has("authorization")) throw e;
  }
  if (identity) {
    const {session:{userId,expiresAt},token} = identity;
    const [assessment,access] = await Promise.all([
      db.assessment.findFirstOrThrow({where:{userId},orderBy:[{status:"asc"},{createdAt:"desc"},{id:"desc"}]}),
      subscription(userId),
    ]);
    return Response.json({sessionId:token,expiresAt,currentAssessment:progress(assessment),subscription:access});
  }
  const token = "ses_"+randomBytes(32).toString("base64url");
  const ttl = Number(process.env.SESSION_TTL_DAYS || 30)*86400;
  if (!Number.isSafeInteger(ttl) || ttl<=0) throw new Error("Invalid session TTL");
  const expiresAt = new Date(Date.now()+ttl*1000);
  const user = await db.user.create({
    data:{sessions:{create:{tokenHash:digest(token),expiresAt}},assessments:{create:[{}]}},
    include:{assessments:true},
  });
  return Response.json({sessionId:token,expiresAt,currentAssessment:progress(user.assessments[0]),
    subscription:{active:false,startsAt:null,planCode:null,expiresAt:null}},
    {status:201,headers:{"Set-Cookie":sidCookie(token,ttl)}});
}
