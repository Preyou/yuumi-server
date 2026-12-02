import { S3Client } from 'bun'
import { describe, expect, test } from 'bun:test'
import { readOssSettings } from '../../src/oss/config'

describe.skipIf(!import.meta.env.OSS_TEST_ENDPOINT)('S3-compatible object storage', () => {
  test('uploads, reads, inspects, presigns and deletes isolated objects', async () => {
    const settings = readOssSettings({
      OSS_ACCESS_KEY_ID: import.meta.env.OSS_TEST_ACCESS_KEY_ID,
      OSS_BUCKET: import.meta.env.OSS_TEST_BUCKET,
      OSS_ENABLED: 'true',
      OSS_ENDPOINT: import.meta.env.OSS_TEST_ENDPOINT,
      OSS_REGION: import.meta.env.OSS_TEST_REGION,
      OSS_SECRET_ACCESS_KEY: import.meta.env.OSS_TEST_SECRET_ACCESS_KEY,
    })!
    const client = new S3Client(settings)
    const prefix = `integration/${crypto.randomUUID()}`
    const key = `${prefix}/文件 with spaces.txt`
    const signedKey = `${prefix}/signed.txt`
    const content = `Yuumi OSS ${crypto.randomUUID()}`
    try {
      expect(await client.exists(key)).toBe(false)
      await client.write(key, content, { type: 'text/plain' })
      expect(await client.exists(key)).toBe(true)
      expect(await client.file(key).text()).toBe(content)
      const metadata = await client.stat(key)
      expect(metadata.size).toBe(new TextEncoder().encode(content).byteLength)
      expect(metadata.type).toContain('text/plain')

      const downloaded = await fetch(client.presign(key, { expiresIn: 60, method: 'GET' }))
      expect(downloaded.status).toBe(200)
      expect(await downloaded.text()).toBe(content)

      const uploaded = await fetch(client.presign(signedKey, { expiresIn: 60, method: 'PUT' }), {
        body: content,
        headers: { 'Content-Type': 'text/plain' },
        method: 'PUT',
      })
      expect(uploaded.ok).toBe(true)
      expect(await client.file(signedKey).text()).toBe(content)

      await client.delete(key)
      expect(await client.exists(key)).toBe(false)
    }
    finally {
      await Promise.all([client.delete(key), client.delete(signedKey)])
    }
    expect(await client.exists(signedKey)).toBe(false)
  }, 30000)
})
