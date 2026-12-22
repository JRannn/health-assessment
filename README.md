# 健康测评

已完成开发预览、共享问卷规则、健康算法公共契约与数据库迁移。业务 API 尚未接入。

使用 Node.js 24 和 npm。运行 npm ci 安装锁定依赖，npm run dev 启动本地开发。访问 http://localhost:3000 和 /api/health。当前无需数据库或环境变量。后续本地配置参照 .env.example，线上必须使用安全 Cookie，模拟支付仅限演示。

- npm test 依次运行单元测试和临时 PostgreSQL 16 集成验证。可分开运行 npm run test:unit 和 npm run test:integration。
- npm run check 依次执行 ESLint、类型检查和测试。
- npm run build 构建生产版本，npm start 启动。

集成测试使用随机本地端口和独立临时数据库，覆盖重复迁移、样例初始化、唯一性、外键及范围约束，不读取业务库数据。并发提交、支付接口和会员字段隔离等业务实现后再验证。

[项目流程记录](docs/项目流程记录.md)
生产构建完成后运行 npm run smoke。脚本使用临时本地端口检查首页和存活接口，结束时关闭服务。

## 数据库与演示数据

Node.js 24.15、本地 PostgreSQL 16 或兼容托管库。npm ci 后可用 npm run db:generate 重新生成客户端。仅在需要保留数据的开发或演示库配置 .env，DATABASE_URL 为运行时连接，DIRECT_URL 为同一库的直连地址。测试命令自行创建临时实例，无需这些配置。

1. 在目标开发库运行 npm run db:deploy。迁移包含手写 CHECK 和部分唯一索引，请勿用 db push 代替。
2. 仅在独立演示库设置 ALLOW_MOCK_PAY=true，运行 npm run db:seed。种子写入 30 天套餐、免费和付费样例，输出两组会话凭证与测评 ID。凭证不可提交或写进日志。
3. 重跑会轮换演示凭证、更新演示套餐及付费样例期限，保留已有答卷。若免费样例已购买，则事务回滚，避免覆盖历史。当前使用算例 A 的静态结果，待算法分支合并后改为真实计算。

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
