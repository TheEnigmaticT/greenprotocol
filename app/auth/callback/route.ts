import { createClient } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'
import { safeReturnTo } from '@/lib/auth-return'
import { grantRecovery, clearRecovery, siteOrigin } from '@/lib/password-recovery'
import { GET as recovery } from '@/app/auth/recovery/route'

function redirect(url: string) {
  const response = NextResponse.redirect(url)
  response.headers.set('Cache-Control', 'no-store')
  response.headers.set('Referrer-Policy', 'no-referrer')
  return response
}

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url)
  if (searchParams.get('type') === 'recovery') return recovery(request)
  const code = searchParams.get('code')
  const next = safeReturnTo(searchParams.get('next'), '/dashboard')
  const tokenHash = searchParams.get('token_hash')
  const type = searchParams.get('type')
  await clearRecovery()
  const supabase = await createClient()
  if (tokenHash && type) {
    if (type !== 'signup' && type !== 'email') return redirect(`${origin}/login?error=verification`)
    const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type })
    return redirect(`${origin}/login?${error ? 'error=verification' : 'message=confirmed'}`)
  }
  if (code) {
    const { data, error } = await supabase.auth.exchangeCodeForSession(code)
    if (!error) {
      if ('redirectType' in data && data.redirectType === 'PASSWORD_RECOVERY' && data.session) {
        const recoveryOrigin = siteOrigin()
        try { await grantRecovery(data.session) } catch { return redirect(`${recoveryOrigin}/reset-password?error=link`) }
        return redirect(`${recoveryOrigin}/reset-password`)
      }
      return redirect(`${origin}${next}`)
    }
  }
  return redirect(`${origin}/login?error=auth`)
}
