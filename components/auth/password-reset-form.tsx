'use client'

import Link from 'next/link'
import { useState } from 'react'

const inputClass = 'mt-2 w-full px-4 py-3 rounded-lg border border-[#D6D0C4] bg-[#F5F0E8] text-[#1C1917] focus:outline-2 focus:outline-[#1C3822]'
export function PasswordResetForm({ mode, active = false }: { mode: 'request' | 'update'; active?: boolean }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [invalid, setInvalid] = useState(mode === 'update' && !active)
  const [saved, setSaved] = useState(false)
  const isRequest = mode === 'request'

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (loading) return
    setError(''); setMessage('')
    if (!isRequest && (password.length < 12 || password.length > 128 || password !== confirmPassword)) {
      setError('Use 12–128 characters and make sure both passwords match.'); return
    }
    setLoading(true)
    try {
      const response = await fetch(isRequest ? '/api/auth/password-reset' : '/api/auth/update-password', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(isRequest ? { email } : { password, confirmPassword }),
      })
      const result = await response.json()
      if (!response.ok) {
        if (response.status === 401) setInvalid(true)
        setError(result.error || 'Something went wrong. Please try again.'); return
      }
      if (isRequest) setMessage(result.message)
      else {
        setPassword(''); setConfirmPassword(''); setSaved(true)
        setMessage(result.signedOut
          ? 'Your password has been updated. Sign in with your new password.'
          : 'Your password has been updated, but we could not sign you out. Sign out of this browser before signing in again.')
      }
    } catch { setError('Unable to connect. Check your connection and try again.') }
    finally { setLoading(false) }
  }

  return (
    <main className="min-h-screen flex items-center justify-center px-4 py-12 bg-[#FAF8F3] text-[#1C3822]">
      <section className="w-full max-w-md space-y-6" aria-labelledby="reset-title">
        <div className="text-center space-y-3">
          <Link href="/" className="text-sm font-semibold tracking-wide">GreenChemistry.ai</Link>
          <h1 id="reset-title" className="text-3xl font-bold font-[family-name:var(--font-serif)]">
            {saved ? 'Password updated' : invalid ? 'Request a new reset link' : isRequest ? 'Reset your password' : 'Choose a new password'}
          </h1>
          <p className="text-sm leading-6 text-[#78716C]">
            {invalid ? 'Your reset link is missing, expired, or already used. Request a fresh link to continue.' : isRequest ? 'Enter the email address you use for GreenChemistry.ai. We’ll send you a link to choose a new password.' : !saved ? 'Choose a unique password with 12–128 characters. This reset session lasts 15 minutes.' : null}
          </p>
        </div>
        {!invalid && !saved && (
          <form onSubmit={submit} className="space-y-4" aria-busy={loading}>
            {isRequest ? (
              <label className="block text-sm font-medium">Email address
                <input type="email" autoComplete="email" required maxLength={254} value={email} onChange={e => setEmail(e.target.value)} className={inputClass} />
              </label>
            ) : (<>
              <label className="block text-sm font-medium">New password
                <input type="password" autoComplete="new-password" required minLength={12} maxLength={128} value={password} onChange={e => setPassword(e.target.value)} className={inputClass} />
              </label>
              <label className="block text-sm font-medium">Confirm new password
                <input type="password" autoComplete="new-password" required minLength={12} maxLength={128} value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} className={inputClass} />
              </label>
            </>)}
            <button disabled={loading} className="w-full px-4 py-3 rounded-lg font-semibold bg-[#1C3822] text-[#F6F3EB] border border-[#ECB815] disabled:opacity-50 cursor-pointer">
              {loading ? 'Please wait…' : isRequest ? 'Send reset link' : 'Save new password'}
            </button>
          </form>
        )}
        {message && <p role="status" className="p-4 rounded-lg bg-green-50 text-green-800 text-sm leading-6">{message}</p>}
        {error && <p role="alert" className="p-4 rounded-lg bg-red-50 text-red-700 text-sm leading-6">{error}</p>}
        <nav className="text-center text-sm space-y-3">
          {(invalid || (isRequest && message)) && <p><Link href="/forgot-password" className="underline">Request another reset link</Link></p>}
          <p><Link href="/login" className="underline decoration-[#ECB815] underline-offset-4">Back to sign in</Link></p>
        </nav>
      </section>
    </main>
  )
}
