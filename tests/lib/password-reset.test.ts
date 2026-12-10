import { beforeEach, describe, expect, it, vi } from 'vitest'
import { GET as callback } from '@/app/auth/callback/route'

const { auth, jar } = vi.hoisted(() => ({
  auth: { verifyOtp: vi.fn(), exchangeCodeForSession: vi.fn(), resetPasswordForEmail: vi.fn(), getSession: vi.fn(), getUser: vi.fn(), updateUser: vi.fn(), signOut: vi.fn() },
  jar: new Map<string, string>(),
}))
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth }) }))
vi.mock('next/headers', () => ({ cookies: async () => ({ get: (k: string) => jar.has(k) ? { value: jar.get(k) } : undefined, set: (k: string, v: string) => jar.set(k, v), delete: (k: string) => jar.delete(k) }) }))
const token = (sid = 'recovery-session') => `header.${Buffer.from(JSON.stringify({ sub: 'user-1', session_id: sid })).toString('base64url')}.signature`
const session = { access_token: token(), user: { id: 'user-1' } }
beforeEach(() => {
  vi.resetAllMocks(); jar.clear()
  process.env.NEXT_PUBLIC_SITE_URL = 'http://localhost:3217'
  process.env.PASSWORD_RECOVERY_SECRET = 'local-test-secret-not-for-production-123456'
  auth.verifyOtp.mockResolvedValue({ data: { session, user: session.user }, error: null })
  auth.exchangeCodeForSession.mockResolvedValue({ data: { session, user: session.user, redirectType: 'PASSWORD_RECOVERY' }, error: null })
  auth.getSession.mockResolvedValue({ data: { session }, error: null })
  auth.getUser.mockResolvedValue({ data: { user: session.user }, error: null })
  auth.updateUser.mockResolvedValue({ error: null })
  auth.signOut.mockResolvedValue({ error: null })
  auth.resetPasswordForEmail.mockResolvedValue({ error: null })
})

describe('recovery callback regression', () => {
  it('cannot turn a signin code into recovery by adding an unsupported token', async () => {
    auth.exchangeCodeForSession.mockResolvedValue({ data: { session, redirectType: null }, error: null })
    const { GET } = await import('@/app/auth/recovery/route')
    const res = await GET(new Request('http://localhost:3217/auth/recovery?code=signin&token_hash=fake&type=signup'))
    expect(res.headers.get('location')).toContain('error=link')
    expect(jar.size).toBe(0)
  })
  it('requires recovery redirectType for PKCE, not merely an existing signin', async () => {
    auth.exchangeCodeForSession.mockResolvedValue({ data: { session, redirectType: null }, error: null })
    const { GET } = await import('@/app/auth/recovery/route')
    const res = await GET(new Request('http://localhost:3217/auth/recovery?code=signin&next=https://evil.test'))
    expect(res.headers.get('location')).toBe('http://localhost:3217/reset-password?error=link')
    expect(jar.size).toBe(0)
  })
  it('preserves email confirmation behavior', async () => {
    const res = await callback(new Request('http://localhost:3217/auth/callback?token_hash=secret&type=signup'))
    expect(res.headers.get('location')).toBe('http://localhost:3217/login?message=confirmed')
  })
  it('preserves normal code exchange and safe return targets', async () => {
    auth.exchangeCodeForSession.mockResolvedValue({ data: { session, redirectType: null }, error: null })
    const res = await callback(new Request('http://localhost:3217/auth/callback?code=signin&next=https://evil.test'))
    expect(res.headers.get('location')).toBe('http://localhost:3217/dashboard')
  })
  it('recognizes recovery codes even through the shared callback', async () => {
    const res = await callback(new Request('http://localhost:3217/auth/callback?code=recovery&next=//evil.test'))
    expect(res.headers.get('location')).toBe('http://localhost:3217/reset-password')
  })
  it('rejects unsupported token types without contacting provider', async () => {
    const res = await callback(new Request('http://localhost:3217/auth/callback?token_hash=secret&type=invite'))
    expect(auth.verifyOtp).not.toHaveBeenCalled()
    expect(res.headers.get('location')).toBe('http://localhost:3217/login?error=verification')
  })
  it('opens new-password form instead of claiming password was reset', async () => {
    const res = await callback(new Request('http://localhost:3217/auth/callback?token_hash=secret&type=recovery'))
    expect(res.headers.get('location')).toBe('http://localhost:3217/reset-password')
  })
})

const request = (path: string, body: unknown, origin = 'http://localhost:3217') => new Request(`http://localhost:3217${path}`, { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body) })
const valid = { password: 'new secure password 123', confirmPassword: 'new secure password 123' }
async function recover() { await callback(new Request('http://localhost:3217/auth/callback?token_hash=secret&type=recovery')) }
async function update(body: unknown = valid, origin?: string) {
  const { POST } = await import('@/app/api/auth/update-password/route')
  return POST(request('/api/auth/update-password', body, origin))
}
async function reset(body: unknown = { email: ' user@example.test ' }, origin?: string) {
  const { POST } = await import('@/app/api/auth/password-reset/route')
  return POST(request('/api/auth/password-reset', body, origin))
}
describe('password reset request', () => {
  it('uses the configured origin and a fixed recovery callback', async () => {
    const res = await reset()
    expect(res.status).toBe(200)
    expect(auth.resetPasswordForEmail).toHaveBeenCalledWith('user@example.test', { redirectTo: 'http://localhost:3217/auth/recovery' })
  })
  it.each([null, { message: 'unknown user' }, { message: 'rate limited' }])('does not enumerate provider results %j', async error => {
    auth.resetPasswordForEmail.mockResolvedValue({ error })
    const res = await reset()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ message: 'If an account exists for that email, we will send a password reset link. Check your inbox and spam folder.' })
  })
  it('hides thrown provider failures', async () => {
    auth.resetPasswordForEmail.mockRejectedValue(new Error('private provider detail'))
    expect((await reset()).status).toBe(200)
  })
  it.each(['', 'not-email', null, 123])('validates email %j without provider calls', async email => {
    expect((await reset({ email })).status).toBe(400)
    expect(auth.resetPasswordForEmail).not.toHaveBeenCalled()
  })
  it('rejects cross-origin requests', async () => {
    expect((await reset(undefined, 'https://evil.test')).status).toBe(403)
    expect(auth.resetPasswordForEmail).not.toHaveBeenCalled()
  })
})
describe('recovery-only password update', () => {
  it('refuses an ordinary authenticated session without a recovery grant', async () => {
    expect((await update()).status).toBe(401)
    expect(auth.updateUser).not.toHaveBeenCalled()
  })
  it('saves the password, consumes grant and signs out only after update succeeds', async () => {
    await recover()
    const res = await update()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, signedOut: true })
    expect(auth.updateUser).toHaveBeenCalledWith({ password: valid.password })
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
    expect(jar.size).toBe(0)
    expect((await update()).status).toBe(401)
  })
  it.each([{ password: 'short', confirmPassword: 'short' }, { ...valid, confirmPassword: 'different' }, { password: 1 }, null, { password: 'x'.repeat(129), confirmPassword: 'x'.repeat(129) }])('rejects invalid passwords %j', async body => {
    await recover()
    expect((await update(body)).status).toBe(400)
    expect(auth.updateUser).not.toHaveBeenCalled()
  })
  it('never claims success when the provider rejects the password', async () => {
    await recover()
    auth.updateUser.mockResolvedValue({ error: { message: 'private detail' } })
    const res = await update()
    expect(res.status).toBe(400)
    expect(await res.text()).not.toContain('private detail')
    expect(auth.signOut).not.toHaveBeenCalled()
    expect(jar.size).toBe(1)
  })
  it('handles thrown update failures without success or logout', async () => {
    await recover(); auth.updateUser.mockRejectedValue(new Error('offline'))
    expect((await update()).status).toBe(503)
    expect(auth.signOut).not.toHaveBeenCalled()
  })
  it('reports a saved password separately from failed session cleanup', async () => {
    await recover(); auth.signOut.mockResolvedValue({ error: { message: 'offline' } })
    const res = await update()
    expect(await res.json()).toEqual({ ok: true, signedOut: false })
    expect(jar.size).toBe(0)
  })
  it('blocks a different signin session even for the same user', async () => {
    await recover()
    auth.getSession.mockResolvedValue({ data: { session: { ...session, access_token: token('ordinary-signin') } }, error: null })
    expect((await update()).status).toBe(401)
    expect(auth.updateUser).not.toHaveBeenCalled()
  })
  it('requires provider-verified user identity', async () => {
    await recover(); auth.getUser.mockResolvedValue({ data: { user: null }, error: { message: 'expired' } })
    expect((await update()).status).toBe(401)
    expect(auth.updateUser).not.toHaveBeenCalled()
  })
  it('rejects tampered grants', async () => {
    await recover()
    for (const [k, v] of jar) jar.set(k, v + 'tampered')
    expect((await update()).status).toBe(401)
    expect(auth.updateUser).not.toHaveBeenCalled()
  })
  it('rejects expired grants', async () => {
    await recover()
    const now = Date.now(); const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 16 * 60 * 1000)
    try { expect((await update()).status).toBe(401) } finally { clock.mockRestore() }
    expect(auth.updateUser).not.toHaveBeenCalled()
  })
  it('rejects cross-origin password updates', async () => {
    await recover()
    expect((await update(valid, 'https://evil.test')).status).toBe(403)
    expect(auth.updateUser).not.toHaveBeenCalled()
  })
})
describe('invalid recovery links', () => {
  it.each(['', '?error=access_denied', '?token_hash=used&type=recovery', '?code=expired'])('has a safe invalid-link outcome %s', async suffix => {
    auth.verifyOtp.mockResolvedValue({ data: { session: null }, error: { message: 'used' } })
    auth.exchangeCodeForSession.mockResolvedValue({ data: { session: null }, error: { message: 'expired' } })
    const { GET } = await import('@/app/auth/recovery/route')
    const res = await GET(new Request(`http://localhost:3217/auth/recovery${suffix}`))
    expect(res.headers.get('location')).toBe('http://localhost:3217/reset-password?error=link')
    expect(jar.size).toBe(0)
    expect(auth.updateUser).not.toHaveBeenCalled()
  })
})

describe('recovery security configuration and wire responses', () => {
  it('uses trusted configured origin even when callback request host differs', async () => {
    const res = await callback(new Request('http://attacker.test/auth/callback?code=recovery'))
    expect(res.headers.get('location')).toBe('http://localhost:3217/reset-password')
  })
  it('sets no-store and no-referrer on shared PKCE recovery redirects', async () => {
    const res = await callback(new Request('http://localhost:3217/auth/callback?code=recovery'))
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(res.headers.get('referrer-policy')).toBe('no-referrer')
  })
  it('does not send reset mail when recovery signing is unconfigured', async () => {
    delete process.env.PASSWORD_RECOVERY_SECRET
    const res = await reset()
    expect(res.status).toBe(503)
    expect(auth.resetPasswordForEmail).not.toHaveBeenCalled()
  })
  it('fails closed without a strong signing secret', async () => {
    process.env.PASSWORD_RECOVERY_SECRET = 'weak'
    const res = await callback(new Request('http://localhost:3217/auth/callback?token_hash=secret&type=recovery'))
    expect(res.headers.get('location')).toContain('error=link')
    expect(jar.size).toBe(0)
  })
  it('rejects absent Origin and non-JSON updates before contacting auth', async () => {
    const { POST } = await import('@/app/api/auth/update-password/route')
    const res = await POST(new Request('http://localhost:3217/api/auth/update-password', { method: 'POST', body: JSON.stringify(valid) }))
    expect(res.status).toBe(403)
    expect(auth.updateUser).not.toHaveBeenCalled()
  })
})

// Characterization of existing guard branches (not additional RED claims).
describe('recovery guard edge coverage', () => {
  it('verifies the exact access token with the provider before a write', async () => {
    await recover(); await update()
    expect(auth.getUser).toHaveBeenCalledWith(session.access_token)
  })
  it('rejects a provider user different from the recovery user', async () => {
    await recover(); auth.getUser.mockResolvedValue({ data: { user: { id: 'user-2' } }, error: null })
    expect((await update()).status).toBe(401)
    expect(auth.updateUser).not.toHaveBeenCalled()
  })
  it('rejects a missing session despite a signed recovery grant', async () => {
    await recover(); auth.getSession.mockResolvedValue({ data: { session: null }, error: null })
    expect((await update()).status).toBe(401)
    expect(auth.updateUser).not.toHaveBeenCalled()
  })
  it('rejects malformed JSON without a password update', async () => {
    const { POST } = await import('@/app/api/auth/update-password/route')
    const res = await POST(new Request('http://localhost:3217/api/auth/update-password', { method: 'POST', headers: { origin: 'http://localhost:3217', 'content-type': 'application/json' }, body: '{' }))
    expect(res.status).toBe(400)
    expect(auth.updateUser).not.toHaveBeenCalled()
  })
})
