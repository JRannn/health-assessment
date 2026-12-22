# 睿迄科技 · 健康测评

已实现桌面和移动端问卷、结果页、支付弹窗及体重预测曲线。已接入匿名会话、测评保存与恢复。已支持会员鉴权、模拟支付及报告查询。提交计算由 health-eval@1.0.0 完成。

使用 Node.js 24 和 npm。运行 npm ci 安装锁定依赖，npm run dev 启动本地开发。访问 http://localhost:3000 和 /api/health。首页会自动检查会话，完整体验需要下方数据库配置。后续本地配置参照 .env.example，线上必须使用安全 Cookie，模拟支付仅限演示。

- npm test 依次运行单元测试和临时 PostgreSQL 16 集成验证。可分开运行 npm run test:unit 和 npm run test:integration。
- npm run check 依次执行 ESLint、类型检查和测试。
- npm run build 构建生产版本，npm start 启动。

集成测试使用随机本地端口和独立临时数据库，覆盖重复迁移、样例初始化、唯一性、外键及范围约束，不读取业务库数据。已验证并发分步写入，重复提交、修改与提交竞争、会员隔离和模拟支付。

[项目流程记录](docs/项目流程记录.md)
生产构建完成后运行 npm run smoke。脚本使用临时本地端口检查首页和存活接口，结束时关闭服务。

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

## 第四阶段 · 会话与持久化

开发时将 APP_ORIGIN 设置为浏览器实际访问的源（含协议和端口），本地 HTTP 使用 COOKIE_SECURE=false。部署时使用 HTTPS。写请求带 application/json。浏览器使用 sid Cookie 及匹配的 Origin，非浏览器可用 Authorization: Bearer <sessionId>。不要把凭证写入日志或 URL。

| 方法 | 路径 | 行为 |
|---|---|---|
| POST | /api/sessions | 传空对象，首次建立会话和草稿返回 201，复用返回 200 |
| GET | /api/sessions/current | 获取当前测评摘要及会员有效状态 |
| GET | /api/assessments/:id | 获取已保存答案、步骤进度和版本号 |
| PATCH | /api/assessments/:id | 保存单步答案，例如 {"step":"age","data":{"age":32},"version":1} |
| POST | /api/assessments | 传空对象申请重测。已有草稿返回 409 及 currentAssessmentId |

每次保存使用服务端最近返回的 version。相同值原样重放最多容忍一个版本差，其他版本冲突返回 409 VERSION_CONFLICT，客户端重新拉取并提示用户核对。维持体重时跳过目标体重并同步派生，切回增减重后须重填目标。完成所有步骤后 canSubmit 为 true，此时可提交。

npm run check 通过真实 PostgreSQL 调用 Route Handler。先运行 npm run build 再运行 npm run test:http，可在独立临时数据库中启动生产服务，额外检查会话、问卷、结果及模拟支付的 HTTP 接口。

## 第五阶段 · 提交与计算

POST /api/assessments/:id/submit 接收 {"version":8}，版本取最后一次保存的返回值。成功返回 200 和 resultUrl，重复提交返回同一 resultId 与 alreadySubmitted=true。响应只含提交凭据，请单独请求 resultUrl 获取当前权限对应的报告。

版本过期返回 409 VERSION_CONFLICT。缺题返回 422 SUBMISSION_INCOMPLETE 及有序的 error.details.missingSteps。组合规则失败返回 422，按 R1–R3 顺序取第一个错误码并保留 error.details.issues。可修正后重新提交。结果和曲线与答卷状态在一个事务中写入。

[算法验收与边界说明](docs/算法开发记录.md) · [公共契约](docs/算法契约.md)

## 第六阶段 · 模拟支付与报告权限

默认关闭支付。仅在独立演示环境启用 ALLOW_MOCK_PAY=true 并重启服务。这里不会扣款，没有接入真实支付网关。运行种子脚本后，将免费演示会话及测评 ID 设置到当前终端的环境变量，勿提交或打印凭证。

| 接口 | 行为 |
|---|---|
| GET /api/plans | 公开列出上架套餐，价格以最小货币单位表示 |
| GET /api/subscription | 返回当前有效订阅，无权益时日期与套餐为空 |
| GET /api/assessments/:id/result | 仅限本人，草稿返回 409。免费只查摘要，会员额外查询明细和曲线 |
| POST /pay 或 /api/pay | 同一接口。新事件返回 201，同用户同套餐重放返回 200 和原订阅，冲突返回 409 |

以下为 Bash 示例。第一次执行会使免费样例成为会员，后续重复支付步骤不会延长同一笔权益。要演示从免费到付费的完整过程，请使用全新的演示库或运行 npm run test:http。

```bash
BASE=http://localhost:3000
AUTH="Authorization: Bearer ${FREE_SESSION_ID}"
REPORT="$BASE/api/assessments/$FREE_ASSESSMENT_ID/result"
curl -sS "$REPORT" -H "$AUTH"
for path in pay api/pay; do
  curl -sS "$BASE/$path" -H "$AUTH" -H 'Content-Type: application/json' \
    -d '{"planCode":"demo_30d","eventId":"evt_demo_0001"}'
done
curl -sS "$BASE/api/subscription" -H "$AUTH"
curl -sS "$REPORT" -H "$AUTH"
```

客户端每次购买生成独立 eventId（8–64 个 ASCII 字母、数字、下划线、冒号或连字符），断线重试沿用原值。也可通过 Idempotency-Key 请求头传递，两处同时传递时必须相同。新事件从当前有效期末顺延，购买成功时同步延长当前会话。旧事件返回的是原订单信息，当前权限请读取 subscription 接口。

## 第七阶段 · 浏览器验证

运行 npm run build 后执行 npm run test:ui。测试自动创建 PostgreSQL 16 临时实例和本机生产服务器，使用 Playwright 启动无头浏览器。Windows 默认使用本机 Chrome，可设置 BROWSER_CHANNEL=msedge。其他系统默认使用 Playwright Chromium，需要事先运行 npx playwright install chromium。截图写入 test-results，不提交到 Git。

- 1440 × 900 桌面路径验证减重目标、错误方向提示、返回检查、七步提交、会员曲线与重测。
- 390 × 844 手机视口验证维持目标自动跳题、六步提交、报告隐藏曲线与重测。
- 两条路径均验证中途刷新、原始公制数值恢复、模拟支付以及刷新后再次打开会员报告。自动化覆盖 Chrome 视口，不代表真实 iOS 或 Android 设备兼容性。
