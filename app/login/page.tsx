'use client'

import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { Suspense, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { NEW_ANALYSIS_HREF } from '@/lib/analysis-session'
import { safeReturnTo } from '@/lib/auth-return'

function LoginForm() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [isSignUp, setIsSignUp] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [invalidCredentials, setInvalidCredentials] = useState(false)
  const [loading, setLoading] = useState(false)
  const searchParams = useSearchParams()
  const returnTo = safeReturnTo(searchParams.get('next'), NEW_ANALYSIS_HREF)
  const supabase = createClient()

  const message = (() => {
    const msg = searchParams.get('message')
    if (msg === 'confirmed') return 'Email confirmed! You can now sign in.'
    return null
  })()

  const searchError = (() => {
    const err = searchParams.get('error')
    if (err === 'verification') return 'Verification link expired or invalid. Please try signing up again.'
    if (err === 'auth') return 'Authentication failed. Please try again.'
    return null
  })()

  async function handleEmailAuth(e: React.FormEvent) {
    e.preventDefault()
    setLoading(true)
    setError(null)
    setInvalidCredentials(false)

    try {
      if (isSignUp) {
        const response = await fetch('/api/auth/signup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password, name }),
        })
        const payload = await response.json() as { error?: string }
        if (!response.ok) {
          setError(payload.error || 'Unable to create your account.')
          return
        }
        setError('Check your email for a confirmation link.')
        return
      }

      const { error } = await supabase.auth.signInWithPassword({ email, password })
      if (error) {
        setInvalidCredentials(error.code === 'invalid_credentials')
        setError(error.message)
        return
      }

      // Hard navigation (not router.push) so the server re-reads the freshly
      // set session cookie and we bypass the stale, pre-auth prefetch of
      // /analyze that the client router cached on page load.
      window.location.assign(returnTo)
    } catch {
      setError('Something went wrong. Check your connection and try again.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center px-4" style={{ background: '#FAF8F3' }}>
      <div className="w-full max-w-md space-y-8">
        <div className="text-center">
          <h1 className="text-3xl font-bold font-[family-name:var(--font-serif)]" style={{ color: '#1C3822' }}>
            GreenChemistry.ai
          </h1>
          <p className="mt-2 text-sm" style={{ color: '#78716C' }}>
            Sign in to analyze your protocols
          </p>
        </div>

        <form onSubmit={handleEmailAuth} className="space-y-4">
          {isSignUp && (
            <input
              type="text"
              placeholder="Name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-4 py-3 rounded-lg border focus:outline-none transition-colors"
              style={{ background: '#F5F0E8', color: '#1C1917', borderColor: '#D6D0C4' }}
              onFocus={(e) => (e.currentTarget.style.borderColor = '#1C3822')}
              onBlur={(e) => (e.currentTarget.style.borderColor = '#D6D0C4')}
            />
          )}
          <input
            type="email"
            placeholder="Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            className="w-full px-4 py-3 rounded-lg border focus:outline-none transition-colors"
            style={{ background: '#F5F0E8', color: '#1C1917', borderColor: '#D6D0C4' }}
            onFocus={(e) => (e.currentTarget.style.borderColor = '#1C3822')}
            onBlur={(e) => (e.currentTarget.style.borderColor = '#D6D0C4')}
          />
          <input
            type="password"
            placeholder="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={6}
            className="w-full px-4 py-3 rounded-lg border focus:outline-none transition-colors"
            style={{ background: '#F5F0E8', color: '#1C1917', borderColor: '#D6D0C4' }}
            onFocus={(e) => (e.currentTarget.style.borderColor = '#1C3822')}
            onBlur={(e) => (e.currentTarget.style.borderColor = '#D6D0C4')}
          />

          {message && (
            <div className="p-3 rounded-lg text-sm" style={{ background: '#DCFCE7', color: '#166534' }}>
              ✓ {message}
            </div>
          )}

          {(error || searchError) && (
            <div
              role="alert"
              className="p-3 rounded-lg text-sm"
              style={{
                background: (error || searchError || '').includes('Check your email') ? '#F0FDF4' : '#FEF2F2',
                color: (error || searchError || '').includes('Check your email') ? '#16a34a' : '#DC2626',
                border: `1px solid ${(error || searchError || '').includes('Check your email') ? '#BBF7D0' : '#FECACA'}`,
              }}
            >
              {invalidCredentials && !isSignUp ? (
                <>Invalid credentials. Retry or <Link href="/forgot-password" className="underline font-semibold">reset your password</Link>.</>
              ) : (error || searchError)}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full px-4 py-3 rounded-lg font-semibold transition-colors disabled:opacity-50 cursor-pointer"
            style={{ background: '#1C3822', color: '#F6F3EB', border: '1px solid #ECB815' }}
          >
            {loading ? 'Loading...' : isSignUp ? 'Sign Up' : 'Sign In'}
          </button>
        </form>

        {!isSignUp && <p className="text-center text-sm"><Link href="/forgot-password" className="underline" style={{ color: '#1C3822' }}>Forgot password?</Link></p>}

        <p className="text-center text-sm" style={{ color: '#78716C' }}>
          {isSignUp ? 'Already have an account?' : "Don't have an account?"}{' '}
          <button
            onClick={() => { setIsSignUp(!isSignUp); setError(null); setInvalidCredentials(false) }}
            className="underline cursor-pointer font-semibold"
            style={{ color: '#1C3822', textDecorationColor: '#ECB815' }}
          >
            {isSignUp ? 'Sign In' : 'Sign Up'}
          </button>
        </p>
      </div>
    </div>
  )
}

export default function LoginPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen flex items-center justify-center" style={{ background: '#FAF8F3' }}>
        <div className="animate-spin h-8 w-8 border-2 border-t-transparent rounded-full" style={{ borderColor: '#1C3822', borderTopColor: 'transparent' }} />
      </div>
    }>
      <LoginForm />
    </Suspense>
  )
}
