import { Elysia } from 'elysia'
import { z } from 'zod'
import { authManager } from '@/auth'
import { RESPONSE_CODES } from '@/constants/responseCodeMap'
import env from '@/env'
import { responseDTO } from '@/plugins/formatResponse'

/** 对外认证协议服务；OIDC 重定向端点保留原生响应，建档端点使用业务 envelope。 */
export const authService = new Elysia({ name: 'auth-service' })
  .group('/auth', app => app
    .get('/login', async ({ query }) => {
      const result = await authManager.startLogin(query.returnTo)
      return new Response(null, { headers: { 'location': result.redirect, 'set-cookie': result.cookie }, status: 302 })
    }, {
      detail: { security: [], tags: ['auth'] },
      query: z.object({ returnTo: z.string().optional() }),
    })
    .get('/callback/logto', async ({ request }) => {
      const result = await authManager.completeLogin(request)
      const headers = new Headers({ location: result.returnTo })
      for (const cookie of result.cookies) { headers.append('set-cookie', cookie) }
      return new Response(null, { headers, status: 302 })
    }, { detail: { security: [], tags: ['auth'] } })
    .post('/logout', async ({ request }) => {
      const result = await authManager.logout(request)
      return new Response(null, { headers: { 'location': result.redirect, 'set-cookie': result.cookie }, status: 302 })
    }, { detail: { security: [{ sessionCookie: [] }], tags: ['auth'] } })
    .post('/provision', async ({ request }) => ({ code: RESPONSE_CODES.SUCCESS, data: await authManager.provision(request), message: '' }), {
      detail: { security: [{ logtoOAuth: [env.logtoApiScope] }], tags: ['auth'] },
      response: {
        200: responseDTO(z.object({ email: z.string().nullable(), id: z.string(), image: z.string().nullable(), name: z.string().nullable() })),
      },
    }))
