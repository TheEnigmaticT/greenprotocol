import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { assertRecoveryConfigured, sameOrigin, siteOrigin } from '@/lib/password-recovery'

const message = 'If an account exists for that email, we will send a password reset link. Check your inbox and spam folder.'
export async function POST(request: Request) {
  try { assertRecoveryConfigured() } catch { return NextResponse.json({ error: 'Password reset is temporarily unavailable. Please try again later.' }, { status: 503 }) }
  if (!sameOrigin(request)) return NextResponse.json({ error: 'Request not allowed.' }, { status: 403 })
  const body = await request.json().catch(() => null)
  const email = typeof body?.email === 'string' ? body.email.trim() : ''
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: 'Enter a valid email address.' }, { status: 400 })
  }
  try {
    const client = await createClient()
    await client.auth.resetPasswordForEmail(email, { redirectTo: `${siteOrigin()}/auth/recovery` })
  } catch { /* No provider/account details may be returned to anonymous callers. */ }
  return NextResponse.json({ message }, { headers: { 'Cache-Control': 'no-store' } })
}
