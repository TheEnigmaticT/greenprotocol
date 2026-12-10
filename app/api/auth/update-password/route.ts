import { NextResponse } from 'next/server'
import { clearRecovery, recoveryClient, sameOrigin } from '@/lib/password-recovery'

const json = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
export async function POST(request: Request) {
  if (!sameOrigin(request)) return json({ error: 'Request not allowed.' }, 403)
  const body = await request.json().catch(() => null)
  const password = body?.password
  if (typeof password !== 'string' || password.length < 12 || password.length > 128 || password !== body?.confirmPassword) {
    return json({ error: 'Use 12–128 characters and make sure both passwords match.' }, 400)
  }
  const client = await recoveryClient()
  if (!client) return json({ error: 'This reset link is missing, expired, or already used. Request a new link.' }, 401)
  try {
    const { error } = await client.auth.updateUser({ password })
    if (error) return json({ error: 'Unable to save this password. Try a different password that meets your account requirements, or request a new reset link.' }, 400)
  } catch { return json({ error: 'Unable to save your password right now. Check your connection and try again.' }, 503) }
  await clearRecovery()
  // Password save and sign-out are distinct outcomes: never report a failed save
  // when only cleanup failed. A local signout does not end other device sessions.
  let signedOut = false
  try { signedOut = !(await client.auth.signOut({ scope: 'local' })).error } catch { /* tell the user below */ }
  return json({ ok: true, signedOut })
}
