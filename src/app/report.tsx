import { useEffect, useRef } from "react";
import type { CurvePoint } from "../shared/health";

export interface Report {
  access:"preview"|"full";
  summary:{bmi:number;bmiCategory:string;currentWeightKg:number;targetWeightKg:number;targetDate:string|null};
  details?:{maintenanceFloorApplied:boolean;dailyAdjustmentKcal:number;dailyKcal:number;bmrKcal:number;tdeeKcal:number;durationDays:number|null;curve:CurvePoint[]};
  lockedFeatures?:{key:string;title:string}[];
  methodology?:{basis:string[]};
  subscription?:{expiresAt:string};
}

function Count({value,digits=0}:{value:number;digits?:number}){
  return <span aria-label={value.toFixed(digits)}>
    <span aria-hidden="true" data-count={value} data-digits={digits}>{value.toFixed(digits)}</span>
  </span>;
}

function LockedExample({forecast}:{forecast:boolean}){
  return <section className="example">
    <h3>每日能量分析{forecast?"与体重预测":""}</h3>
    <div className="masked">
      <div className="demoData" aria-hidden="true">
        {Array.from({length:32},(_,i)=><i key={i} style={{height:(35+24*Math.sin(i/4)+i)+"%"}}/>)}
      </div>
      <div className="frost" aria-hidden="true"/>
      <div className="lockLabel"><i aria-hidden="true"/>会员解锁
      </div>
    </div>
  </section>;
}

function Forecast({points,summary:s}:{points:CurvePoint[];summary:Report["summary"]}) {
  const first=points[0], last=points[points.length-1];
  const detailed=points.length>1&&last.dayOffset>0&&last.weightKg!==first.weightKg;
  const flat=s.currentWeightKg===s.targetWeightKg;
  const startY=flat?66:s.currentWeightKg>s.targetWeightKg?18:114;
  const coords=detailed?points.map(p=>[12+376*p.dayOffset/last.dayOffset,
    18+96*(Math.max(first.weightKg,last.weightKg)-p.weightKg)/Math.abs(last.weightKg-first.weightKg)])
    :[[12,startY],[388,132-startY]];
  const line = coords.map(c=>c.join(",")).join(" ");
  const title = (p:CurvePoint)=>p.date+" · "+p.weightKg+" kg";
  const start=detailed?title(first):"当前 "+s.currentWeightKg+" kg";
  const end=detailed?title(last):flat?"维持目标 "+s.currentWeightKg+" kg":"目标 "+s.targetWeightKg+" kg";
  return <section className="forecast"><h3>{detailed?"体重变化预测":flat?"体重维持参考线":"体重变化目标示意"}</h3>
    <svg viewBox="0 0 400 132" role="img" aria-label={start+" 至 "+end}>
      <defs><linearGradient id="shade" x2="0" y2="1"><stop stopColor="#6db89f" stopOpacity=".48"/><stop offset="1" stopColor="#6db89f" stopOpacity=".02"/></linearGradient></defs>
      {[18,50,82,114].map(y=><path key={y} d={"M12 "+y+"h376"} stroke="#bad7ce" strokeDasharray="4 5"/>)}
      <polygon points={line+" 388,132 12,132"} fill="url(#shade)"/>
      <polyline pathLength="1" points={line} stroke="#116357" strokeWidth="3" fill="none"/>
      <defs>
        <radialGradient id="mintGlow">
          <stop stopColor="#eeffdf" stopOpacity=".58"/>
          <stop offset=".48" stopColor="#d6f7d4" stopOpacity=".28"/>
          <stop offset="1" stopColor="#d6f7d4" stopOpacity="0"/>
        </radialGradient>
      </defs>
      <ellipse className="trail" aria-hidden="true" rx="52" ry="5" fill="url(#mintGlow)"
        style={{offsetPath:"path('M"+line+"')"}}/>
      <circle className="beacon" aria-hidden="true" cx={coords.at(-1)![0]} cy={coords.at(-1)![1]} r="7" fill="none" stroke="#fa7547"/>
      {coords.map(([x,y],i)=><circle key={i} cx={x} cy={y} r={i===0||i===coords.length-1?6:3} fill={i===coords.length-1?"#fa7547":"#116357"}><title>{detailed?title(points[i]):i===0?start:end}</title></circle>)}
    </svg>
    <div className="row"><small>{start}</small><small>{end}</small></div>
    {detailed&&<details><summary>查看各阶段数据（UTC）</summary>{points.map(p=><p key={p.dayOffset}>{title(p)}</p>)}</details>}
  </section>;
}

export function Results({report,restart,busy}:{report:Report;restart:()=>void;busy:boolean}) {
  const s=report.summary;
  const d=report.access==="full"?report.details:undefined;
  const category:Record<string,string> = {normal:"正常范围",underweight:"偏低",overweight:"超重",obese:"肥胖"};
  const root=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(!root.current||matchMedia("(prefers-reduced-motion: reduce)").matches)return;
    const frames=new Set<number>();
    const observer=new IntersectionObserver(entries=>{
      for(const entry of entries){
        if(!entry.isIntersecting)continue;
        const card=entry.target;
        observer.unobserve(card);
        card.classList.add("revealed");
        const numbers=card.querySelectorAll<HTMLElement>("[data-count]");
        if(!numbers.length)continue;
        const start=performance.now();
        function draw(now:number){
          const t=Math.min(1,Math.max(0,(now-start)/1050));
          numbers.forEach(el=>{
            el.textContent=(Number(el.dataset.count)*(1-(1-t)**3)).toFixed(Number(el.dataset.digits));
          });
          if(t<1){
            const id=requestAnimationFrame(time=>{frames.delete(id);draw(time)});
            frames.add(id);
          }
        }
        draw(start);
      }
    },{threshold:.12});
    root.current.querySelectorAll("section").forEach(card=>observer.observe(card));
    return ()=>{observer.disconnect();frames.forEach(id=>cancelAnimationFrame(id))};
  },[report]);
  return <div ref={root} className="report" key={report.access}>
    <small className="eyebrow">{d?"会员报告":"免费报告"}</small>
    <h1>你的健康基线</h1>
    <section className="score">身体质量指数 · BMI<div><strong><Count value={s.bmi} digits={2}/></strong>　{category[s.bmiCategory]}</div>
      <div className="scale"><i style={{left:Math.max(1,Math.min(99,(s.bmi-12)*4))+"%"}}/></div>
      <div className="row"><span>{s.currentWeightKg} kg {s.targetDate?"→ "+s.targetWeightKg+" kg":"· 维持体重"}</span>
      {s.targetDate&&<span>预计 {s.targetDate}（UTC）</span>}</div>
    </section>
    {!d&&!s.targetDate&&<p>你的目标是维持当前体重，所以没有设定达标日期。完整报告会把基础代谢与每日总消耗放在一起比较，帮助你理解每日摄入估算。</p>}
    {!d&&<LockedExample forecast={!!s.targetDate}/>}
    {d&&<><section className="energy"><h3>每日摄入估算</h3><strong><Count value={d.dailyKcal}/></strong> kcal
      {([["基础代谢",d.bmrKcal],["每日消耗",d.tdeeKcal]] as const).map(([name,n])=>
        <div className="metric" key={name}>
          <div className="row">{name}<span><Count value={n}/> kcal</span></div>
          <div><i style={{width:100*n/Math.max(d.tdeeKcal,d.bmrKcal)+"%"}}/></div>
        </div>)}
      {d.durationDays&&<p>预计周期 {d.durationDays} 天</p>}</section>
      {d.maintenanceFloorApplied
        ? <p role="note">本次估算触及摄入下限，比预计每日消耗高 {d.dailyAdjustmentKcal} kcal。此数值无法用于预测体重维持，因此不显示每周变化或维持曲线。</p>
        : <Forecast points={d.curve} summary={s}/>}
      <details><summary>估算依据</summary>{report.methodology?.basis.map(t=><p key={t}>{t}</p>)}</details>
      <p>会员有效期至 {report.subscription?.expiresAt.slice(0,10)}（UTC）</p></>}
    <button className="plain restart" disabled={busy} onClick={restart}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 4v6h6M3.5 10a9 9 0 1 1 .8 6"/>
      </svg>重新测评</button>
  </div>;
}
