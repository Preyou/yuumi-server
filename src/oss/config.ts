export interface OssConfig {
  readonly accessKeyId: string
  readonly bucket: string
  readonly endpoint: string
  readonly region: string
  readonly secretAccessKey: string
  readonly virtualHostedStyle: boolean
}

type RawEnv = Record<string, string | undefined>

function readBoolean(raw: RawEnv, key: string): boolean {
  const value = raw[key]?.trim()
  if (!value || value === 'false') {
    return false
  }
  if (value === 'true') {
    return true
  }
  throw new TypeError(`[env] ${key} must be true or false`)
}

function required(raw: RawEnv, key: string): string {
  const value = raw[key]
  if (!value?.trim()) {
    throw new Error(`[env] Missing required env var: ${key}`)
  }
  return value
}

export function readOssSettings(raw: RawEnv): Readonly<OssConfig> | undefined {
  if (!readBoolean(raw, 'OSS_ENABLED')) {
    return undefined
  }

  const endpoint = required(raw, 'OSS_ENDPOINT').trim()
  const url = URL.parse(endpoint)
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new TypeError('[env] OSS_ENDPOINT must be an HTTP(S) URL without credentials, query or fragment')
  }

  return Object.freeze({
    accessKeyId: required(raw, 'OSS_ACCESS_KEY_ID'),
    bucket: required(raw, 'OSS_BUCKET').trim(),
    endpoint,
    region: raw.OSS_REGION?.trim() || 'us-east-1',
    secretAccessKey: required(raw, 'OSS_SECRET_ACCESS_KEY'),
    virtualHostedStyle: readBoolean(raw, 'OSS_VIRTUAL_HOSTED_STYLE'),
  })
}
