import type { OssConfig } from '../oss/config'
import { S3Client } from 'bun'
import { Elysia } from 'elysia'

export function createOssPlugin(config?: Readonly<OssConfig>) {
  const client = config ? new S3Client(config) : null

  return new Elysia({ name: 'oss-plugin' })
    .decorate('oss', client)
    .as('scoped')
}
