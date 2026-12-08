import { createClient } from '@/lib/supabase/server'
import { clearRecovery, grantRecovery, siteOrigin } from '@/lib/password-recovery'
import { NextResponse } from 'next/server'

export async function GET(request: Request) {
  const origin = siteOrigin()
  const params = new URL(request.url).searchParams
  await clearRecovery()
  try {
    const client = await createClient()
    const token = params.get('token_hash')
    const code = params.get('code')
    const isRecoveryToken = !!token && params.get('type') === 'recovery'
    const result = isRecoveryToken
      ? await client.auth.verifyOtp({ token_hash: token, type: 'recovery' })
      : code ? await client.auth.exchangeCodeForSession(code) : null
    if (result && !result.error && result.data.session &&
        (isRecoveryToken || ('redirectType' in result.data && result.data.redirectType === 'PASSWORD_RECOVERY'))) {
      await grantRecovery(result.data.session)
      return redirect(`${origin}/reset-password`)
    }
  } catch { /* Invalid, used, expired links and provider failures share one safe state. */ }
  return redirect(`${origin}/reset-password?error=link`)
}
function redirect(url: string) {
  const response = NextResponse.redirect(url)
  response.headers.set('Cache-Control', 'no-store')
  response.headers.set('Referrer-Policy', 'no-referrer')
  return response
}
