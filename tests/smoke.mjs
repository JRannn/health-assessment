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
} finally {
  if (server.exitCode === null) server.kill();
}
