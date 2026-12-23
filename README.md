# 睿迄科技 · 健康测评

[在线测评](https://health-assessment-oxjb.onrender.com/) · [数据库关系图](#数据库与演示数据) · [支付重放](#支付重放) · [AI 协作复盘](docs/AI协作复盘.md) · [项目流程记录](docs/项目流程记录.md)

[![主分支检查](https://github.com/JRannn/health-assessment/actions/workflows/check.yml/badge.svg?branch=main)](https://github.com/JRannn/health-assessment/actions/workflows/check.yml)

用户匿名填写问卷，刷新后从上次保存的步骤继续。提交时，服务端把答卷、计算结果和曲线点写入同一事务。免费用户只能读取摘要。模拟支付生效后，再请求同一份报告即可读取明细。演示不产生真实扣款。

**快速体验**　用隐私窗口打开演示站，选择减重、女性、32 岁。在身高题等待保存结束后刷新，继续填写 170 cm、65 kg、目标 60 kg、每周运动 3–4 次。生成免费报告后确认模拟支付，刷新后应仍显示会员报告。首次访问若显示托管平台的加载页，请等首页出现后再运行接口示例。

## 从干净目录验证

使用 Node.js 24 和 npm。进入仓库根目录，在 Bash 或 PowerShell 7 中执行以下命令。测试自动创建临时 PostgreSQL 16 实例，无须配置线上数据库。

~~~bash
npm ci && npm run check && npm run build && npm run test:http
~~~

- npm ci 按锁文件安装依赖，安装后自动生成 Prisma Client。若禁用了安装脚本，需先运行 npm run db:generate。
- npm run check 依次运行 ESLint、TypeScript 和 npm test。npm test 包含单元测试和数据库集成测试，可分开执行 npm run test:unit、npm run test:integration。
- npm run test:http 在本地生产服务验证会话、续答、提交、权限和支付重放。浏览器回归另见[浏览器验证](#浏览器验证)。

## 本地运行

将 .env.example 复制为 .env，按下方步骤准备开发库。APP_ORIGIN 必须匹配实际页面来源。本地默认访问 http://localhost:3000，配置完成后用 npm run dev 开发。生产模式用 npm run build 和 npm start，部署时使用 HTTPS。/api/health 仅说明应用进程可以响应，可用 /api/plans 进一步检查套餐读取。

## 数据库与演示数据

Node.js 24.15、本地 PostgreSQL 16 或兼容托管库。npm ci 后可用 npm run db:generate 重新生成客户端。仅在需要保留数据的开发或演示库配置 .env，DATABASE_URL 为运行时连接，DIRECT_URL 为同一库的直连地址。测试命令自行创建临时实例，无需这些配置。

1. 在目标开发库运行 npm run db:deploy。迁移包含手写 CHECK 和部分唯一索引，请勿用 db push 代替。
2. 仅在独立演示库设置 ALLOW_MOCK_PAY=true，运行 npm run db:seed。种子写入 30 天套餐、免费和付费样例，输出两组会话凭证与测评 ID。凭证不可提交或写进日志。
3. 重跑会轮换演示凭证、更新演示套餐及付费样例期限，保留已有答卷。若免费样例已购买，则事务回滚，避免覆盖历史。种子使用算例 A 的答案，调用与提交接口相同的 evaluateHealth 生成结果。

[算法契约](docs/算法契约.md) · [数据库模型](prisma/schema.prisma)

```mermaid
erDiagram
  users ||--o{ sessions : owns
  users ||--o{ assessments : submits
  assessments ||--o| results : produces
  results ||--o{ result_curve_points : contains
  users ||--o{ payment_events : pays
  plans ||--o{ payment_events : prices
  payment_events ||--o| subscriptions : grants
  users ||--o{ subscriptions : holds
  plans ||--o{ subscriptions : defines
```

## 会话与持久化

开发时将 APP_ORIGIN 设置为浏览器实际访问的源（含协议和端口），本地 HTTP 使用 COOKIE_SECURE=false。部署时使用 HTTPS。写请求带 application/json。会话接口不在 JSON 返回凭证。浏览器使用 HttpOnly sid Cookie 及匹配的 Origin，非浏览器可用 Authorization: Bearer <sessionId>。不要把凭证写入日志或 URL。

| 方法 | 路径 | 行为 |
|---|---|---|
| POST | /api/sessions | 传空对象，首次建立会话和草稿返回 201，复用返回 200 |
| GET | /api/sessions/current | 获取当前测评摘要及会员有效状态 |
| GET | /api/assessments/:id | 获取已保存答案、步骤进度和版本号 |
| PATCH | /api/assessments/:id | 保存单步答案，例如 {"step":"age","data":{"age":32},"version":1} |
| POST | /api/assessments | 传空对象申请重测。已有草稿返回 409 及 currentAssessmentId |

每次保存使用服务端最近返回的 version。相同值原样重放最多容忍一个版本差，其他版本冲突返回 409 VERSION_CONFLICT，客户端重新拉取并提示用户核对。维持体重时跳过目标体重并同步派生，切回增减重后须重填目标。nextStep 为空表示已填写所有步骤。草稿通过组合规则和周期校验后 canSubmit 才为 true，未通过时 validationCode 给出首个错误码。运动频率可选时，activityIssues 按选项返回不可行原因码，选择时即可提示。提交时再次校验。

npm run check 通过真实 PostgreSQL 调用 Route Handler。先运行 npm run build 再运行 npm run test:http，可在独立临时数据库中启动生产服务，额外检查会话、问卷、结果及模拟支付的 HTTP 接口。

## 提交与计算

POST /api/assessments/:id/submit 接收 {"version":8}，版本取最后一次保存的返回值。成功返回 200 和 resultUrl，重复提交返回同一 resultId 与 alreadySubmitted=true。响应只含提交凭据，请单独请求 resultUrl 获取当前权限对应的报告。

版本过期返回 409 VERSION_CONFLICT。缺题返回 422 SUBMISSION_INCOMPLETE 及有序的 error.details.missingSteps。组合规则失败返回 422，按 R1–R3 顺序取第一个错误码并保留 error.details.issues。可修正后重新提交。结果和曲线与答卷状态在一个事务中写入。

[算法验收与边界说明](docs/算法开发记录.md) · [公共契约](docs/算法契约.md)

## 模拟支付与报告权限

默认关闭支付。仅在独立演示环境启用 ALLOW_MOCK_PAY=true 并重启服务。这里不会扣款，没有接入真实支付网关。运行种子脚本后，将免费演示会话及测评 ID 设置到当前终端的环境变量，勿提交或打印凭证。

| 接口 | 行为 |
|---|---|
| GET /api/plans | 公开列出上架套餐，价格以最小货币单位表示 |
| GET /api/subscription | 返回当前有效订阅，无权益时日期与套餐为空 |
| GET /api/assessments/:id/result | 仅限本人，草稿返回 409。免费只查摘要，会员额外查询明细和曲线 |
| POST /pay 或 /api/pay | 同一接口。新事件返回 201，同用户同套餐重放返回 200 和原订阅，冲突返回 409 |

### 支付重放

在 Bash 或 Git Bash 中整段执行，需安装 curl 和 Node.js 24。默认访问公网演示站，也可先设置 BASE 为已配置套餐和模拟支付的本地服务地址。每次运行新建一份匿名答卷，不依赖种子账号。临时 Cookie 文件在子进程退出时删除。

~~~bash
(
  set -euo pipefail
  base=${BASE:-https://health-assessment-oxjb.onrender.com}
  jar=$(mktemp)
  trap 'rm -f "$jar"' EXIT
  api() {
    curl -fsS --max-time 90 -b "$jar" -c "$jar" -H "Origin: $base" \
      -H 'Content-Type: application/json' "$@"
  }
  readjson() {
    node -e 'const data=JSON.parse(require("fs").readFileSync(0,"utf8"));const value=process.argv[1].split(".").reduce((x,k)=>x[k],data); if(value==null) process.exit(1);console.log(value)' "$1"
  }
  id=$(api -d '{}' "$base/api/sessions" | readjson currentAssessment.id)
  path="$base/api/assessments/$id"
  version=1
  save() {
    version=$(api -X PATCH "$path" -d "{\"step\":\"$1\",\"data\":$2,\"version\":$version}" | readjson version)
  }
  save goal '{"primaryGoal":"lose_weight","secondaryGoals":[]}'
  save gender '{"gender":"female"}'
  save age '{"age":32}'
  save height '{"heightCm":170}'
  save weight '{"currentWeightKg":65}'
  save target_weight '{"targetWeightKg":60}'
  save activity '{"activityLevel":"moderate"}'
  api "$path/submit" -d "{\"version\":$version}" >/dev/null
  api "$path/result" | readjson access
  plan=$(api "$base/api/plans" | readjson plans.0.code)
  order="{\"planCode\":\"$plan\",\"eventId\":\"demo_$id\"}"
  for attempt in 1 2; do
    api -d "$order" "$base/pay" -w '\nHTTP %{http_code}\n'
  done
  api "$base/api/subscription" | readjson active
  api "$path/result" | readjson access
)
~~~

预期依次看到 preview、首次支付 HTTP 201、重放 HTTP 200、会员状态 true 和 full。两次收据中 paymentEventId、订阅 ID 和到期时间应一致，idempotent 由 false 变为 true。事件编号由新答卷 ID 构造，重新运行整段示例会建立另一份答卷。若出现 HTML 或超时，请先在浏览器确认演示站已就绪。

套餐下架后可用原用户、原套餐和同一事件重放历史收据，新购买返回 404。会员维持目标遇到摄入下限时，details.maintenanceFloorApplied 为 true，保留真实 dailyAdjustmentKcal，estimatedWeeklyRateKg 为 null，单个起点不作为趋势预测。

客户端每次购买生成独立 eventId（8–64 个 ASCII 字母、数字、下划线、冒号或连字符），断线重试沿用原值。也可通过 Idempotency-Key 请求头传递，两处同时传递时必须相同。新事件从当前有效期末顺延，购买成功时同步延长当前会话。旧事件返回的是原订单信息，当前权限请读取 subscription 接口。

## 浏览器验证

运行 npm run build 后执行 npm run test:ui。测试自动创建 PostgreSQL 16 临时实例和本机生产服务器，使用 Playwright 启动无头浏览器。Windows 默认使用本机 Chrome，可设置 BROWSER_CHANNEL=msedge。其他系统默认使用 Playwright Chromium，需要事先运行 npx playwright install chromium。截图写入 test-results，不提交到 Git。

- 1440 × 900 桌面路径验证减重目标、错误方向提示、返回检查、七步提交、会员曲线与重测。
- 390 × 844 手机视口验证维持目标自动跳题、六步提交、报告隐藏曲线与重测。
- 两条路径均验证中途刷新、原始公制数值恢复、模拟支付以及刷新后再次打开会员报告。自动化覆盖 Chrome 视口，不代表真实 iOS 或 Android 设备兼容性。

### 测试选择与限制

- 账户隔离要检查实际响应。测试同时检查 Cookie、Bearer 的会话恢复及凭证不回显，验证免费响应缺少明细，支付后可回读原报告。下架后重放原事件仍返回原收据，新购买被拒绝。
- 并发保存、重复提交、并发续费依赖数据库约束和事务。临时 PostgreSQL 还会强制曲线写入失败，确认草稿状态、版本及报告一起回滚，再重试成功。故障注入只在一次性测试库执行。
- 浏览器回归覆盖刻度尺起手的纵滑、斜滑和横拖，核对空值不触发保存，以及目标 BMI 越界和周期过长后的定位与纠正。CI 在 Ubuntu 安装 Chromium，依次执行检查、构建、HTTP 和浏览器测试。
- Chrome 模拟触控无法验证真机惯性、系统键盘和 Safari 手势。演示范围只含模拟支付，因此没有真实扣款和网关回调验签测试。未在共享演示库进行压力或故障注入测试，以免影响其他会话。
