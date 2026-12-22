import { steps } from "../shared/questionnaire";

export default function Home() {
  return <main style={{ maxWidth: 560, margin: "14vh auto", padding: 28, color: "#183e37", fontFamily: "system-ui" }}>
    <small>开发预览 · 01</small>
    <h1>健康测评</h1>
    <p>问卷共 {steps.length} 步，选择维持体重时会跳过目标体重。</p>
    <p>当前仅供验证服务运行状态，尚未开放填写。</p>
    <a href="/api/health">查看服务状态</a>
  </main>;
}
