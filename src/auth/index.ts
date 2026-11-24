import type { AuthContext } from './session'
import { RESPONSE_CODES } from '@/constants/responseCodeMap'
import env from '@/env'
import { ResponseCodeError } from '@/errors/responseCode'
import { createConfiguredLocalAuth, createConfiguredLogtoAuth } from './scope'

const namespace = `yuumi:${env.nodeEnv}:auth`
const logto = env.authMode === 'logto'
  ? createConfiguredLogtoAuth({ apiPrefix: env.apiPrefix, namespace })
  : undefined
const local = env.authMode === 'local'
  ? createConfiguredLocalAuth({ namespace: `${namespace}:local` })
  : undefined

function requireLogto() {
  if (env.authMode !== 'logto') { throw new ResponseCodeError(RESPONSE_CODES.NOT_FOUND) }
  if (!logto) { throw new ResponseCodeError(RESPONSE_CODES.AUTH_PROVIDER_NOT_CONFIGURED) }
  return logto
}

function requireLocal() {
  if (!local) { throw new ResponseCodeError(RESPONSE_CODES.NOT_FOUND) }
  return local
}

export const authConfig = { configured: Boolean(logto || local), mode: env.authMode }

export const authManager = {
  async authenticate(request: Request): Promise<AuthContext> {
    const active = logto ?? local
    if (!active) { throw new ResponseCodeError(RESPONSE_CODES.UNAUTHORIZED) }
    return active.authenticate(request)
  },
  completeLogin: (request: Request) => requireLogto().completeLogin(request),
  loginLocal: (request: Request, input: { password: string, username: string }) => requireLocal().login(request, input),
  logout: (request: Request) => env.authMode === 'local' ? requireLocal().logout(request) : requireLogto().logout(request),
  provision: (request: Request) => requireLogto().provision(request),
  startLogin: (returnTo?: string) => requireLogto().startLogin(returnTo),
}

export { LOGIN_COOKIE_NAME } from './manager'
export type { AuthManagerOptions } from './manager'
export { SESSION_COOKIE_NAME } from './session'
export type { AuthContext, AuthUser } from './session'
export type { AuthStateStore, LoginTransaction } from './stateStore'
