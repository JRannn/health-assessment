import { chromium } from "@playwright/test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { setTimeout as pause } from "node:timers/promises";
import assert from "node:assert/strict";

export async function browserTest() {
  assert.match(process.env.DATABASE_URL??"",/^postgresql:\/\/postgres:[a-f0-9]{48}@127\.0\.0\.1:\d+\/health_test$/);
  const probe = createServer();
  probe.listen(0,"127.0.0.1");
  await once(probe,"listening");
  const {port} = probe.address();
  await new Promise(resolve=>probe.close(resolve));
  const base = "http://127.0.0.1:"+port;
  const server = spawn(process.execPath,["node_modules/next/dist/bin/next","start","-H","127.0.0.1","-p",String(port)],{
    env:{...process.env,APP_ORIGIN:base},stdio:"inherit",windowsHide:true,
  });
  let browser;
  try {
    browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||(process.platform==="win32"?"chrome":undefined)});
    for(let i=0;i<50;i++){
      try{if((await fetch(base+"/api/health")).ok)break}catch{}
      await pause(200);
    }
    for(const mobile of [false,true]){
      const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1440,height:900}});
      page.setDefaultTimeout(9000);
      const click = async text=>page.getByRole("button",{name:text}).first().click();
      const snap = async name=>{
        await page.screenshot({path:"test-results/"+(mobile?"mobile":"desktop")+"-"+name+".png",fullPage:true});
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      };
      const errors=[];
      page.on("pageerror",err=>errors.push(err.message));
      try {
        await page.goto(base);
        await page.getByRole("button",{name:/开始测评/}).waitFor();
        await snap("home");
        await click(/开始测评/);
        await click(mobile?/维持体重/:/减重/);
        await click(/改善体态/);
        await snap("goal");
        await click(/下一步/);
        await click(/女性/);
        await click(/下一步/);
        await page.getByLabel("年龄").fill("32");
        await click(/下一步/);
        await page.getByLabel("身高").waitFor();
        await page.reload();
        await click(/继续测评/);
        await page.getByLabel("身高").fill("170");
        await click(/^in$/);
        await click(/^cm$/);
        assert.equal(await page.getByLabel("身高").inputValue(),"170");
        await click(/下一步/);
        await page.getByLabel("当前体重").fill("65");
        await click(/下一步/);
        if(!mobile){
          await page.getByLabel("目标体重").fill("70");
          await page.getByText(/目标需要比当前体重/).waitFor();
          await page.getByLabel("目标体重").fill("60");
          await click(/下一步/);
        }
        await click(/返回/);
        assert.equal(await page.getByLabel(mobile?"当前体重":"目标体重").inputValue(),mobile?"65":"60");
        await click(/下一步/);
        await click(/每周 3/);
        await click(/提交并生成/);
        await page.getByText("免费报告").waitFor();
        await snap("preview");
        await click(/解锁完整报告/);
        await page.getByRole("dialog").waitFor();
        await snap("pay");
        await click(/确认模拟支付/);
        await page.getByText("会员报告").waitFor();
        await page.reload();
        await page.getByText("会员报告").waitFor();
        assert.equal(await page.locator(".report svg").count(),mobile?0:1);
        await snap("full");
        await click(/重新测评/);
        await page.getByText("你最想先改变什么？").waitFor();
        assert.deepEqual(errors,[]);
        console.log(mobile?"Mobile maintenance passed":"Desktop weight loss passed");
      }catch(e){
        console.error(await page.locator("body").innerText(),errors);
        await snap("failure");
        throw e;
      }finally{await page.close()}
    }
  } finally {
    await browser?.close();
    if(server.exitCode===null) server.kill();
  }
}
