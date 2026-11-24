import { app } from './app'

import env from './env'

export { app } from './app'

// OIDC 回调包含上游请求与数据库操作，允许其完成后再关闭空闲连接。
app.listen({ hostname: env.host, idleTimeout: 60, port: env.port })

console.log(
  `🦊 Elysia is running at ${app.server?.hostname}:${app.server?.port}`,
)

console.log(
  `OpenAPI docs path: ${env.apiPrefix}${env.openapiUrl}`,
)
