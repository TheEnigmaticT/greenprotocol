import { createHmac, timingSafeEqual } from 'node:crypto'
import { cookies } from 'next/headers'
import { createClient } from '@/lib/supabase/server'
import type { Session } from '@supabase/supabase-js'

export const RECOVERY_COOKIE = 'gc-password-recovery'
const TTL = 15 * 60

export function siteOrigin() {
  const value = process.env.NEXT_PUBLIC_SITE_URL
  if (!value) throw new Error('NEXT_PUBLIC_SITE_URL is required')
  const url = new URL(value)
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash ||
      (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)))) {
    throw new Error('Site URL must be a trusted HTTPS origin (HTTP localhost is allowed)')
  }
  return url.origin
}
function secret() {
  const value = process.env.PASSWORD_RECOVERY_SECRET
  if (!value || value.length < 32) throw new Error('PASSWORD_RECOVERY_SECRET must have at least 32 characters')
  return value
}
export function assertRecoveryConfigured() { siteOrigin(); secret() }
function sign(payload: string) { return createHmac('sha256', secret()).update(payload).digest('base64url') }
function sessionIdentity(accessToken: string) {
  try {
    const claims = JSON.parse(Buffer.from(accessToken.split('.')[1], 'base64url').toString())
    return typeof claims.sub === 'string' && typeof claims.session_id === 'string'
      ? { uid: claims.sub, sid: claims.session_id } : null
  } catch { return null }
}
export async function clearRecovery() { (await cookies()).delete(RECOVERY_COOKIE) }
export async function grantRecovery(session: Session) {
  // The session comes only from a successful recovery OTP or PKCE exchange.
  const identity = sessionIdentity(session.access_token)
  if (!identity || identity.uid !== session.user.id) throw new Error('Missing recovery session ID')
  const payload = Buffer.from(JSON.stringify({ ...identity, exp: Date.now() + TTL * 1000 })).toString('base64url')
  ;(await cookies()).set(RECOVERY_COOKIE, `${payload}.${sign(payload)}`, {
    httpOnly: true, secure: siteOrigin().startsWith('https:'), sameSite: 'lax', path: '/', maxAge: TTL,
  })
}
export async function recoveryClient() {
  const value = (await cookies()).get(RECOVERY_COOKIE)?.value
  if (!value) return null
  try {
    const [payload, signature, extra] = value.split('.')
    if (extra || !signature) return null
    const expected = Buffer.from(sign(payload))
    const actual = Buffer.from(signature)
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null
    const grant = JSON.parse(Buffer.from(payload, 'base64url').toString())
    if (!Number.isFinite(grant.exp) || grant.exp <= Date.now()) return null
    const client = await createClient()
    const { data: { session }, error } = await client.auth.getSession()
    if (error || !session) return null
    const identity = sessionIdentity(session.access_token)
    if (!identity || identity.sid !== grant.sid || identity.uid !== grant.uid) return null
    // Never trust the user from getSession/cookies without provider verification.
    const { data: { user }, error: userError } = await client.auth.getUser(session.access_token)
    if (userError || !user || user.id !== grant.uid) return null
    return client
  } catch { return null }
}
export function sameOrigin(request: Request) {
  return request.headers.get('origin') === siteOrigin() && request.headers.get('content-type')?.split(';')[0] === 'application/json'
}
