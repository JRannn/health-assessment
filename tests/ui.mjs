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
      const page=await browser.newPage({hasTouch:mobile,viewport:mobile?{width:390,height:844}:{width:1440,height:900}});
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
        await page.getByText("你最想先改变什么？").waitFor();
        assert.equal(await page.locator("#membership").count(),0);
        await page.waitForTimeout(650);
        await snap("home");
        async function visibleBelowHeader(selector){
          await page.waitForTimeout(680);
          const {top,bottom,bar,h}=await page.locator(selector).evaluate(el=>{
            const {top,bottom}=el.getBoundingClientRect();
            return {top,bottom,bar:document.querySelector("header").getBoundingClientRect().bottom,h:innerHeight};
          });
          assert.ok(top>=bar-1&&bottom<=h,selector+" "+JSON.stringify({top,bottom,bar,h}));
        }
        const gap=()=>page.evaluate(()=>document.querySelector(".stack").getBoundingClientRect().top-document.querySelector("header").getBoundingClientRect().bottom);
        const exposed=await page.locator(".quiz .sheetTitle").evaluate(el=>innerHeight-el.getBoundingClientRect().bottom);
        assert.ok(exposed>=0&&exposed<page.viewportSize().height*.021);
        assert.equal(await page.locator(".results>.sheetTitle").evaluate(el=>getComputedStyle(el).color),await page.locator(".quiz .sheetTitle span").first().evaluate(el=>getComputedStyle(el).color));
        const cdp=mobile?await page.context().newCDPSession(page):null;
        async function flick(from,to,wait=450){
          const send=(type,y)=>cdp.send("Input.dispatchTouchEvent",{type,touchPoints:y==null?[]:[{x:174,y}]});
          await send("touchStart",from);
          for(let i=1;i<=4;i++)await send("touchMove",from+(to-from)*i/4);
          await send("touchEnd");
          await page.waitForTimeout(wait);
        }
        if(mobile){
          const before=await gap();
          await flick(710,310);
          assert.ok(Math.abs(before-await gap()-400)<4);
          await flick(730,70);
        }else await page.mouse.wheel(0,Math.round(await gap()));
        await page.waitForFunction(()=>Math.abs(document.querySelector(".stack").getBoundingClientRect().top-document.querySelector("header").getBoundingClientRect().bottom)<2);
        assert.equal(await page.getByRole("button",{name:/开始测评|继续测评/}).count(),0);
        await click(mobile?/维持体重/:/减重/);
        await click(/改善体态/);
        await snap("goal");
        let release;
        const gate=new Promise(resolve=>{release=resolve});
        await page.route("**/api/assessments/*",async route=>{
          if(route.request().method()==="PATCH")await gate;
          await route.continue();
        },{times:1});
        if(mobile){
          const height=await page.locator(".quiz .sheetBody").evaluate(el=>el.offsetHeight);
          await flick(500,350,80);
          assert.ok(Math.abs(await gap())<2);
          assert.ok(Math.abs(await page.locator(".quiz .sheetBody").evaluate(el=>el.offsetHeight)-height+150)<4);
        }else {
          await page.locator(".advance").scrollIntoViewIfNeeded();

          const body=page.locator(".quiz .sheetBody");
          const height=await body.evaluate(el=>el.offsetHeight);
          const thumb=await page.locator(".scrollRail>div").boundingBox();
          const x=thumb.x+thumb.width/2,y=thumb.y+thumb.height/2;
          const startY=await page.evaluate(()=>scrollY);
          await page.mouse.move(x,y);
          await page.mouse.down();
          await page.mouse.move(x,y+22,{steps:5});
          await page.waitForFunction(h=>document.querySelector(".quiz .sheetBody").offsetHeight<h-30,height);
          assert.equal(await page.evaluate(()=>scrollY),startY);
          assert.ok(await body.evaluate(el=>{
            const box=el.getBoundingClientRect();
            const edge=document.elementsFromPoint(innerWidth/2,box.bottom-2);
            return edge.includes(el.querySelector(".panel"))&&Math.abs(el.closest(".sheet").nextElementSibling.getBoundingClientRect().top-box.bottom)<2;
          }));
          await page.mouse.move(x,y,{steps:5});
          await page.mouse.up();
          await page.waitForFunction(h=>Math.abs(document.querySelector(".quiz .sheetBody").offsetHeight-h)<2,height);
          for(const [x,y,delta,offset] of [[720,32,40,40],[8,400,40,80],[720,325,40,120],[720,100,-40,80]]){
            await page.mouse.move(x,y);
            await page.mouse.wheel(0,delta);
            await page.waitForFunction(([h,d])=>Math.abs(document.querySelector(".quiz .sheetBody").offsetHeight-h+d)<=2,[height,offset]);
          }
        }
        await page.waitForTimeout(720);
        assert.equal(await page.locator(".quiz .sheetBody").evaluate(el=>el.style.gridTemplateRows),"");
        assert.ok(await page.locator(".advance").getByText("点击继续",{exact:false}).isVisible());
        try {
          if(mobile)await click(/点击继续/);
          else {
            const thumb=await page.locator(".scrollRail>div").boundingBox();
            await page.mouse.move(thumb.x+4,thumb.y+8);
            await page.mouse.down();
            await page.mouse.move(thumb.x+4,thumb.y+160,{steps:12});
            await page.mouse.up();
          }
          await page.getByRole("button",{name:/女性/}).first().waitFor({timeout:3000});
          await click(/女性/);
          await click(/点击继续/);
          await page.getByLabel("年龄").waitFor({timeout:3000});
        } finally {release()}
        const ruler=page.getByRole("slider");
        await ruler.waitFor();
        await page.waitForTimeout(600);
        const box=await ruler.boundingBox();
        await page.mouse.move(box.x+100,box.y+10);
        await page.mouse.down();
        await page.mouse.move(box.x+70,box.y+10,{steps:5});
        await page.mouse.up();
        assert.equal(await page.getByLabel("年龄").inputValue(),"35");
        await page.getByLabel("年龄").fill("32");
        if(!mobile){
          const initial=await page.locator(".quiz .sheetBody").evaluate(el=>el.offsetHeight);
          for(const [target,offset] of [[ruler,30],[page.getByLabel("年龄"),60]]){
            await target.hover();
            await page.mouse.wheel(0,30);
            await page.waitForFunction(([h,d])=>Math.abs(document.querySelector(".quiz .sheetBody").offsetHeight-h+d)<=2,[initial,offset]);
          }
          assert.equal(await page.getByLabel("年龄").inputValue(),"32");
          await page.mouse.wheel(0,-60);
          await page.waitForFunction(h=>document.querySelector(".quiz .sheetBody").offsetHeight===h,initial);
        }
        await page.getByLabel("年龄").press("Enter");
        await page.getByLabel("身高").waitFor();
        await visibleBelowHeader(".quiz .sheetTitle");
        if(mobile)await click(/年龄.*32.*编辑/);
        else {
          await page.waitForTimeout(620);
          await page.locator(".stack").evaluate(el=>el.scrollIntoView());
          await page.evaluate(()=>window.scrollBy(0,35));
          await page.mouse.wheel(0,-120);
          await page.waitForTimeout(300);
          assert.ok(await page.getByLabel("身高").isVisible());
          assert.ok(Math.abs(await gap())<2);
          assert.ok(await page.locator(".quiz .sheetBody").evaluate(el=>el.offsetHeight<el.firstElementChild.scrollHeight-50));
          await page.waitForTimeout(450);
          assert.equal(await page.locator(".quiz .sheetBody").evaluate(el=>el.style.gridTemplateRows),"");
          const remainingHeight=await page.locator(".quiz .sheetBody").evaluate(el=>el.offsetHeight);
          await page.mouse.wheel(0,-Math.round(remainingHeight*.7));
          await page.getByLabel("年龄").waitFor();
          for(const title of ["性别","目标"]){
            await page.mouse.wheel(0,-700);
            await page.locator(".quiz .sheetTitle").filter({hasText:title}).waitFor();
            assert.ok(Math.abs(await gap())<2);
          }
          await page.mouse.wheel(0,-100);
          await page.waitForFunction(()=>document.querySelector(".stack").getBoundingClientRect().top-document.querySelector("header").getBoundingClientRect().bottom>90);
          await click(/点击继续/);
          await page.getByRole("button",{name:/女性/}).first().waitFor();
          await click(/点击继续/);
          await page.getByLabel("年龄").waitFor();
        }
        assert.equal(await page.getByLabel("年龄").inputValue(),"32");
        await page.getByLabel("年龄").fill("33");
        await click(/点击继续/);
        await page.getByRole("button",{name:/年龄.*33.*编辑/}).waitFor();
        await page.getByText("正在保存…",{exact:true}).first().waitFor({state:"hidden"});
        await page.reload();
        await page.getByLabel("身高").waitFor();
        await page.getByLabel("身高").fill("170");
        await click(/^in$/);
        await click(/^cm$/);
        assert.equal(await page.getByLabel("身高").inputValue(),"170");
        await click(/点击继续/);
        await page.getByLabel("当前体重").fill("400");
        await click(/^lb$/);
        assert.equal(await page.getByLabel("当前体重").inputValue(),"881.8");
        assert.equal(await page.locator(".quiz form").getAttribute("data-ready"),"false");
        await click(/^kg$/);
        assert.equal(await page.getByLabel("当前体重").inputValue(),"400");
        await page.getByLabel("当前体重").fill("65");
        await click(/点击继续/);
        if(!mobile){
          await page.getByLabel("目标体重").fill("70");
          await page.getByText(/目标需要比当前体重/).waitFor();
          await page.getByLabel("目标体重").fill("60");
          await click(/点击继续/);
        }
        if(!mobile){
          await page.getByText("正在保存…",{exact:true}).first().waitFor({state:"hidden"});
          await click(/性别.*编辑/);
          await page.locator(".sheetTitle").filter({hasText:"60 kg"}).waitFor();
          assert.match(await page.locator(".privacy").innerText(),/6 \/ 7/);
          await click(/目标.*编辑/);
          await visibleBelowHeader(".quiz .sheetTitle");
          await click(/维持体重/);
          assert.equal(await page.locator(".sheetTitle").filter({hasText:"目标体重"}).count(),0);
          assert.match(await page.locator(".privacy").innerText(),/5 \/ 6/);
          await click(/减重/);
          for(const title of ["目标","性别","年龄","身高","当前体重","目标体重"]){
            await page.locator(".quiz .sheetTitle").filter({hasText:title}).waitFor();
            await click(/点击继续/);
          }
        }
        await click(mobile?/当前体重.*编辑/:/目标体重.*编辑/);
        assert.equal(await page.getByLabel(mobile?"当前体重":"目标体重").inputValue(),mobile?"65":"60");
        await click(/点击继续/);
        await click(/每周 3/);
        await click(/提交并生成/);
        await page.getByText("免费报告").waitFor();
        await visibleBelowHeader(".report .eyebrow");
        assert.equal(await page.locator(".demoData").textContent(),"");
        await page.locator("#membership").getByText(/¥24.99/).waitFor();
        assert.equal(await page.getByText(/示例数据/).count(),0);
        assert.equal(await page.locator(".energy").count(),0);
        assert.equal(await page.getByRole("button",{name:/暂停动效|继续动效/}).count(),0);
        await page.locator(".frost").waitFor();
        const score=page.locator(".report .score");
        await score.scrollIntoViewIfNeeded();
        assert.equal(await score.evaluate(el=>getComputedStyle(el).backgroundColor),"rgba(0, 0, 0, 0)");
        await page.waitForTimeout(1200);
        await page.locator(".report").screenshot({path:"test-results/"+(mobile?"mobile":"desktop")+"-baseline.png"});
        assert.equal(await page.locator(".report .forecast").count(),0);
        await snap("preview");
        await click(/订阅并解锁/);
        await page.getByRole("dialog").waitFor();
        await snap("pay");
        await click(/确认模拟支付/);
        await page.getByText("会员报告").waitFor();
        await page.reload();
        await page.getByText("会员报告").waitFor();
        await visibleBelowHeader(".report .eyebrow");
        assert.equal(await page.locator(".report svg[role=img]").count(),1);
        assert.equal(await page.locator(".example").count(),0);
        await page.locator(".energy").scrollIntoViewIfNeeded();
        await page.waitForTimeout(1600);
        assert.equal(await page.getByRole("button",{name:/暂停动效|继续动效/}).count(),0);
        if(!mobile){
          const glow=page.locator(".report svg[role=img]");
          await glow.scrollIntoViewIfNeeded();
          await page.waitForFunction(()=>parseFloat(getComputedStyle(document.querySelector(".trail")).offsetDistance)>2);
        }
        await page.getByText(mobile?"体重维持参考线":"体重变化预测").waitFor();
        assert.ok(await page.locator(".forecast polyline").evaluate(line=>line.getTotalLength()>0));
        await page.locator(".forecast").scrollIntoViewIfNeeded();
        await page.waitForTimeout(1550);
        await page.locator(".forecast").screenshot({path:"test-results/"+(mobile?"mobile":"desktop")+"-curve.png"});
        await snap("full");
        await click(/重新测评/);
        await click(/留在当前报告/);
        await page.getByText("会员报告").waitFor();
        await click(/重新测评/);
        await click(/确认重新测评/);
        await page.getByText("你最想先改变什么？").waitFor();
        await click(/减重/);
        await page.route("**/api/assessments/*",route=>route.abort(),{times:1});
        await click(/点击继续/);
        await page.getByText(/此题未能保存/).waitFor();
        assert.equal(await page.getByRole("button",{name:/减重/}).first().getAttribute("aria-pressed"),"true");
        await click(/点击继续/);
        await page.getByRole("button",{name:/女性/}).first().waitFor();
        await page.locator("header").getByText("正在保存…").waitFor({state:"hidden"});
        if(mobile){
          await click(/男性/);
          await click(/点击继续/);
          const patches=[];
          page.on("request",req=>{if(req.method()==="PATCH")patches.push(req.postDataJSON().step)});
          for(const [label,value] of [["年龄","92"],["身高","228.8"],["当前体重","190.6"],["目标体重","141.7"]]){
            const field=page.getByLabel(label);
            await field.waitFor();
            await page.waitForTimeout(650);
            const slider=page.locator(".quiz .ruler");
            await slider.scrollIntoViewIfNeeded();
            const n=patches.length;
            const swipe=async(dx,dy)=>{
              const {x,y,width,height}=await slider.boundingBox();
              for(let i=0;i<=5;i++){
                await cdp.send("Input.dispatchTouchEvent",{type:i?"touchMove":"touchStart",
                  touchPoints:[{x:x+width/2+dx*i/5,y:y+height/2+dy*i/5}]});
              }
              await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
              await page.waitForTimeout(120);
            };
            await swipe(0,-110);
            await swipe(10,-110);
            assert.equal(await field.inputValue(),"");
            assert.equal(await page.locator(".quiz form").getAttribute("data-ready"),"false");
            assert.equal(patches.length,n);
            if(label==="年龄"){
              await swipe(-30,0);
              assert.equal(await field.inputValue(),"35");
              await swipe(10,-55);
              assert.equal(await field.inputValue(),"35");
              await field.fill("");
            }
            if(label==="目标体重"){
              await field.fill("50");
              await page.getByText(/目标 BMI 超出/).waitFor();
              assert.equal(await page.locator(".quiz form").getAttribute("data-ready"),"false");
            }
            await field.fill(value);
            await click(/点击继续/);
          }
          await click(/几乎不运动/);
          await page.getByText(/预计周期超过/).waitFor();
          assert.ok(await page.getByRole("button",{name:/提交并生成/}).isDisabled());
          await click(/核对目标体重/);
          await page.getByLabel("目标体重").waitFor();
          assert.equal(await page.getByLabel("目标体重").inputValue(),"141.7");
          await page.getByLabel("目标体重").fill("180");
          await click(/点击继续/);
          await click(/几乎不运动/);
          await click(/提交并生成/);
          await page.getByText("会员报告").waitFor();
          console.log("Touch axis, target BMI and duration correction passed");
        }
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
