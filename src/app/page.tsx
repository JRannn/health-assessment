"use client";

import { useEffect, useRef, useState } from "react";
import { patchSchema, stepsFor, type Step } from "../shared/questionnaire";
import { Question, labels, type Answers } from "./questions";
import { Results, type Report } from "./report";

interface Draft {
  id:string; version:number; status:"in_progress"|"completed"; nextStep:Step|null;
  answers:Answers; progress:{completed:number;total:number};
}
interface Plan {code:string;name:string;durationDays:number;priceCents:number;currency:string}
class Failure extends Error {
  constructor(readonly code:string,message:string){super(message)}
}
async function request<T>(url:string,method="GET",data?:unknown):Promise<T> {
  const response = await fetch("/api/"+url,{method,cache:"no-store",
    headers:{"Content-Type":"application/json"},body:JSON.stringify(data),signal:AbortSignal.timeout(15000)});
  const body = await response.json();
  if(!response.ok) throw new Failure(body.error.code,body.error.message);
  return body;
}
const messages:Record<string,string> = {
  TARGET_BMI_OUT_OF_RANGE:"目标体重与身高组合超出测评范围，请调整目标或核对身高。",
  GOAL_WEIGHT_CONFLICT:"目标体重与所选方向不符，请重新确认。",
  GOAL_INCOMPATIBLE_WITH_BMI:"当前体重不适合该目标，请重新选择。",
  PLAN_INFEASIBLE:"目前无法生成适合这一目标的计划，请核对身体数据或更换目标。",
  TARGET_DURATION_EXCEEDED:"预计周期超过两年，请尝试更近的阶段目标。",
  MOCK_PAY_DISABLED:"此环境未启用模拟支付，不会产生扣款。",
  VERSION_CONFLICT:"另一页面已修改答案，请重新读取后核对。",
  ASSESSMENT_LOCKED:"这份答卷已经提交，请重新读取报告。",
  SESSION_EXPIRED:"会话已过期，请重新开始。",
  UNAUTHENTICATED:"当前会话无效，请重新开始。",
};
const reloadCodes=["VERSION_CONFLICT","ASSESSMENT_LOCKED","ASSESSMENT_IN_PROGRESS","SESSION_EXPIRED","UNAUTHENTICATED"];

export default function Home(){
  const [draft,update] = useState<Draft>();
  const [step,go] = useState<Step>();
  const [report,show] = useState<Report>();
  const [plan,offer] = useState<Plan>();
  const [busy,wait] = useState("正在读取进度");
  const [error,warn] = useState({code:"",text:""});
  const dialog = useRef<HTMLDialogElement>(null);
  const lock = useRef(false);
  const path = "assessments/"+draft?.id;
  const route = stepsFor(draft?.answers.primaryGoal);
  const index = step?route.indexOf(step):0;

  async function run(label:string, action:()=>Promise<void>){
    if(lock.current) return;
    lock.current=true; wait(label); warn({code:"",text:""});
    try {await action()}
    catch(e) {
      const code=e instanceof Failure?e.code:"NETWORK";
      warn({code,text:messages[code]??(e instanceof Failure?e.message:"连接中断，请检查网络后重试。")});
    } finally {lock.current=false;wait("")}
  }

  async function load(id:string,resume=false){
    const row=await request<Draft>("assessments/"+id);
    if(row.status==="completed") {
      const result=await request<Report>("assessments/"+id+"/result");
      show(result);go(undefined);
    } else {
      show(undefined);
      go(resume?row.nextStep??"activity":undefined);
    }
    update(row);
  }
  useEffect(()=>{
    let live=true;
    request<{currentAssessment:Draft}>("sessions/current").then(async s=>{
      if(live) await load(s.currentAssessment.id);
    }).catch(e=>{
      if(live && !["UNAUTHENTICATED","SESSION_EXPIRED"].includes(e.code))
        warn({code:"INIT",text:"暂时无法读取进度，请重新加载。"});
    }).finally(()=>{if(live)wait("")});
    return ()=>{live=false};
  },[]);
  useEffect(()=>{window.scrollTo(0,0)},[step,report]);

  function start(){
    run("正在读取进度",async()=>{
      const s=await request<{currentAssessment:Draft}>("sessions","POST",{});
      await load(s.currentAssessment.id,true);
    });
  }
  function save(data:Answers){
    if(!step||!draft)return;
    const patch=patchSchema.safeParse({step,data,version:draft.version});
    if(!patch.success){warn({code:"INPUT",text:"请检查输入的数值和范围。"});return}
    run("正在保存",async()=>{
      const saved=await request<Draft>(path,"PATCH",patch.data);
      const answers={...draft.answers,...data};
      if(answers.primaryGoal==="maintain_weight")answers.targetWeightKg=answers.currentWeightKg;
      else if(draft.answers.primaryGoal==="maintain_weight")delete answers.targetWeightKg;
      update({...draft,...saved,answers});
      if(step!=="activity"||saved.nextStep){
        const next=stepsFor(answers.primaryGoal);
        go(next[next.indexOf(step)+1]??saved.nextStep??"activity");
        return;
      }
      wait("正在生成报告");
      await request(path+"/submit","POST",{version:saved.version});
      await load(draft.id);
    });
  }
  const pendingKey="payment-"+draft?.id;
  function open(){
    run("正在读取套餐",async()=>{
      const {plans}=await request<{plans:Plan[]}>("plans");
      if(!plans.length)throw new Failure("EMPTY","暂无可用套餐。");
      offer(plans[0]);dialog.current?.showModal();
    });
  }
  function purchase(){
    if(!plan||!draft)return;
    run("正在解锁",async()=>{
      const eventId=sessionStorage.getItem(pendingKey)??crypto.randomUUID();
      sessionStorage.setItem(pendingKey,eventId);
      await request("pay","POST",{planCode:plan.code,eventId});
      await load(draft.id);
      sessionStorage.removeItem(pendingKey);dialog.current?.close();
    });
  }
  const errorBox=error.text&&<div role="alert">{error.text}
    {(reloadCodes.includes(error.code)||error.code==="INIT")&&<button className="plain" onClick={()=>location.reload()}>重新加载</button>}
    {messages[error.code]&&step==="activity"&&!reloadCodes.includes(error.code)&&
      <button className="plain" onClick={()=>{go("goal");warn({code:"",text:""})}}>核对答案</button>}
  </div>;
  const welcome=!step&&!report;
  return <main>
    <header><div className="brand"><svg width="37" height="37" viewBox="0 0 40 40" aria-hidden="true"><rect width="40" height="40" rx="13" fill="#104e43"/><circle cx="26" cy="12" r="4" fill="#ff935d"/><path d="M7 28L16 14l9 14m-6 0 6-9 7 9" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinejoin="round"/></svg>睿迄科技</div>
      <span className="privacy">匿名测评　·　无需注册</span></header>
    <article className={welcome?"welcome":report?"results":"quiz"}>
      <aside aria-hidden="true">{!welcome&&<div className="side">
        <small>健康测评</small><h2>{report?"你的健康报告":labels[step!]}</h2>
        {step&&<div className="track">{route.map((s,i)=><i key={s} className={i<=index?"lit":""}/>)}</div>}
      </div>}</aside>
      <div className="content" aria-busy={!!busy}>
        {welcome?<><div className="eyebrow"><i/> 健康测评　/　约 60 秒</div>
          <h1>先看见，<br/>再改变<span>。</span></h1>
          <p>从身体数据到日常运动，回答几个简单的问题，了解你的健康基线和目标进度。</p>
          <ol>{["目标","身体数据","运动","报告"].map(t=><li key={t}>{t}</li>)}</ol>
          <button className="primary" disabled={!!busy} onClick={start}>{busy|| (draft?.progress.completed?"继续测评 · 已完成 "+draft.progress.completed+" / "+draft.progress.total:"开始测评")} <span>→</span></button>
          <small className="note">每步自动保存 · 可在此浏览器继续填写</small></>:
          report?<Results report={report} open={open} busy={!!busy} restart={()=>run("正在创建测评",async()=>{
            const row=await request<Draft>("assessments","POST",{});
            await load(row.id,true);
          })}/>:step&&draft&&<>
            <div className="row"><button disabled={!!busy} className="plain" onClick={()=>{go(route[index-1]);warn({code:"",text:""})}}>← 返回</button>
             <small>{index+1} / {route.length}　{busy||"自动保存"}</small></div>
            <progress max={route.length} value={index+1}/>
            {busy==="正在生成报告"?<div role="status"><h1>正在生成报告…</h1><p>正在计算健康基线和目标进度。</p></div>:
            <Question key={step} answers={draft.answers} step={step} send={save} busy={!!busy} last={step==="activity"}/>}</>}
        {!plan&&errorBox}
      </div>
    </article>
    <footer>仅供 18 岁及以上用户参考，测评结果不构成医疗建议。</footer>
    <dialog ref={dialog} onCancel={e=>{if(busy)e.preventDefault()}} onClose={()=>{offer(undefined);warn({code:"",text:""})}}>
      {plan&&<><small className="eyebrow">模拟支付 · 不会真实扣款</small><h2>解锁完整健康报告</h2>
        {report?.lockedFeatures?.map(f=><p key={f.key}>✓　{f.title}</p>)}
        <div className="row"><b>{plan.durationDays} 天会员</b><strong>{plan.currency} {(plan.priceCents/100).toFixed(2)}</strong></div>
        <button className="primary" disabled={!!busy} onClick={purchase}>{busy||"确认模拟支付"}</button>
        <button className="plain" disabled={!!busy} onClick={()=>dialog.current?.close()}>暂不解锁</button>{errorBox}</>}
    </dialog>
  </main>;
}
