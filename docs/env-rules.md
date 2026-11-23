# 环境配置

复制 `.env.example` 为忽略的 `.env.local`，由 Bun 加载。运行时代码统一通过 `src/env.ts` 的冻结配置读取 import.meta.env；错误配置启动时显式失败，不继续伪造可用状态。

必需配置为 NODE_ENV、API_PREFIX、APP_ORIGIN、DATABASE_URL、REDIS_URL、PORT、OPENAPI_URL、LOGTO_ENDPOINT、LOGTO_APP_ID、LOGTO_APP_SECRET、LOGTO_API_RESOURCE。具体说明以 `.env.example` 为准。

OPENAPI_URL 是文档入口路径，JSON 位于该路径加 `/json`。浏览器回调由 APP_ORIGIN、API_PREFIX 和 `/auth/callback/logto` 组成。数据库只使用 PostgreSQL；生产迁移可单独配置 MIGRATION_DATABASE_URL。真实密钥、连接凭据与 Cookie 不进入版本控制或日志。
