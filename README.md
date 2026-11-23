# Yuumi Server

Bun、Elysia、PostgreSQL/Drizzle、Redis 与 Logto 服务端模板，包含认证授权、当前用户、私有待办 CRUD、OpenAPI、统一结果码和双语资源。

```bash
bun install
cp .env.example .env.local
# 编辑 .env.local，填写本项目的库名、Redis 逻辑库、密码和 Logto 配置
bun run db:migrate
bun run dev
```

默认 env 的注释已记录当前服务器 PostgreSQL（127.0.0.1:15432，用户名 user_3YYZQr）和 Redis（127.0.0.1:6379）。库名、逻辑库编号、连接串和密钥留空，须按 [环境配置](./docs/env-rules.md) 为新项目填写；模板不创建或复用现有业务库。

配置自己的 Logto Traditional Web 应用与 API Resource。浏览器回调为 `APP_ORIGIN + API_PREFIX + /auth/callback/logto`；Session 使用 HttpOnly Cookie，API 客户端使用 Bearer。普通业务默认认证，显式建档入口为 POST /api/auth/provision。

开发端口默认 `3100`。公开健康入口是 `/api/health`，OpenAPI 文档和 JSON 分别是 `/api/openapi` 与 `/api/openapi/json`。

待办接口 GET/POST /api/todos、PATCH/DELETE /api/todos/:id，只能操作本人资源。统一响应 {code,data,message}，message 用于诊断，用户提示通过 /api/i18n/zh-CN 或 en-US 加载。

```bash
bun run check
bun run test:integration
bun run openapi:export -- ./openapi.json
```

普通 check 运行不依赖外部数据库的单元测试。集成测试使用项目隔离的 PostgreSQL/Redis 和受控 OIDC 服务，不会访问真实 Logto。参考根联合模板 compose 或使用同等隔离实例。生产环境自行配置凭据和持久化策略。

- [设计](./docs/detailed-design/INDEX.md)
- [实施](./docs/implementation/INDEX.md)
