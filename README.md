# 健康测评

阶段一提供开发预览、共享问卷规则和存活探针。业务 API 与数据库迁移尚未实现。

使用 Node.js 24 和 npm。运行 npm ci 安装锁定依赖，npm run dev 启动本地开发。访问 http://localhost:3000 和 /api/health。当前无需数据库或环境变量。后续本地配置参照 .env.example，线上必须使用安全 Cookie，模拟支付仅限演示。

- npm test 运行共享规则、提交校验及存活探针测试。
- npm run check 依次执行 ESLint、类型检查和测试。
- npm run build 构建生产版本，npm start 启动。

当前测试用于防止跳题和版本输入规则回退。数据库并发、支付和鉴权要等对应业务实现后接入真实 PostgreSQL 测试。

[项目流程记录](docs/项目流程记录.md)
生产构建完成后运行 npm run smoke。脚本使用临时本地端口检查首页和存活接口，结束时关闭服务。
