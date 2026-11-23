import env from '../env'
import { createRedisConnection } from '../redis/client'
import { createAuthManager } from './manager'
import { createRedisAuthStateStore } from './stateStore'

const redis = createRedisConnection(env.redisUrl)
const stateStore = createRedisAuthStateStore(redis, `yuumi:${env.nodeEnv}:auth`)

export const authManager = createAuthManager({
  apiPrefix: env.apiPrefix,
  appOrigin: env.appOrigin,
  clientId: env.logtoAppId,
  clientSecret: env.logtoAppSecret,
  endpoint: env.logtoEndpoint,
  loginTtlSeconds: env.authLoginTtlSeconds,
  resource: env.logtoApiResource,
  scope: env.logtoApiScope,
  sessionTtlSeconds: env.authSessionTtlSeconds,
  stateStore,
})

export { LOGIN_COOKIE_NAME, SESSION_COOKIE_NAME } from './manager'
export type { AuthContext, AuthManager, AuthUser } from './manager'
export type { AuthStateStore, LoginTransaction } from './stateStore'
