import { randomBytes, createHash } from "node:crypto";
import { mkdtemp, cp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import { once } from "node:events";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import EmbeddedPostgres from "embedded-postgres";
import { PrismaClient } from "@prisma/client";

const probe = createServer();
probe.listen(0, "127.0.0.1");
await once(probe,"listening");
const {port} = probe.address();
await new Promise(resolve => probe.close(resolve));
const password = randomBytes(24).toString("hex");
const url = `postgresql://postgres:${password}@127.0.0.1:${port}/health_test`;
// Windows initdb embeds the share path in UTF-8 bootstrap SQL using the system code page.
const share = process.platform === "win32" ? await mkdtemp(join(tmpdir(),"health-share-")) : null;
if (share) await cp("node_modules/@embedded-postgres/windows-x64/native/share",share,{recursive:true});
const databaseDir = await mkdtemp(join(tmpdir(),"health-pg-"));
const pg = new EmbeddedPostgres({
  databaseDir, onLog:()=>{},
  user:"postgres", password, port, persistent:false, authMethod:"scram-sha-256",
  initdbFlags:["--locale=C","--encoding=UTF8",...(share ? ["-L",share] : [])],
  postgresFlags:["-h","127.0.0.1"],
});
const db = new PrismaClient({datasourceUrl:url});
function run(...args) {
  return execFileSync(process.execPath,args,{encoding:"utf8",windowsHide:true,
    env:{...process.env,DATABASE_URL:url,DIRECT_URL:url,ALLOW_MOCK_PAY:"true"}});
}
function seed() {
  const output = run("--import","tsx","prisma/seed.ts");
  return Object.fromEntries(output.trim().split(/\r?\n/).map(line => line.split("=")));
}
try { await pg.initialise(); } finally { if (share) await rm(share,{recursive:true}); }
await pg.start();
try {
  await pg.createDatabase("health_test");
  run("node_modules/prisma/build/index.js","migrate","deploy");
  run("node_modules/prisma/build/index.js","migrate","deploy");
  const first = seed();
  const second = seed();
  assert.notEqual(first.FREE_SESSION_ID,second.FREE_SESSION_ID);
  assert.equal(await db.user.count(),2);
  assert.equal(await db.session.count(),2);
  assert.equal(await db.assessment.count(),2);
  assert.equal(await db.result.count(),2);
  assert.equal(await db.resultCurvePoint.count(),36);
  assert.equal(await db.plan.count(),1);
  assert.equal(await db.paymentEvent.count(),1);
  assert.equal(await db.subscription.count(),1);
  for(const role of ["FREE","PAID"]) {
    const tokenHash = createHash("sha256").update(second[role+"_SESSION_ID"]).digest("hex");
    const session = await db.session.findUniqueOrThrow({where:{tokenHash}});
    const report = await db.assessment.findUniqueOrThrow({
      where:{id:second[role+"_ASSESSMENT_ID"]},
      include:{result:{include:{curvePoints:{orderBy:{dayOffset:"asc"}}}}}
    });
    assert.equal(report.userId,session.userId);
    assert.equal(await db.subscription.count({where:{userId:session.userId}}),role==="PAID"?1:0);
    const points = report.result.curvePoints;
    assert.equal(points.length,18);
    assert.equal(+points[1].weightKg,64.7);
    assert.equal(+points.at(-1).onDate,+report.result.targetDate);
    assert.equal(+report.result.computedAt,+report.submittedAt);
    assert.equal(+report.result.targetDate,Math.floor(+report.submittedAt/86400000)*86400000+118*86400000);
    assert.equal(points.at(-1).dayOffset,118);
    assert.equal(+points.at(-1).weightKg,60);
  }
  const {id:userId} = await db.user.create({data:{}});
  const draft = data => db.assessment.create({data:{userId,...data}});
  for(const data of [{age:17},{version:0},{heightCm:244},{currentWeightKg:301},
    {targetWeightKg:24},{status:"completed"},{submittedAt:new Date()},
    {primaryGoal:"maintain_weight",currentWeightKg:60,targetWeightKg:61}]) {
    await assert.rejects(draft(data),/23514|check constraint/i);
  }
  await draft({});
  await assert.rejects(draft({}),{code:"P2002"});
  const event = await db.paymentEvent.findFirstOrThrow();
  await assert.rejects(db.paymentEvent.create({data:{...event,id:undefined}}),{code:"P2002"});
  const sub = await db.subscription.findFirstOrThrow();
  await assert.rejects(db.subscription.update({where:{id:sub.id},data:{userId}}),{code:"P2003"});
  await assert.rejects(db.subscription.update({where:{id:sub.id},data:{expiresAt:sub.startsAt}}),/23514|check constraint/i);
  Object.assign(process.env,{DATABASE_URL:url,DIRECT_URL:url,APP_ORIGIN:"https://assessment.test",
    COOKIE_SECURE:"true",SESSION_TTL_DAYS:"30",MAX_BODY_BYTES:"16384"});
  const {exercise} = await import("./persistence.mjs");
  await exercise(second);
  const {payments} = await import("./payments.mjs");
  await payments(second);
  const {submission} = await import("./submission.mjs");
  await submission(second);
  if (process.argv.includes("--ui")) {
    const {browserTest} = await import("./ui.mjs");
    await browserTest();
  }
  if (process.argv.includes("--http")) {
    run("tests/smoke.mjs","--persistence");
    console.log("HTTP session, persistence and preview → /pay → full passed");
  }
  console.log("PostgreSQL 16: migration, reseed, entitlements and constraints passed");
} finally {
  await db.$disconnect();
  if (process.platform === "win32") {
    execFileSync("node_modules/@embedded-postgres/windows-x64/native/bin/pg_ctl.exe",
      ["stop","-D",databaseDir,"-m","fast","-t","10"],{windowsHide:true});
    await rm(databaseDir,{recursive:true,maxRetries:3});
  } else await pg.stop();
}
