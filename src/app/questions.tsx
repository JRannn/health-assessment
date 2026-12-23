import { CONSTANTS } from "../domain/algorithm/constants";
import { computeBmiExact } from "../domain/algorithm/bmi";
import { toDecimal } from "../domain/algorithm/numeric";
import { useRef, useState, type ReactNode } from "react";
import type { AssessmentInput, Step } from "../shared/questionnaire";

export type Answers = Partial<AssessmentInput>;
export const labels = {goal:"目标",gender:"性别",age:"年龄",height:"身高",weight:"当前体重",target_weight:"目标体重",activity:"运动频率"};
const titles = {
  goal:["你最想先改变什么？",""],
  gender:["你的生理性别是？","基础代谢公式需要性别系数，仅用于本次估算。"],
  age:["你今年多大？","请按周岁填写。"],
  height:["你的身高是？","请填写不穿鞋时的身高。"],
  weight:["你现在大约多重？","填最近一次称重的结果就好。"],
  target_weight:["你希望达到多少？","选择一个你愿意长期保持的体重。"],
  activity:["你平时的运动频率？","包括工作、通勤和锻炼，选最接近的一项。"],
};
const options = {
  goal:[["lose_weight","减重","","↘"],["maintain_weight","维持体重","","→"],["gain_weight","增重","","↗"]],
  gender:[["female","女性","","♀"],["male","男性","","♂"]],
  activity:[["sedentary","几乎不运动"],["light","每周 1–2 次"],["moderate","每周 3–4 次"],["active","每周 5–6 次"],["very_active","每天或高强度训练"]],
};
const extra = {improve_posture:"改善体态",build_strength:"增强力量",boost_energy:"提升精力",better_sleep:"改善睡眠",healthy_diet:"均衡饮食"};
const field = {age:"age",height:"heightCm",weight:"currentWeightKg",target_weight:"targetWeightKg"} as const;

export function summary(step:Step,a:Answers){
  if(step==="goal"||step==="gender"||step==="activity"){
    const key=step==="goal"?a.primaryGoal:step==="gender"?a.gender:a.activityLevel;
    return options[step].find(([id])=>id===key)?.[1];
  }
  const n=a[field[step]];
  return n==null?undefined:n+(step==="height"?" cm":step==="age"?" 岁":" kg");
}

export function Question({step,answers,send,busy,last,active,checkActivity,onGoalChange}:{active:boolean;
  onGoalChange:(goal:Answers["primaryGoal"])=>void;
  checkActivity?:(level:string)=>ReactNode;
  step:Step; answers:Answers; send:(data:Answers)=>void; busy:boolean; last:boolean;
}) {
  const name = step==="goal"?"primaryGoal":step==="gender"?"gender":step==="activity"?"activityLevel":field[step];
  const [value,set] = useState(String(answers[name]??""));
  const [extras,select] = useState(answers.secondaryGoals??[]);
  const [imperial,toggle] = useState(false);
  const numeric = step in field;
  const [min,max,unit,alternate,factor] = step==="age"?[18,100,"岁","",1] as const:
    step==="height"?[90,243,"cm","in",2.54] as const:[25,300,"kg","lb",0.45359237] as const;
  const [original,keep] = useState<number|null>(null);
  const convert = (n:number) => Math.round(n*10)/10;
  const number = original ?? (imperial?convert(Number(value)*factor):Number(value));
  const shown = (n:number) => imperial?convert(n/factor):n;
  const activityError=last&&active&&value?checkActivity?.(value):null;
  const inputHint = !numeric || !value ? "" :
    !/^\d+(\.\d)?$/.test(value) || (step==="age"&&!Number.isInteger(number)) ?
      (step==="age"?"请填写整数周岁":"请填写数字，最多保留一位小数") :
    number<min || number>max ? "请填写 "+shown(min)+" 至 "+shown(max)+" "+(imperial?alternate:unit) :
    step==="target_weight" && answers.currentWeightKg && answers.primaryGoal &&
      (answers.primaryGoal==="lose_weight"?answers.currentWeightKg-number:number-answers.currentWeightKg)<0.49999 ?
      "目标需要比当前体重至少"+(answers.primaryGoal==="lose_weight"?"低":"高")+" 0.5 kg" : "";

  const checkBmi=step==="target_weight"||(step==="weight"&&answers.primaryGoal==="maintain_weight");
  const bmi=checkBmi&&value&&!inputHint&&answers.heightCm
    ?computeBmiExact(toDecimal(number),toDecimal(answers.heightCm)):null;
  const {min:low,max:high}=CONSTANTS.targetBmiRange;
  const hint=inputHint||(bmi&&(bmi.lt(low)||bmi.gt(high))
    ?"按所填身高，目标 BMI 超出测评范围（"+low+"–"+high+"），请核对身高或体重。":"");

  const drag=useRef<{x:number;y:number;start:number;axis?:"x"|"y"} | null>(null);
  const baseline=shown(step==="age"?32:step==="height"?170:65);
  const position=value&&Number.isFinite(+value)?+value:baseline;
  const tick=step==="age"?1:0.1;
  function adjust(n:number){
    keep(null);
    set(String(Math.max(shown(min),Math.min(shown(max),convert(n)))));
  }
  return <form id={active?"question":undefined} data-ready={!!value&&!hint&&!activityError&&!busy} onSubmit={e=>{
    e.preventDefault();
    if(!value || hint || activityError || busy){
      e.currentTarget.querySelector<HTMLElement>("input,.options button")?.focus();
      return;
    }
    send({[name]:numeric?number:value,...(step==="goal"?{secondaryGoals:extras}:{})});
  }}>
    <h1>{titles[step][0]}</h1>{titles[step][1]&&<p>{titles[step][1]}</p>}
    <fieldset disabled={busy}>
    {step==="goal"||step==="gender"||step==="activity" ?
      <div className="options">{options[step].map(([key,title,sub,icon])=>
        <button type="button" key={key} aria-pressed={key===value} onClick={()=>{set(key);if(step==="goal")onGoalChange(key as Answers["primaryGoal"])}}>
          {icon&&<b>{icon}</b>}<span>{title}{sub&&<small>{sub}</small>}</span><i/>
        </button>)}</div> :
      <div className="measure">
        {alternate&&<div className="switch">{[unit,alternate].map((u,i)=>
          <button type="button" key={u} aria-pressed={imperial===!!i} onClick={()=>{
            if(imperial===!!i) return;
            if(/^\d+(\.\d)?$/.test(value)){keep(number);set(String(i?convert(number/factor):number));}
            toggle(!!i);
          }}>{u}</button>)}</div>}
        <div className="digits">
          <button type="button" aria-label="减少" disabled={!value||!!inputHint||number<=min} onClick={()=>{keep(null);set(String(Math.max(shown(min),convert(+value-1))))}}>−</button>
          <input aria-label={active?labels[step]:undefined} placeholder={step==="height"?"170":step==="age"?"32":"65"} value={value}
            inputMode={step==="age"?"numeric":"decimal"} maxLength={6} onChange={e=>{keep(null);set(e.target.value)}}/>
          <button type="button" aria-label="增加" disabled={!value||!!inputHint||number>=max} onClick={()=>{keep(null);set(String(Math.min(shown(max),convert(+value+1))))}}>+</button>
        </div>
        <strong>{imperial?alternate:unit}</strong><div className="ruler" role="slider" tabIndex={0}
          aria-label="拖动刻度" aria-valuemin={shown(min)} aria-valuemax={shown(max)}
          aria-valuenow={Math.max(shown(min),Math.min(shown(max),position))}
          aria-valuetext={position+" "+(imperial?alternate:unit)}
          style={{backgroundPositionX:[5,25].map(offset=>"calc(50% + "+(offset-Math.round(position/tick)*10)+"px)").join(",")}}
          onKeyDown={e=>{
            if(busy)return;
            const keys:Record<string,number>={ArrowLeft:position-tick,ArrowRight:position+tick,ArrowDown:position-tick,ArrowUp:position+tick,Home:shown(min),End:shown(max)};
            if(Object.hasOwn(keys,e.key)){e.preventDefault();adjust(keys[e.key])}
          }}
          onPointerDown={e=>{
            if(busy||!e.isPrimary||e.button!==0)return;
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current={x:e.clientX,y:e.clientY,start:position};
          }}
          onPointerMove={e=>{
            if(!drag.current||busy||!e.currentTarget.hasPointerCapture(e.pointerId))return;
            const gesture=drag.current;
            const dx=gesture.x-e.clientX,dy=gesture.y-e.clientY;
            if(!gesture.axis){
              if(Math.max(Math.abs(dx),Math.abs(dy))<6)return;
              gesture.axis=Math.abs(dx)>Math.abs(dy)?"x":"y";
              e.currentTarget.dataset.axis=gesture.axis;
            }
            if(gesture.axis==="x")adjust(gesture.start+Math.round(dx/10)*tick);
          }}
          onLostPointerCapture={e=>{drag.current=null;delete e.currentTarget.dataset.axis}}/>
        <p>{shown(min)} – {shown(max)} {imperial?alternate:unit}{step==="target_weight"&&answers.currentWeightKg?" · 当前 "+answers.currentWeightKg+" kg":""}</p>
        {hint&&<div role="alert">{hint}</div>}
      </div>}
    {step==="goal"&&<><p className="caption">还想改善什么？ <small>选填，最多 3 项</small></p>
      <div className="tags">{(Object.keys(extra) as (keyof typeof extra)[]).map(key=>{
        const picked = extras.includes(key);
        return <button type="button" key={key} aria-pressed={picked} disabled={!picked&&extras.length>=3}
          onClick={()=>select(picked?extras.filter(k=>k!==key):[...extras,key])}>{extra[key]}</button>;
      })}</div></>}
    </fieldset>
    {activityError}
    {last&&<button className="primary" disabled={busy||!value||!!hint||!!activityError}>{busy?"正在保存…":"提交并生成报告"}<span>→</span></button>}
  </form>;
}
