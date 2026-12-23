"use client";

import { useEffect, useRef, useState } from "react";
import { patchSchema, stepsFor, type Step } from "../shared/questionnaire";
import { Question, labels, summary, type Answers } from "./questions";
import { Results, type Report } from "./report";

interface Draft {
  id:string; version:number; status:"in_progress"|"completed"; nextStep:Step|null;
  validationCode?:string|null;
  activityIssues?:Record<string,string>;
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

function priceOf(plan:Plan){
  return new Intl.NumberFormat("zh-CN",{style:"currency",currency:plan.currency}).format(plan.priceCents/100);
}

function Membership({start,busy}:{start:()=>void;busy:boolean}){
  const [price,setPrice]=useState("读取套餐中…");
  useEffect(()=>{
    request<{plans:Plan[]}>("plans").then(({plans:[p]})=>{
      setPrice(p ? priceOf(p)+" / "+p.durationDays+" 天" : "暂无可用套餐");
    }).catch(()=>setPrice("套餐价格暂不可用"));
  },[]);
  return <>
    <section id="membership">
      <div><small>会员订阅</small><h2>完整健康报告</h2>
      <p>基础代谢与每日消耗估算<br/>每日摄入建议与估算依据<br/>增重或减重目标的体重预测曲线</p></div>
      <div><strong>{price}</strong>
      <button className="primary" disabled={busy} onClick={start}>订阅并解锁 <span>→</span></button>
      <small>模拟支付，不会真实扣款</small></div>
    </section>
  </>;
}

export default function Home(){
  const [draft,update] = useState<Draft>();
  const railDrag=useRef<{id:number;y:number;scale:number}|null>(null);
  const scrollChange=useRef(false);
  const [fraction,setFraction]=useState(0);
  const [step,go] = useState<Step>();
  const [report,show] = useState<Report>();
  const [plan,offer] = useState<Plan>();
  const [busy,wait] = useState("正在读取进度");
  const [error,warn] = useState({code:"",text:""});
  const dialog = useRef<HTMLDialogElement>(null);
  const lock = useRef(false);
  const path = "assessments/"+draft?.id;
  const [goalPreview,previewGoal]=useState<Answers["primaryGoal"]>();
  const route = stepsFor(step==="goal"&&goalPreview?goalPreview:draft?.answers.primaryGoal);
  const answered=route.filter(item=>draft&&summary(item,draft.answers)).length;
  const editGoal=useRef(false);
  const restartDialog=useRef<HTMLDialogElement>(null);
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

  async function load(id:string){
    const row=await request<Draft>("assessments/"+id);
    if(row.status==="completed") {
      const result=await request<Report>("assessments/"+id+"/result");
      show(result);go(undefined);
    } else {
      show(undefined);
      go(row.nextStep??"activity");
    }
    update(row);
  }
  useEffect(()=>{
    let live=true;
    const initialize=async()=>{
      if(!live)return;
      const session=await request<{currentAssessment:Draft}>("sessions","POST",{});
      if(live)await load(session.currentAssessment.id);
    };
    void Promise.resolve().then(initialize).catch(()=>{
      if(live)warn({code:"INIT",text:"暂时无法读取进度，请重新加载。"});
    }).finally(()=>{if(live)wait("")});
    return ()=>{live=false};
  },[]);
  useEffect(()=>{
    if(report)document.querySelector(".results")?.scrollIntoView();
    else if(!scrollChange.current){
      if(!step||(step==="goal"&&!editGoal.current))window.scrollTo(0,0);
      else {
        document.querySelector(".stack")?.scrollIntoView();
        const quiz=document.querySelector(".quiz");
        if(quiz&&quiz.getBoundingClientRect().top>innerHeight*.45)quiz.scrollIntoView();
      }
    }
    scrollChange.current=false;
    editGoal.current=false;
    // The outgoing panel can still be collapsing. Correct only a covered title.
    const stack=document.querySelector(".stack");
    const reveal=()=>{
      const target=stack?.querySelector(report?".results":".quiz");
      const bottom=document.querySelector("header")?.getBoundingClientRect().bottom??0;
      if(target&&target.getBoundingClientRect().top<bottom-1)target.scrollIntoView();
    };
    const timer=window.setTimeout(reveal,580);
    return ()=>clearTimeout(timer);
  },[step,report]);

  // Only the server knows whether a no-op edit increments the version.
  const pending = useRef<Promise<Draft | undefined> | null>(null);
  const [saving,setSaving] = useState(false);
  useEffect(()=>{
    if(!saving)return;
    const protect=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue=true};
    window.addEventListener("beforeunload",protect);
    return ()=>window.removeEventListener("beforeunload",protect);
  },[saving]);

  function save(data:Answers){
    if(!step||!draft||lock.current)return;
    const patch=patchSchema.safeParse({step,data,version:draft.version});
    if(!patch.success){warn({code:"INPUT",text:"请检查输入的数值和范围。"});return}
    const answers={...draft.answers,...data};
    if(answers.primaryGoal==="maintain_weight")answers.targetWeightKg=answers.currentWeightKg;
    else if(draft.answers.primaryGoal==="maintain_weight")delete answers.targetWeightKg;
    const previous=pending.current??Promise.resolve(draft);
    const job=previous.then(async base=>{
      if(!base)return;
      try {
        const saved=await request<Draft>(path,"PATCH",{...patch.data,version:base.version});
        return {...base,...saved,answers};
      } catch(e) {
        // Cancel dependent edits and restore the failed input for retry.
        update({...base,answers});
        setLeaving(undefined);
        setFraction(0);
        go(step);
        const code=e instanceof Failure?e.code:"NETWORK";
        warn({code,text:messages[code]??"此题未能保存，请重试。后续填写的内容需要重新确认。"});
      }
    });
    pending.current=job;
    setSaving(true);
    void job.then(saved=>{
      if(pending.current!==job)return;
      pending.current=null;
      setSaving(false);
      if(saved)update(saved);
    });
    if(step!=="activity"){
      update({...draft,answers,activityIssues:undefined});
      const next=stepsFor(answers.primaryGoal);
      changeStep(next[next.indexOf(step)+1]??"activity");
      return;
    }
    run("正在保存",async()=>{
      const saved=await job;
      if(!saved)return;
      if(saved.nextStep){changeStep(saved.nextStep);return}
      if(saved.validationCode)throw new Failure(saved.validationCode,"请核对测评数据与目标");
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
  function correctionButton(code:string){
    const correction:Step = code==="GOAL_INCOMPATIBLE_WITH_BMI"||code==="PLAN_INFEASIBLE"?"goal":
      draft?.answers.primaryGoal==="maintain_weight"?"weight":"target_weight";
    return <button type="button" className="plain" onClick={()=>changeStep(correction)}>核对{labels[correction]}</button>;
  }
  function checkActivity(level:string){
    const code=draft?.activityIssues?.[level];
    if(!code||error.code===code)return null;
    return <div role="alert">{messages[code]??"请核对测评数据与目标"}{correctionButton(code)}</div>;
  }
  const errorBox=error.text&&<div role="alert">{error.text}
    {(reloadCodes.includes(error.code)||error.code==="INIT")&&<button className="plain" onClick={()=>location.reload()}>重新加载</button>}
    {messages[error.code]&&step==="activity"&&!reloadCodes.includes(error.code)&&
      correctionButton(error.code)}
  </div>;
  const [leaving,setLeaving]=useState<Step>();
  function changeStep(next:Step){
    if(next===step)return;
    editGoal.current=next==="goal";
    previewGoal(undefined);
    setLeaving(scrollChange.current?undefined:step);
    setFraction(0);
    warn({code:"",text:""});
    go(next);
  }
  useEffect(()=>{
    if(!leaving)return;
    const timer=setTimeout(()=>setLeaving(undefined),570);
    return ()=>clearTimeout(timer);
  },[leaving]);
  useEffect(()=>{
    if(!step||busy)return;
    const stack=document.querySelector<HTMLElement>(".stack");
    const header=document.querySelector("header");
    if(!stack||!header)return;
    const intro=()=>stack.getBoundingClientRect().top-header.getBoundingClientRect().bottom;
    let distance=0, length=0, idle=0, frame=0;
    let touching=false;
    function stopSnap(){
      clearTimeout(idle);
      cancelAnimationFrame(frame);
    }
    function snapWhenIdle(){
      stopSnap();
      if(!distance||touching||railDrag.current)return;
      idle=window.setTimeout(()=>{
        const from=distance;
        const forward=from>0;
        const control=forward?stack?.querySelector<HTMLFormElement>(".quiz form[data-ready=true]"):
          stack?.querySelector<HTMLButtonElement>(".sheet:has(+ .quiz) .sheetTitle:enabled");
        const to=control&&Math.abs(from)>=length/2?Math.sign(from)*length:0;
        const start=performance.now();
        const reduced=matchMedia("(prefers-reduced-motion: reduce)").matches;
        function settle(now:number){
          const t=reduced?1:Math.min(1,Math.max(0,(now-start)/180));
          distance=to+(from-to)*(1-t)**3;
          if(t<1){
            setFraction(distance/length);
            frame=requestAnimationFrame(settle);
            return;
          }
          distance=0;
          setFraction(0);
          if(to&&control?.isConnected){
            if(control instanceof HTMLFormElement&&control.dataset.ready==="true"){
              scrollChange.current=true;
              control.requestSubmit();
            }else if(control instanceof HTMLButtonElement&&!control.disabled){
              scrollChange.current=true;
              control.click();
            }
          }
          paint();
        }
        frame=requestAnimationFrame(settle);
      },350);
    }
    function move(event:Event,delta:number){
      if(!delta||!event.cancelable)return;
      const body=stack?.querySelector<HTMLElement>(".quiz .sheetBody");
      const form=body?.querySelector<HTMLFormElement>("form[data-ready=true]");
      const next=stack?.querySelector(".advance");
      const prev=stack?.querySelector<HTMLButtonElement>(".sheet:has(+ .quiz) .sheetTitle:enabled");
      if(!body)return;
      if(!distance){
        // Consume the introduction before moving the question panels.
        const remaining=intro();
        if(delta>0&&remaining>1){
          if(delta<=remaining)return;
          event.preventDefault();
          window.scrollBy(0,remaining);
          delta-=remaining;
          if(!form||!next||next.getBoundingClientRect().top>=innerHeight){
            window.scrollBy(0,delta);
            return;
          }
        }
        if(delta>0&&(!form||!next||next.getBoundingClientRect().top>=innerHeight))return;
        if(delta<0){
          if(!prev)return;
          // Keep the introduction hidden until every previous panel is restored.
          // Only the distance below the sticky header belongs to normal scrolling.
          if(remaining< -1){
            if(delta>=remaining)return;
            event.preventDefault();
            window.scrollBy(0,remaining);
            delta-=remaining;
          }
        }
        length=Math.max(1,body.firstElementChild!.scrollHeight);
      }
      event.preventDefault();
      // Reverse the same movement before starting a different transition.
      if(distance>0&&distance+delta<0&&!prev){
        window.scrollBy(0,distance+delta);
      }
      distance=distance*(distance+delta)<0?0:distance+delta;
      if(distance>0&&!form)distance=0;
      if(Math.abs(distance)<length){
        setFraction(distance/length);
        return;
      }
      scrollChange.current=true;
      setFraction(0);
      if(distance>0)form?.requestSubmit();
      else prev?.click();
      distance=0;
    }
    function routeScroll(e:Event,delta:number){
      stopSnap();
      move(e,delta);
      snapWhenIdle();
      if(!e.defaultPrevented){
        e.preventDefault();
        window.scrollBy({top:delta,behavior:"instant"});
      }
    }
    function wheel(e:WheelEvent){
      if(e.ctrlKey||e.metaKey||e.shiftKey||Math.abs(e.deltaX)>=Math.abs(e.deltaY))return;
      if(!e.cancelable||e.defaultPrevented)return;
      const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?innerHeight:1);
      routeScroll(e,delta);
    }
    let touch:Touch|undefined;
    function startTouch(e:TouchEvent){
      touching=true;
      stopSnap();
      touch=e.touches.length===1?e.touches[0]:undefined;
    }
    function endTouch(e:TouchEvent){
      if(e.touches.length)return;
      touch=undefined;
      touching=false;
      snapWhenIdle();
    }
    function drag(e:TouchEvent){
      if(!touch||e.touches.length!==1||!e.cancelable)return;
      const point=e.touches[0];
      let delta=touch.clientY-point.clientY;
      const horizontal=Math.abs(point.clientX-touch.clientX);
      touch=point;
      const ruler=(e.target as Element).closest(".ruler");
      if(ruler?.getAttribute("data-axis")==="x"){e.preventDefault();return}
      if(Math.abs(delta)<=horizontal)return;
      // Keep an unanswered question in view, including after a long flick.
      if(delta>0&&!distance&&!stack?.querySelector(".quiz form[data-ready=true]")){
        const bottom=stack?.querySelector(".quiz")?.getBoundingClientRect().bottom??0;
        delta=Math.min(delta,Math.max(0,intro(),bottom+64-innerHeight));
      }
      if(delta)routeScroll(e,delta);
      else e.preventDefault();
    }
    const rail=document.querySelector<HTMLElement>(".scrollRail");
    const thumb=rail?.firstElementChild as HTMLElement|undefined;
    if(!rail||!thumb)return;
    // Reserve one virtual scroll segment for each panel transition.
    const unit=()=>Math.max(1,stack.querySelector(".quiz .sheetBody > div")?.scrollHeight??1);
    function measure(){
      const size=unit();
      const range=document.documentElement.scrollHeight-innerHeight+(route.length-1)*size;
      const height=Math.max(36,innerHeight*innerHeight/(range+innerHeight));
      const travel=Math.max(1,innerHeight-height);
      const top=travel*(scrollY+index*size+distance)/Math.max(1,range);
      return {height,top,scale:range/travel};
    }
    function paint(){
      const {height,top}=measure();
      thumb!.style.height=height+"px";
      thumb!.style.transform="translateY("+top+"px)";
    }
    function grab(e:PointerEvent){
      if(e.button!==0)return;
      const {top,height,scale}=measure();
      stopSnap();
      rail!.setPointerCapture(e.pointerId);
      railDrag.current={id:e.pointerId,y:e.clientY,scale};
      if(e.target!==thumb)routeScroll(e,(e.clientY-top-height/2)*scale);
      else e.preventDefault();
    }
    function slide(e:PointerEvent){
      const drag=railDrag.current;
      if(!drag||drag.id!==e.pointerId||!rail!.hasPointerCapture(e.pointerId))return;
      const delta=(e.clientY-drag.y)*drag.scale;
      drag.y=e.clientY;
      if(delta)routeScroll(e,delta);
      paint();
    }
    function release(){railDrag.current=null;snapWhenIdle()}
    const observer=new ResizeObserver(paint);
    observer.observe(stack);
    observer.observe(stack.querySelector(".quiz .sheetBody")!);
    rail.addEventListener("pointerdown",grab);
    rail.addEventListener("pointermove",slide);
    rail.addEventListener("lostpointercapture",release);
    window.addEventListener("scroll",paint);
    window.addEventListener("resize",paint);
    paint();
    window.addEventListener("wheel",wheel,{capture:true,passive:false});
    window.addEventListener("touchend",endTouch);
    window.addEventListener("touchcancel",endTouch);
    window.addEventListener("touchstart",startTouch,{passive:true});
    window.addEventListener("touchmove",drag,{passive:false});
    return ()=>{
      stopSnap();
      window.removeEventListener("touchend",endTouch);
      window.removeEventListener("touchcancel",endTouch);
      observer.disconnect();
      rail.removeEventListener("pointerdown",grab);
      rail.removeEventListener("pointermove",slide);
      rail.removeEventListener("lostpointercapture",release);
      window.removeEventListener("scroll",paint);
      window.removeEventListener("resize",paint);
      window.removeEventListener("wheel",wheel,true);
      window.removeEventListener("touchstart",startTouch);
      window.removeEventListener("touchmove",drag);
    };
  },[step,busy,index,route.length]);


  return <main className="landing">
    {step&&<div className="scrollRail" aria-hidden="true"><div/></div>}
    <header><div className="brand"><svg width="37" height="37" viewBox="0 0 40 40" aria-hidden="true"><rect width="40" height="40" rx="13" fill="#104e43"/><circle cx="26" cy="12" r="4" fill="#ff935d"/><path d="M7 28L16 14l9 14m-6 0 6-9 7 9" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinejoin="round"/></svg>睿迄科技</div>
      {(step||report)&&<span className={report?"privacy reportLabel":"privacy"}>{report?"健康报告":saving?"正在保存…":"已答　"+answered+" / "+route.length}</span>}</header>
    {!report&&<article className="welcome">
      <div className="content"><div className="eyebrow"><i/> 匿名健康测评　/　约 60 秒</div>
          <svg className="pulse" aria-hidden="true" viewBox="0 0 180 48">
            <path pathLength="1" d="M2 25H58L67 17L76 32L88 4L99 44L109 19L116 25H178"/>
          </svg>
          <h1>先看见，再改变<span>。</span></h1>
          <p>从身体数据到日常运动，回答几个简单的问题，了解你的健康基线和目标进度。</p>
          <small className="note">{busy&&!draft?busy:"自动保存，可在此浏览器继续填写"}</small>{step==="goal"&&<button className="scrollCue" onClick={()=>document.querySelector(".stack")?.scrollIntoView()}>向下滑动答题 ↓</button>}{!draft&&errorBox}</div>
    </article>}
    {draft&&<div className="stack">
      {route.map((item,i)=>{
        const answer=summary(item,draft.answers);
        const current=item===step;
        const preview=!!fraction&&i===index+Math.sign(fraction);
        const share=current?1-Math.abs(fraction):preview?Math.abs(fraction):0;
        const advance=!!step&&i===index+1;
        const editable=!!step&&i<index&&!!answer;
        return <section key={item} className={"sheet"+(current?" quiz":"")}>
          <button className={"sheetTitle"+(advance?" advance":"")} disabled={(!advance&&!editable)||!!busy}
            form={advance?"question":undefined} type={advance?"submit":"button"}
            onClick={editable?()=>changeStep(item):undefined}
            aria-expanded={current}>
            <span>STEP 0{i+1}　·　{labels[item]}</span>
            <span>{advance?<>{answer&&<>{answer}　</>}<span className="pending">请先完成上题</span><span className="ready">下滑或点击继续 ↓</span></>:answer&&!current?answer+(editable?"　编辑":""):""}</span>
          </button>
          <div className="sheetBody" style={fraction?{gridTemplateRows:share+"fr",transition:"none"}:undefined} inert={!current}><div>
          {(current||preview||leaving===item)&&<div className="panel">
            <div aria-busy={!!busy}>
              {busy==="正在生成报告"?<div role="status"><h1>正在生成报告…</h1><p>正在计算健康基线和目标进度。</p></div>:
            <Question onGoalChange={previewGoal} checkActivity={checkActivity} answers={draft.answers} step={item} send={save} busy={!!busy||!current} last={item==="activity"} active={current}/>}
              {current&&errorBox}
            </div>
          </div>}
          </div></div>
        </section>;
      })}
      <section className="sheet results">
        <div className="sheetTitle">健康报告</div>
        {report&&<div className="reportBody"><Results report={report} busy={!!busy} restart={()=>restartDialog.current?.showModal()}/>{!plan&&errorBox}</div>}
      </section>
    </div>}
    {report&&!report.details&&<Membership start={open} busy={!!busy}/>}
    <footer>仅供 18 岁及以上用户参考，测评结果不构成医疗建议。</footer>
    <dialog ref={restartDialog} aria-labelledby="restart-title">
      <h2 id="restart-title">重新测评？</h2>
      <p>开始后将离开当前报告，页面暂不支持查看历史报告。</p>
      <button className="primary" onClick={()=>{
        restartDialog.current?.close();
        run("正在创建测评",async()=>{
          const row=await request<Draft>("assessments","POST",{});
          await load(row.id);
        });
      }}>确认重新测评</button>
      <button className="plain" onClick={()=>restartDialog.current?.close()}>留在当前报告</button>
    </dialog>
    <dialog ref={dialog} onCancel={e=>{if(busy)e.preventDefault()}} onClose={()=>{offer(undefined);warn({code:"",text:""})}}>
      {plan&&<><small className="eyebrow">模拟支付 · 不会真实扣款</small><h2>解锁完整健康报告</h2>
        {report?.lockedFeatures?.map(f=><p key={f.key}>✓　{f.title}</p>)}
        <div className="row"><b>{plan.durationDays} 天会员</b><strong>{priceOf(plan)}</strong></div>
        <button className="primary" disabled={!!busy} onClick={purchase}>{busy||"确认模拟支付"}</button>
        <button className="plain" disabled={!!busy} onClick={()=>dialog.current?.close()}>暂不解锁</button>{errorBox}</>}
    </dialog>
  </main>;
}
