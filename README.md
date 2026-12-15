# Yuumi Server

Bun、Elysia、PostgreSQL/Drizzle、Redis 服务端模板，包含认证授权、当前用户、私有待办 CRUD、OpenAPI、统一结果码和双语资源。

```bash
bun install
cp .env.example .env.local
# 编辑 .env.local，填写本项目的库名、Redis 逻辑库、密码及需要的认证配置
bun run db:migrate
bun run dev
```

默认 env 的注释已记录当前服务器 PostgreSQL（127.0.0.1:15432，用户名 user_3YYZQr）和 Redis（127.0.0.1:6379）。库名、逻辑库编号、连接串和密钥留空，须按 [环境配置](./docs/env-rules.md) 为新项目填写；模板不创建或复用现有业务库。

`AUTH_MODE` 选择 `off`、`logto` 或 `local`。修改后重启。公开的 `GET /api/auth/config` 返回当前模式和配置状态，业务路由仍按自身授权规则执行。

- `off` 停用登录入口。既有私有接口继续要求身份。
- `logto` 使用项目的 Logto Traditional Web 应用与 API Resource。回调为 `APP_ORIGIN + API_PREFIX + /auth/callback/logto`。配置齐备后可用登录和 Bearer，Logto 身份仍可用 `POST /api/auth/provision` 显式建档。
- `local` 用管理员创建的账号登录。密码从标准输入读取，密码长度为 12–256 字符。两种登录方式使用相同的 HttpOnly Cookie 和当前用户接口。

管理员建号示例（Bash）：

```bash
read -rs -p "Password: " yuumi_account_password
printf '\n'
printf '%s\n' "$yuumi_account_password" | bun run auth:user -- alice "Alice"
unset yuumi_account_password
```

开发端口默认 `3100`。公开健康入口是 `/api/health`，OpenAPI 文档和 JSON 分别是 `/api/openapi` 与 `/api/openapi/json`。

待办接口 GET/POST /api/todos、PATCH/DELETE /api/todos/:id，只能操作本人资源。统一响应 {code,data,message}，message 用于诊断，用户提示通过 /api/i18n/zh-CN 或 en-US 加载。

```bash
bun run check
bun run test:integration
bun run openapi:export -- ./openapi.json
```

普通 check 运行不依赖外部数据库的单元测试。集成测试使用项目隔离的 PostgreSQL/Redis 和受控 OIDC 服务，不会访问真实 Logto。参考根联合模板 compose 或使用同等隔离实例。生产环境自行配置凭据和持久化策略。

## 可选对象存储

在 `.env.local` 设置 `OSS_ENABLED=true`，填写 `.env.example` 中的 OSS 连接项。现有服务器 RustFS 的 S3 API 为 `http://127.0.0.1:9000`，默认使用 path-style。项目部署方准备独立桶和凭据。启用后，使用 `createService` 的 handler 可读取 `oss`，类型为 `S3Client | null`。

```ts
const { oss } = context
if (oss) {
  await oss.write('documents/report.txt', 'Hello', { type: 'text/plain' })
  const text = await oss.file('documents/report.txt').text()
  const metadata = await oss.stat('documents/report.txt')
  const downloadUrl = oss.presign('documents/report.txt', { expiresIn: 300, method: 'GET' })
  await oss.delete('documents/report.txt')
}
```

业务服务先完成实际资源授权，再选择 key、校验内容并读写或签名。预签名 PUT 使用 `method: 'PUT'`，接收链接的客户端须能访问配置端点。默认关闭时 `oss` 为 null，业务服务可按自身契约处理可用性。

独立 Elysia 服务可导入 `@ngt/server-plugins/oss` 的 `createOssPlugin(config)`，通过 `.use(...)` 注入原生客户端。实现使用 Bun 内置 S3 API。

RustFS 集成测试使用专用测试桶。为测试进程设置 `OSS_TEST_ENDPOINT`、`OSS_TEST_BUCKET`、`OSS_TEST_ACCESS_KEY_ID`、`OSS_TEST_SECRET_ACCESS_KEY` 及可选 `OSS_TEST_REGION`，运行以下命令。测试写入随机前缀并清理本次对象，缺少测试端点时跳过此测试。

```bash
bun test tests/integration/oss.test.ts
```

## 项目架构

- [目录结构与服务职责](./docs/design/后端模板规划/应用组装.md)
- [接口路由与访问范围](./docs/design/后端模板规划/应用组装/接口路由.md)
- [模板公共能力与启用条件](./docs/design/后端模板规划/应用组装/公共能力.md)
- [设计树](./docs/design/INDEX.md)

## 公共与项目专用插件

跨项目能力使用独立包 `@ngt/server-plugins`，包含数据库注入、OSS、日志和分页，每项能力都附使用文档。安装后从 [插件索引](./src/plugins/README.md) 选择能力，按公开短入口导入。固定版本源码产物位于 vendor，项目可脱离父工作区安装。

项目专用插件在 src/plugins 自行维护，包括认证、授权、来源和本项目结果码等策略。src/global.ts 显式组装项目配置及依赖，公共包不读取项目环境或内部业务文件。公共源码由 Preyou/ngt-server-plugins 独立仓库维护，父工作区在 packages/server-plugins 固定其子模块提交，更新时提升版本并通过根 plugins:sync 生成及验证产物。

数据库注入、日志和分页默认挂载，handler 可读取 pagination.pageData。路由按业务需要导入 paginationQuerySchema 声明分页输入。OSS 默认关闭，使用前设置 OSS_ENABLED=true 并补全连接配置。
