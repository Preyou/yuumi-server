import type { OidcConfigResponse, Requester } from '@logto/js'
import type { AuthContext, SessionCookieOptions } from './session'
import type { AuthStateStore } from './stateStore'
import { discoveryPath, fetchOidcConfig, fetchTokenByAuthorizationCode, generateSignInUri, generateSignOutUri, verifyAndParseCodeFromCallbackUri } from '@logto/js'
import { and, eq } from 'drizzle-orm'
import { createRemoteJWKSet, errors as joseErrors, jwtVerify } from 'jose'
import { RESPONSE_CODES } from '@/constants/responseCodeMap'
import db from '@/db/pg/db'
import { userIdentities, users } from '@/db/pg/schemas'
import { ResponseCodeError } from '@/errors/responseCode'
import { createSessionManager, hashAuthValue as hash, randomAuthToken as randomBase64Url, toAuthUser as toUser } from './session'

export type { AuthContext, AuthUser } from './session'
export { SESSION_COOKIE_NAME } from './session'

export const LOGIN_COOKIE_NAME = 'yuumi_login'

export interface AuthManagerOptions extends SessionCookieOptions {
  apiPrefix: string
  appOrigin: string
  clientId: string
  clientSecret: string
  endpoint: string
  fetch?: typeof fetch
  loginCookieName?: string
  loginTtlSeconds: number
  resource: string
  scope: string
  sessionOnly?: boolean
  sessionTtlSeconds: number
  stateStore: AuthStateStore
}

interface IdentityProfile {
  email?: string
  emailVerified?: boolean
  image?: string
  name?: string
}

function safeReturnTo(input: string | undefined) {
  if (!input || !input.startsWith('/') || input.startsWith('//') || input.includes('\\')) {
    return '/'
  }
  const url = new URL(input, 'http://local.invalid')
  return `${url.pathname}${url.search}${url.hash}`
}

function textClaim(value: unknown) {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

function bearerToken(authorization: string | null) {
  const parts = authorization?.split(' ').filter(Boolean)
  if (parts?.length !== 2 || parts[0]?.toLowerCase() !== 'bearer') { return undefined }
  return parts[1]
}

function unavailable(cause: unknown) {
  return new ResponseCodeError(RESPONSE_CODES.SERVICE_UNAVAILABLE, '', { cause })
}

export function createAuthManager(options: AuthManagerOptions) {
  const fetcher = options.fetch ?? fetch
  const callbackUri = `${options.appOrigin}${options.apiPrefix}/auth/callback/logto`
  const callbackPath = new URL(callbackUri).pathname
  const sessions = createSessionManager(options)
  const loginCookieName = options.loginCookieName ?? LOGIN_COOKIE_NAME
  const loginCookieOptions = {
    httpOnly: true,
    path: options.cookiePath ?? '/',
    sameSite: 'lax',
    secure: new URL(options.appOrigin).protocol === 'https:',
  } as const
  let discoveryPromise: Promise<OidcConfigResponse> | undefined
  let jwks: ReturnType<typeof createRemoteJWKSet> | undefined

  const requester = (clientAuthenticated: boolean): Requester => async <T>(input: string | URL | Request, init?: RequestInit) => {
    const headers = new Headers(init?.headers)
    if (clientAuthenticated) {
      headers.set('authorization', `Basic ${btoa(`${options.clientId}:${options.clientSecret}`)}`)
    }
    let response: Response
    try {
      response = await fetcher(input, { ...init, headers })
    }
    catch (error) {
      throw unavailable(error)
    }
    if (!response.ok) {
      const error = new Error(`Logto request failed with HTTP ${response.status}`)
      throw response.status >= 500 ? unavailable(error) : new ResponseCodeError(RESPONSE_CODES.UNAUTHORIZED, '', { cause: error })
    }
    return await response.json() as T
  }

  async function discovery() {
    discoveryPromise ??= fetchOidcConfig(`${options.endpoint}${discoveryPath}`, requester(false)).catch((error) => {
      discoveryPromise = undefined
      throw error
    })
    return discoveryPromise
  }

  async function verifyJwt(token: string, audience: string) {
    const oidc = await discovery()
    jwks ??= createRemoteJWKSet(new URL(oidc.jwksUri))
    try {
      return await jwtVerify(token, jwks, {
        audience,
        issuer: oidc.issuer,
        requiredClaims: ['aud', 'exp', 'iat', 'iss', 'sub'],
      })
    }
    catch (error) {
      if (error instanceof TypeError || error instanceof joseErrors.JWKSTimeout) {
        throw unavailable(error)
      }
      throw new ResponseCodeError(RESPONSE_CODES.UNAUTHORIZED, '', { cause: error })
    }
  }

  async function findIdentity(issuer: string, subject: string) {
    const [row] = await db.select({ user: users })
      .from(userIdentities)
      .innerJoin(users, eq(userIdentities.userId, users.id))
      .where(and(eq(userIdentities.issuer, issuer), eq(userIdentities.subject, subject)))
      .limit(1)
    return row?.user
  }

  async function ensureIdentity(issuer: string, subject: string, profile: IdentityProfile = {}) {
    const existing = await findIdentity(issuer, subject)
    const profileUpdate = {
      ...(profile.email === undefined ? {} : { email: profile.email }),
      ...(profile.emailVerified === undefined ? {} : { emailVerified: profile.emailVerified }),
      ...(profile.image === undefined ? {} : { image: profile.image }),
      ...(profile.name === undefined ? {} : { name: profile.name }),
    }
    if (existing) {
      if (Object.keys(profileUpdate).length === 0) { return existing }
      const [updated] = await db.update(users).set(profileUpdate).where(eq(users.id, existing.id)).returning()
      return updated ?? existing
    }

    const id = `usr_${hash(`${issuer}\0${subject}`).slice(0, 32)}`
    await db.transaction(async (tx) => {
      await tx.insert(users).values({ id, ...profile }).onConflictDoNothing({ target: users.id })
      await tx.insert(userIdentities).values({ issuer, subject, userId: id }).onConflictDoNothing({ target: [userIdentities.issuer, userIdentities.subject] })
    })
    const created = await findIdentity(issuer, subject)
    if (!created) { throw new Error('Failed to persist external identity') }
    return created
  }

  async function verifyAccessToken(token: string) {
    const result = await verifyJwt(token, options.resource)
    const issuer = textClaim(result.payload.iss)
    const subject = textClaim(result.payload.sub)
    const scopes = textClaim(result.payload.scope)?.split(/\s+/) ?? []
    if (!issuer || !subject || !scopes.includes(options.scope)) {
      throw new ResponseCodeError(RESPONSE_CODES.UNAUTHORIZED)
    }
    return { issuer, payload: result.payload, subject }
  }

  return {
    async authenticate(request: Request): Promise<AuthContext> {
      if (options.sessionOnly && request.headers.has('authorization')) {
        throw new ResponseCodeError(RESPONSE_CODES.UNAUTHORIZED)
      }
      const authorization = request.headers.get('authorization')
      if (authorization) {
        const token = bearerToken(authorization)
        if (!token) { throw new ResponseCodeError(RESPONSE_CODES.UNAUTHORIZED) }
        const identity = await verifyAccessToken(token)
        const user = await findIdentity(identity.issuer, identity.subject)
        if (!user) { throw new ResponseCodeError(RESPONSE_CODES.AUTH_IDENTITY_NOT_PROVISIONED) }
        return { method: 'bearer', user: toUser(user), userId: user.id }
      }

      return sessions.authenticate(request)
    },

    async clear(request: Request) {
      sessions.requireOrigin(request)
      return { cookie: await sessions.clear(request) }
    },

    async completeLogin(request: Request) {
      const requestUrl = new URL(request.url)
      const state = requestUrl.searchParams.get('state')
      const browserState = new Bun.CookieMap(request.headers.get('cookie') ?? '').get(loginCookieName)
      if (!state || browserState !== state) { throw new ResponseCodeError(RESPONSE_CODES.BAD_REQUEST) }
      const transaction = await options.stateStore.consumeLogin(hash(state))
      if (!transaction) { throw new ResponseCodeError(RESPONSE_CODES.BAD_REQUEST) }
      let code: string
      try {
        if (requestUrl.pathname !== callbackPath) {
          throw new Error('OIDC callback path mismatch')
        }
        // 反向代理可以改写后端所见的 scheme/host；协议回调地址始终以配置的公开 Origin 为准。
        const publicCallbackUrl = new URL(callbackUri)
        publicCallbackUrl.search = requestUrl.search
        code = verifyAndParseCodeFromCallbackUri(publicCallbackUrl.href, callbackUri, state)
      }
      catch (error) {
        throw new ResponseCodeError(RESPONSE_CODES.BAD_REQUEST, '', { cause: error })
      }
      const oidc = await discovery()
      const token = await fetchTokenByAuthorizationCode({
        clientId: options.clientId,
        code,
        codeVerifier: transaction.codeVerifier,
        redirectUri: callbackUri,
        tokenEndpoint: oidc.tokenEndpoint,
      }, requester(true))
      const verified = await verifyJwt(token.idToken, options.clientId)
      if (verified.payload.nonce !== transaction.nonce || !verified.payload.sub) {
        throw new ResponseCodeError(RESPONSE_CODES.UNAUTHORIZED)
      }
      const user = await ensureIdentity(oidc.issuer, verified.payload.sub, {
        email: textClaim(verified.payload.email),
        emailVerified: verified.payload.email_verified === true,
        image: textClaim(verified.payload.picture),
        name: textClaim(verified.payload.name),
      })
      return {
        cookies: [
          await sessions.create(user.id),
          new Bun.Cookie(loginCookieName, '', {
            ...loginCookieOptions,
            expires: new Date(0),
            maxAge: 0,
          }).serialize(),
        ],
        returnTo: transaction.returnTo,
      }
    },

    async logout(request: Request) {
      sessions.requireOrigin(request)
      const oidc = await discovery()
      return {
        cookie: await sessions.clear(request),
        redirect: generateSignOutUri({ clientId: options.clientId, endSessionEndpoint: oidc.endSessionEndpoint, postLogoutRedirectUri: options.appOrigin }),
      }
    },

    async provision(request: Request) {
      const token = bearerToken(request.headers.get('authorization'))
      if (!token) { throw new ResponseCodeError(RESPONSE_CODES.UNAUTHORIZED) }
      const identity = await verifyAccessToken(token)
      const user = await ensureIdentity(identity.issuer, identity.subject)
      return toUser(user)
    },

    async startLogin(returnTo?: string) {
      const oidc = await discovery()
      const state = randomBase64Url()
      const nonce = randomBase64Url()
      const codeVerifier = randomBase64Url(64)
      const codeChallenge = hash(codeVerifier)
      await options.stateStore.createLogin(hash(state), {
        codeVerifier,
        nonce,
        returnTo: safeReturnTo(returnTo),
      }, options.loginTtlSeconds)
      return {
        cookie: new Bun.Cookie(loginCookieName, state, {
          ...loginCookieOptions,
          maxAge: options.loginTtlSeconds,
        }).serialize(),
        redirect: generateSignInUri({
          authorizationEndpoint: oidc.authorizationEndpoint,
          clientId: options.clientId,
          codeChallenge,
          extraParams: { nonce },
          includeReservedScopes: false,
          redirectUri: callbackUri,
          scopes: ['openid', 'profile', 'email'],
          state,
        }),
      }
    },
  }
}

export type AuthManager = ReturnType<typeof createAuthManager>
