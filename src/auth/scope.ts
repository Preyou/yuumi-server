import type { AuthManagerOptions } from './manager'
import type { SessionCookieOptions } from './session'
import env from '@/env'
import { createRedisConnection } from '@/redis/client'
import { createLocalAuth } from './local'
import { createAuthManager } from './manager'
import { createRedisAuthStateStore } from './stateStore'

interface ScopedAuthOptions extends Required<SessionCookieOptions> {
  namespace: string
}

interface ScopedLogtoOptions extends ScopedAuthOptions {
  apiPrefix: string
  loginCookieName: string
}

type LogtoOptions = Pick<AuthManagerOptions, 'apiPrefix' | 'cookieName' | 'cookiePath' | 'loginCookieName' | 'sessionOnly'> & { namespace: string }

export function createConfiguredLocalAuth({ namespace, ...cookies }: SessionCookieOptions & { namespace: string }) {
  const redis = createRedisConnection(env.redisUrl)
  return createLocalAuth({
    ...cookies,
    appOrigin: env.appOrigin,
    namespace,
    redis,
    sessionTtlSeconds: env.authSessionTtlSeconds,
    stateStore: createRedisAuthStateStore(redis, namespace),
  })
}

export function createConfiguredLogtoAuth({ namespace, ...options }: LogtoOptions) {
  if (!env.logtoConfigured) { return null }

  const redis = createRedisConnection(env.redisUrl)
  return createAuthManager({
    ...options,
    appOrigin: env.appOrigin,
    clientId: env.logtoAppId,
    clientSecret: env.logtoAppSecret,
    endpoint: env.logtoEndpoint,
    loginTtlSeconds: env.authLoginTtlSeconds,
    resource: env.logtoApiResource,
    scope: env.logtoApiScope,
    sessionTtlSeconds: env.authSessionTtlSeconds,
    stateStore: createRedisAuthStateStore(redis, namespace),
  })
}

export function createScopedLocalAuth({ namespace, ...cookies }: ScopedAuthOptions) {
  return createConfiguredLocalAuth({ ...cookies, namespace: `yuumi:${env.nodeEnv}:auth:scoped:${namespace}:local` })
}

export function createScopedLogtoAuth({ namespace, ...options }: ScopedLogtoOptions) {
  const manager = createConfiguredLogtoAuth({
    ...options,
    namespace: `yuumi:${env.nodeEnv}:auth:scoped:${namespace}:logto`,
    sessionOnly: true,
  })
  if (!manager) { return null }

  const { authenticate, clear, completeLogin, startLogin } = manager
  return { authenticate, clear, completeLogin, startLogin }
}
