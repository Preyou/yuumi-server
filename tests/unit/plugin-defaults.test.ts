import { expect, test } from 'bun:test'
import env from '../../src/env'
import { createPublicService, createService } from '../../src/global'

test('默认组装注入数据库、日志和分页，OSS 遵循项目配置', async () => {
  const app = createPublicService('plugin-defaults-public').get('/defaults', ({ db, format, log, oss, pagination }) => format({
    database: typeof db.select === 'function',
    logger: typeof log.info === 'function',
    page: pagination.pageData([], 0, { page: 1, pageSize: 12 }),
    storage: oss !== null,
  }), { useAuth: false })
  const response = await app.handle(new Request('http://localhost/defaults'))
  expect(response.status).toBe(200)
  expect(await response.json()).toMatchObject({ data: {
    database: true,
    logger: true,
    page: { items: [], page: 1, pageSize: 12, total: 0 },
    storage: Boolean(env.oss),
  } })
})

test('公共能力默认挂载保持受保护服务的认证边界', async () => {
  const app = createService('plugin-defaults-protected').get('/protected', ({ format }) => format(null))
  const response = await app.handle(new Request('http://localhost/protected'))
  expect(response.status).toBe(401)
})
