import { PasswordResetForm } from '@/components/auth/password-reset-form'
import { recoveryClient } from '@/lib/password-recovery'
export const metadata = { title: 'Choose a new password | GreenChemistry.ai', robots: { index: false, follow: false }, referrer: 'no-referrer' }
export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const params = await searchParams
  const active = !params.error && !!(await recoveryClient())
  return <PasswordResetForm mode="update" active={active} />
}
