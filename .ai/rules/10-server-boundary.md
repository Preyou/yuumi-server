# Server Boundary

认证采用独立 Session/Bearer 内核，业务默认认证，公开路由显式声明。资源归属来自当前身份，修改实际资源前授权。API 用 Zod 声明输入和成功响应，由 OpenAPI 导出；业务响应为 {code,data,message}。PostgreSQL schema 位于 src/db/pg/schemas，迁移生成，不手改已执行历史。私有配置只在忽略的 .env.local。

跨项目机制通过 @ngt/server-plugins/<能力> 消费，使用前读取 node_modules/@ngt/server-plugins/README.md 及对应插件 README。项目 src/plugins 只维护项目契约与策略。公共插件不得读取本项目环境、内部 schema 或业务身份，配置和依赖在 global.ts 显式组装。新增专用插件由项目维护，复用公共能力不得复制源码。
