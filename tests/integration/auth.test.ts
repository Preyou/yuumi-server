import { afterAll, expect, test } from 'bun:test'
import { eq } from 'drizzle-orm'
import { Elysia } from 'elysia'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'
import { createAuthManager, LOGIN_COOKIE_NAME, SESSION_COOKIE_NAME } from '../../src/auth/manager'
import { createRedisAuthStateStore } from '../../src/auth/stateStore'
import { RESPONSE_CODES } from '../../src/constants/responseCodeMap'
import { db } from '../../src/db/pg'
import { userIdentities, users } from '../../src/db/pg/schemas'
import env from '../../src/env'
import { createFormatResponsePlugin } from '../../src/plugins/formatResponse'
import { createAuthPlugin } from '../../src/plugins/sessionAuth'
import { createRedisConnection } from '../../src/redis/client'

// 隔离的模拟 Logto + 真实 PostgreSQL，覆盖 PKCE、OIDC 校验、Cookie 与 API Resource Token。
const testId = crypto.randomUUID()
const browserSubject = `browser-${testId}`
const apifoxSubject = `apifox-${testId}`
const clientId = `client-${testId}`
const clientSecret = `secret-${testId}`
const resource = `https://api.test/${testId}`
const redis = createRedisConnection(env.redisUrl)
const stateStore = createRedisAuthStateStore(redis, `yuumi:test:${testId}:auth`)
const keys = await generateKeyPair('RS256')
const jwk = { ...await exportJWK(keys.publicKey), alg: 'RS256', kid: testId, use: 'sig' }
let expectedChallenge = ''
let expectedNonce = ''

let upstreamOrigin = ''
const upstream = Bun.serve({
  async fetch(request): Promise<Response> {
    const path = new URL(request.url).pathname
    if (path.endsWith('openid-configuration')) {
      return Response.json({
        authorization_endpoint: `${upstreamOrigin}/authorize`,
        end_session_endpoint: `${upstreamOrigin}/logout`,
        issuer: upstreamOrigin,
        jwks_uri: `${upstreamOrigin}/jwks`,
        revocation_endpoint: `${upstreamOrigin}/revoke`,
        token_endpoint: `${upstreamOrigin}/token`,
        userinfo_endpoint: `${upstreamOrigin}/me`,
      })
    }
    if (path === '/jwks') { return Response.json({ keys: [jwk] }) }
    if (path === '/token') {
      const body = new URLSearchParams(await request.text())
      expect(body.get('code')).toBe('test-code')
      expect(new Bun.CryptoHasher('sha256').update(body.get('code_verifier')!).digest('base64url')).toBe(expectedChallenge)
      expect(request.headers.get('authorization')).toBe(`Basic ${btoa(`${clientId}:${clientSecret}`)}`)
      const idToken = await new SignJWT({ email: `${testId}@example.test`, email_verified: true, name: 'OIDC Test', nonce: expectedNonce })
        .setProtectedHeader({ alg: 'RS256', kid: testId })
        .setSubject(browserSubject)
        .setIssuer(upstreamOrigin)
        .setAudience(clientId)
        .setIssuedAt()
        .setExpirationTime('1h')
        .sign(keys.privateKey)
      return Response.json({ access_token: 'unused', expires_in: 3600, id_token: idToken, scope: 'openid profile email' })
    }
    return new Response(null, { status: 404 })
  },
  port: 0,
})
upstreamOrigin = upstream.url.origin

const appOrigin = 'https://yuumi.test'
const managerOptions = {
  apiPrefix: '/api',
  appOrigin,
  clientId,
  clientSecret,
  endpoint: upstreamOrigin,
  loginTtlSeconds: 600,
  resource,
  scope: 'api',
  sessionTtlSeconds: 3600,
  stateStore,
}
const manager = createAuthManager(managerOptions)
const app = new Elysia()
  .use(createFormatResponsePlugin())
  .use(createAuthPlugin(manager))
  .get('/protected', ({ auth, format }) => format(auth.user))
  .post('/write', ({ format }) => format('ok'))

async function accessToken(subject: string, scope = 'api') {
  return new SignJWT({ scope })
    .setProtectedHeader({ alg: 'RS256', kid: testId })
    .setSubject(subject)
    .setIssuer(upstreamOrigin)
    .setAudience(resource)
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(keys.privateKey)
}

afterAll(async () => {
  const identities = await db.select({ userId: userIdentities.userId }).from(userIdentities).where(eq(userIdentities.issuer, upstreamOrigin))
  for (const identity of identities) { await db.delete(users).where(eq(users.id, identity.userId)) }
  redis.close()
  upstream.stop(true)
})

test('后端 OIDC 登录创建随机 Cookie 会话并执行同源写保护', async () => {
  const login = await manager.startLogin('/home/main')
  const loginUrl = new URL(login.redirect)
  expectedNonce = loginUrl.searchParams.get('nonce')!
  expectedChallenge = loginUrl.searchParams.get('code_challenge')!
  expect(expectedNonce).toBeTruthy()
  expect(loginUrl.searchParams.get('redirect_uri')).toBe(`${appOrigin}/api/auth/callback/logto`)
  expect(loginUrl.searchParams.get('scope')).toBe('openid profile email')

  const state = loginUrl.searchParams.get('state')!
  const stateHash = new Bun.CryptoHasher('sha256').update(state).digest('base64url')
  // 开发环境由 Vite 代理到内部地址，后端所见 origin 不等于 Logto 注册的公开回调 origin。
  const completed = await manager.completeLogin(new Request(`http://127.0.0.1:3100/api/auth/callback/logto?code=test-code&state=${state}&iss=${encodeURIComponent(upstreamOrigin)}`, { headers: { cookie: `${LOGIN_COOKIE_NAME}=${state}` } }))
  expect(completed.returnTo).toBe('/home/main')
  expect(completed.cookies[0]).toContain(`${SESSION_COOKIE_NAME}=`)
  expect(completed.cookies[0]).toContain('HttpOnly')
  expect(completed.cookies[0]).toContain('SameSite=Lax')
  expect(completed.cookies[1]).toContain(`${LOGIN_COOKIE_NAME}=`)
  expect(await stateStore.consumeLogin(stateHash)).toBeUndefined()

  const cookie = completed.cookies[0].split(';', 1)[0]
  const protectedResponse = await app.handle(new Request('http://local/protected', { headers: { cookie } }))
  expect(protectedResponse.status).toBe(200)
  expect(await protectedResponse.json()).toMatchObject({ data: { email: `${testId}@example.test`, name: 'OIDC Test' } })
  expect((await app.handle(new Request('http://local/write', { headers: { cookie }, method: 'POST' }))).status).toBe(403)
  expect((await app.handle(new Request('http://local/write', { headers: { cookie, origin: appOrigin }, method: 'POST' }))).status).toBe(200)

  const logout = await manager.logout(new Request(`${appOrigin}/api/auth/logout`, { headers: { cookie, origin: appOrigin }, method: 'POST' }))
  expect(new URL(logout.redirect).pathname).toBe('/logout')
  expect(logout.cookie).toContain('Max-Age=0')
  expect((await app.handle(new Request('http://local/protected', { headers: { cookie } }))).status).toBe(401)
})

test('Apifox Logto Access Token 需先幂等建档，再以 Bearer 访问业务接口', async () => {
  const token = await accessToken(apifoxSubject)
  expect((await app.handle(new Request('http://local/protected', { headers: { authorization: `Bearer ${token}` } }))).status).toBe(403)
  const first = await manager.provision(new Request('http://local', { headers: { authorization: `Bearer ${token}` } }))
  const second = await manager.provision(new Request('http://local', { headers: { authorization: `Bearer ${token}` } }))
  expect(second.id).toBe(first.id)
  expect((await app.handle(new Request('http://local/protected', { headers: { authorization: `Bearer ${token}` } }))).status).toBe(200)
  const wrongScope = await accessToken(apifoxSubject, 'other')
  expect((await app.handle(new Request('http://local/protected', { headers: { authorization: `Bearer ${wrongScope}` } }))).status).toBe(401)
  expect((await app.handle(new Request('http://local/protected'))).status).toBe(401)
})

test('扩展 Logto 校验专用回调和 Cookie，只使用当前实例会话', async () => {
  const apiPrefix = '/api/extension'
  const cookieName = 'test_logto_session'
  const loginCookieName = 'test_logto_login'
  const scopedStore = createRedisAuthStateStore(redis, `yuumi:test:${testId}:scoped`)
  const scoped = createAuthManager({
    ...managerOptions,
    apiPrefix,
    cookieName,
    cookiePath: apiPrefix,
    loginCookieName,
    sessionOnly: true,
    stateStore: scopedStore,
  })
  const login = await scoped.startLogin('/authentication')
  const loginUrl = new URL(login.redirect)
  const state = loginUrl.searchParams.get('state')!
  const callbackPath = `${apiPrefix}/auth/callback/logto`
  const callbackUrl = `http://127.0.0.1:3100${callbackPath}?code=test-code&state=${state}&iss=${encodeURIComponent(upstreamOrigin)}`
  expectedNonce = loginUrl.searchParams.get('nonce')!
  expectedChallenge = loginUrl.searchParams.get('code_challenge')!
  expect(loginUrl.searchParams.get('redirect_uri')).toBe(`${appOrigin}${callbackPath}`)
  expect(Bun.Cookie.parse(login.cookie)).toMatchObject({ name: loginCookieName, path: apiPrefix, secure: true })
  await expect(scoped.completeLogin(new Request(callbackUrl, { headers: { cookie: `${LOGIN_COOKIE_NAME}=${state}` } })))
    .rejects
    .toMatchObject({ code: RESPONSE_CODES.BAD_REQUEST })
  const completed = await scoped.completeLogin(new Request(callbackUrl, { headers: { cookie: `${loginCookieName}=${state}` } }))
  const cookie = completed.cookies[0].split(';', 1)[0]!
  expect(completed.returnTo).toBe('/authentication')
  expect(Bun.Cookie.parse(completed.cookies[0])).toMatchObject({ name: cookieName, path: apiPrefix, secure: true })
  expect(Bun.Cookie.parse(completed.cookies[1])).toMatchObject({ maxAge: 0, name: loginCookieName, path: apiPrefix })
  const requestUrl = `${appOrigin}${apiPrefix}/auth`
  const signedIn = new Request(requestUrl, { headers: { cookie } })
  expect((await scoped.authenticate(signedIn)).method).toBe('session')
  const renamedCookie = cookie.replace(`${cookieName}=`, `${SESSION_COOKIE_NAME}=`)
  await expect(manager.authenticate(new Request(requestUrl, { headers: { cookie: renamedCookie } })))
    .rejects
    .toMatchObject({ code: RESPONSE_CODES.UNAUTHORIZED })
  const token = await accessToken(browserSubject)
  await expect(scoped.authenticate(new Request(requestUrl, { headers: { authorization: `Bearer ${token}`, cookie } })))
    .rejects
    .toMatchObject({ code: RESPONSE_CODES.UNAUTHORIZED })
  await expect(scoped.clear(new Request(requestUrl, { headers: { cookie }, method: 'POST' })))
    .rejects
    .toMatchObject({ code: RESPONSE_CODES.FORBIDDEN })
  const cleared = await scoped.clear(new Request(requestUrl, { headers: { cookie, origin: appOrigin }, method: 'POST' }))
  expect(Object.keys(cleared)).toEqual(['cookie'])
  expect(Bun.Cookie.parse(cleared.cookie)).toMatchObject({ maxAge: 0, name: cookieName, path: apiPrefix })
  await expect(scoped.authenticate(signedIn)).rejects.toMatchObject({ code: RESPONSE_CODES.UNAUTHORIZED })
})
