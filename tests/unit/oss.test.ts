import { S3Client } from 'bun'
import { describe, expect, test } from 'bun:test'
import { createOssPlugin } from '@ngt/server-plugins/oss'
import { Elysia } from 'elysia'
import { readOssSettings } from '../../src/oss/config'

const enabledEnv = {
  OSS_ACCESS_KEY_ID: 'test-access-key',
  OSS_BUCKET: 'yuumi-test',
  OSS_ENABLED: 'true',
  OSS_ENDPOINT: 'http://127.0.0.1:9000',
  OSS_SECRET_ACCESS_KEY: 'test-secret-key',
}

describe('optional OSS', () => {
  test('existing environments and disabled storage need no connection settings', () => {
    expect(readOssSettings({})).toBeUndefined()
    expect(readOssSettings({ OSS_ENABLED: 'false', OSS_ENDPOINT: 'invalid' })).toBeUndefined()
  })

  test('enabled settings are frozen and default to RustFS path-style addressing', () => {
    const settings = readOssSettings(enabledEnv)
    expect(settings).toMatchObject({
      bucket: 'yuumi-test',
      endpoint: 'http://127.0.0.1:9000',
      region: 'us-east-1',
      virtualHostedStyle: false,
    })
    expect(Object.isFrozen(settings)).toBe(true)
    expect(readOssSettings({ ...enabledEnv, OSS_REGION: 'eu-west-1', OSS_VIRTUAL_HOSTED_STYLE: 'true' }))
      .toMatchObject({ region: 'eu-west-1', virtualHostedStyle: true })
  })

  test('rejects incomplete enabled configuration and invalid flags', () => {
    for (const key of ['OSS_ENDPOINT', 'OSS_BUCKET', 'OSS_ACCESS_KEY_ID', 'OSS_SECRET_ACCESS_KEY']) {
      expect(() => readOssSettings({ ...enabledEnv, [key]: ' ' })).toThrow(key)
    }
    expect(() => readOssSettings({ OSS_ENABLED: 'yes' })).toThrow('OSS_ENABLED')
    expect(() => readOssSettings({ ...enabledEnv, OSS_VIRTUAL_HOSTED_STYLE: 'yes' })).toThrow('OSS_VIRTUAL_HOSTED_STYLE')
  })

  test('rejects unsafe endpoints without including values in errors', () => {
    for (const endpoint of ['invalid', 'file:///tmp/oss', 'https://user:private@example.test', 'https://example.test?secret=private', 'https://example.test/#private']) {
      try {
        readOssSettings({ ...enabledEnv, OSS_ENDPOINT: endpoint })
        throw new Error('Expected invalid endpoint to fail')
      }
      catch (error) {
        expect(error).toBeInstanceOf(TypeError)
        expect((error as Error).message).toContain('OSS_ENDPOINT')
        expect((error as Error).message).not.toContain(endpoint)
      }
    }
  })

  test('decorates real handlers with null while storage is disabled', async () => {
    const app = new Elysia().use(createOssPlugin()).get('/storage', ({ oss }) => ({ enabled: oss !== null }))
    const response = await app.handle(new Request('http://localhost/storage'))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ enabled: false })
  })

  test('scoped handlers share a native client without connecting at startup', async () => {
    const plugin = createOssPlugin(readOssSettings(enabledEnv))
    const service = new Elysia().use(plugin).get('/storage', ({ oss }) => ({ native: oss instanceof S3Client }))
    const app = new Elysia().use(service)
    const response = await app.handle(new Request('http://localhost/storage'))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ native: true })
  })
})
