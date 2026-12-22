import type { CurvePoint } from "../shared/health";

export interface Report {
  access:"preview"|"full";
  summary:{bmi:number;bmiCategory:string;currentWeightKg:number;targetWeightKg:number;targetDate:string|null};
  details?:{dailyKcal:number;bmrKcal:number;tdeeKcal:number;durationDays:number|null;curve:CurvePoint[]};
  lockedFeatures?:{key:string;title:string}[];
  methodology?:{basis:string[]};
  subscription?:{expiresAt:string};
}

function Forecast({points}:{points:CurvePoint[]}) {
  const first = points[0], last = points[points.length-1];
  if(points.length<2) return null;
  const coords = points.map(p=>[12+376*p.dayOffset/last.dayOffset,
    18+96*(Math.max(first.weightKg,last.weightKg)-p.weightKg)/Math.abs(last.weightKg-first.weightKg)]);
  const line = coords.map(c=>c.join(",")).join(" ");
  const title = (p:CurvePoint)=>p.date+" · "+p.weightKg+" kg";
  return <section><h3>体重变化预测</h3>
    <svg viewBox="0 0 400 132" role="img" aria-label={title(first)+" 至 "+title(last)}>
      <defs><linearGradient id="shade" x2="0" y2="1"><stop stopColor="#6db89f" stopOpacity=".48"/><stop offset="1" stopColor="#6db89f" stopOpacity=".02"/></linearGradient></defs>
      {[18,50,82,114].map(y=><path key={y} d={"M12 "+y+"h376"} stroke="#bad7ce" strokeDasharray="4 5"/>)}
      <polygon points={line+" 388,132 12,132"} fill="url(#shade)"/>
      <polyline points={line} stroke="#116357" strokeWidth="3" fill="none"/>
      {coords.map(([x,y],i)=><circle key={i} cx={x} cy={y} r={i===0||i===points.length-1?6:3} fill={i===points.length-1?"#fa7547":"#116357"}><title>{title(points[i])}</title></circle>)}
    </svg>
    <div className="row"><small>{title(first)}</small><small>{title(last)}</small></div>
    <details><summary>查看各阶段数据</summary>{points.map(p=><p key={p.dayOffset}>{title(p)}</p>)}</details>
  </section>;
}

export function Results({report,open,restart,busy}:{report:Report;open:()=>void;restart:()=>void;busy:boolean}) {
  const {summary:s,details:d} = report;
  const category:Record<string,string> = {normal:"正常范围",underweight:"偏低",overweight:"超重",obese:"肥胖"};
  return <div className="report">
    <small className="eyebrow">{d?"会员报告":"免费报告"}</small>
    <h1>你的健康基线</h1>
    <section className="score">身体质量指数 · BMI<div><strong>{s.bmi.toFixed(2)}</strong>　{category[s.bmiCategory]}</div>
      <div className="scale"><i style={{left:Math.max(1,Math.min(99,(s.bmi-12)*4))+"%"}}/></div>
      <div className="row"><span>{s.currentWeightKg} kg {s.targetDate?"→ "+s.targetWeightKg+" kg":"· 维持体重"}</span>
      {s.targetDate&&<span>预计 {s.targetDate}</span>}</div>
    </section>
    {d?<><section><h3>每日摄入估算</h3><strong>{d.dailyKcal}</strong> kcal
      <p>基础代谢 {d.bmrKcal} kcal · 每日消耗 {d.tdeeKcal} kcal</p>
      {d.durationDays&&<p>预计周期 {d.durationDays} 天</p>}</section>
      <Forecast points={d.curve}/>
      <details><summary>估算依据</summary>{report.methodology?.basis.map(t=><p key={t}>{t}</p>)}</details>
      <p>会员有效期至 {report.subscription?.expiresAt.slice(0,10)}（UTC）</p></>:
      <><h3>完整报告还包含</h3>{report.lockedFeatures?.map(f=><div className="locked" key={f.key}><span>＋</span>{f.title}</div>)}
        <button className="primary" disabled={busy} onClick={open}>解锁完整报告 <span>→</span></button></>}
    <p>结果仅供健康管理参考，实际进度因人而异，不构成医疗建议。</p>
    <button className="plain" disabled={busy} onClick={restart}>重新测评</button>
  </div>;
}
