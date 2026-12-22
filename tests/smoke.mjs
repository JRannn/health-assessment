import { spawn } from "node:child_process";
import { once } from "node:events";
import assert from "node:assert/strict";
import { setTimeout as pause } from "node:timers/promises";
import { createServer } from "node:net";

const probe = createServer();
probe.listen(0, "127.0.0.1");
await once(probe, "listening");
const { port } = probe.address();
await new Promise(resolve => probe.close(resolve));
const base = "http://127.0.0.1:" + port;
const server = spawn(process.execPath, [
  "node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", String(port),
], { stdio: "inherit", windowsHide: true });

try {
  let health;
  for (let i = 0; i < 60 && server.exitCode === null; i++) {
    try {
      health = await fetch(base + "/api/health", { signal: AbortSignal.timeout(3000) });
      break;
    } catch {
      await pause(250);
    }
  }
  assert.equal(health?.status, 200);
  assert.deepEqual(await health.json(), { status: "ok" });
  const page = await fetch(base, { signal: AbortSignal.timeout(5000) });
  assert.equal(page.status, 200);
  assert.match(await page.text(), /健康测评/);
  console.log("首页及存活探针通过");
  if (process.argv.includes("--persistence")) {
    assert.match(process.env.DATABASE_URL ?? "", /^postgresql:\/\/postgres:[a-f0-9]{48}@127\.0\.0\.1:\d+\/health_test$/);
    const headers = {"Content-Type":"application/json",origin:process.env.APP_ORIGIN};
    const session = await fetch(base+"/api/sessions",{method:"POST",headers,body:"{}"});
    assert.equal(session.status,201);
    headers.cookie = session.headers.get("set-cookie").split(";")[0];
    const {currentAssessment:{id}} = await session.json();
    const path = base+"/api/assessments/"+id;
    const patch = await fetch(path,{method:"PATCH",headers,
      body:JSON.stringify({step:"age",data:{age:32},version:1})});
    assert.equal(patch.status,200);
    assert.equal((await patch.json()).version,2);
    const restored = await fetch(base+"/api/sessions/current",{headers});
    assert.equal((await restored.json()).currentAssessment.id,id);
    const detail = await fetch(path,{headers});
    assert.equal((await detail.json()).answers.age,32);
    const conflict = await fetch(base+"/api/assessments",{method:"POST",headers,body:"{}"});
    assert.equal(conflict.status,409);
    let version = 2;
    for (const [step,data] of [
      ["goal",{primaryGoal:"lose_weight"}],["gender",{gender:"female"}],
      ["height",{heightCm:170}],["weight",{currentWeightKg:65}],
      ["target_weight",{targetWeightKg:60}],["activity",{activityLevel:"moderate"}],
    ]) {
      const saved = await fetch(path,{method:"PATCH",headers,body:JSON.stringify({step,data,version})});
      assert.equal(saved.status,200);
      version = (await saved.json()).version;
    }
    const submit = await fetch(path+"/submit",{method:"POST",headers,body:JSON.stringify({version})});
    assert.equal(submit.status,200);
    const receipt = await submit.json();
    assert.equal(receipt.version,9);
    assert.equal(receipt.alreadySubmitted,false);
    const auth = headers;
    const report = base + receipt.resultUrl;
    const read = async url => {
      const response = await fetch(url,{headers:auth,signal:AbortSignal.timeout(5000)});
      assert.equal(response.status,200);
      return response.json();
    };
    assert.equal((await read(report)).access,"preview");
    const {plans} = await read(base+"/api/plans");
    const purchase = {method:"POST",headers:auth,
      body:JSON.stringify({planCode:plans[0].code,eventId:"http_test_event"})};
    const first = await fetch(base+"/pay",purchase);
    assert.equal(first.status,201);
    const second = await fetch(base+"/api/pay",purchase);
    assert.equal(second.status,200);
    assert.deepEqual((await second.json()).subscription,(await first.json()).subscription);
    assert.equal((await read(base+"/api/subscription")).active,true);
    const unlocked = await read(report);
    assert.equal(unlocked.access,"full");
    assert.equal(unlocked.details.curve.length,18);
    assert.equal(unlocked.summary.bmi,22.49);
    assert.equal(unlocked.details.dailyKcal,1830);
    assert.equal(unlocked.details.durationDays,118);
  }
} finally {
  if (server.exitCode === null) server.kill();
}
