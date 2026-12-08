// Local deterministic provider double. No email or external network is used.
import http from 'node:http'
const id = '00000000-0000-4000-8000-000000000001'
const user = { id, aud: 'authenticated', role: 'authenticated', email: 'review@example.test', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() }
const jwt = () => `${Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')}.${Buffer.from(JSON.stringify({ sub: id, session_id: 'local-mock-recovery-session', aud: 'authenticated', exp: Math.floor(Date.now()/1000)+3600 })).toString('base64url')}.${Buffer.from('local-mock-signature').toString('base64url')}`
const session = () => ({ access_token: jwt(), refresh_token: 'local-mock-refresh', expires_in: 3600, token_type: 'bearer', user })
http.createServer(async (req, res) => {
  let body = ''; for await (const chunk of req) body += chunk
  const data = body ? JSON.parse(body) : {}
  res.setHeader('Content-Type', 'application/json')
  if (req.url === '/health') return res.end('{}')
  if (req.url?.startsWith('/auth/v1/recover')) return res.end('{}')
  if (req.url === '/auth/v1/verify' && data.token_hash === 'local-review') return res.end(JSON.stringify(session()))
  if (req.url?.startsWith('/auth/v1/token') && data.auth_code === 'local-code') return res.end(JSON.stringify(session()))
  if (req.url === '/auth/v1/user' && req.headers.authorization?.startsWith('Bearer ')) return res.end(JSON.stringify(user))
  if (req.url?.startsWith('/auth/v1/logout')) return res.end('{}')
  res.statusCode = 400; res.end(JSON.stringify({ code: 'otp_expired', msg: 'Invalid or expired local mock link' }))
}).listen(54329, 'localhost', () => console.log('LOCAL MOCK ONLY on localhost:54329'))
