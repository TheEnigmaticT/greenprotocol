import { PasswordResetForm } from '@/components/auth/password-reset-form'
export const metadata = { title: 'Reset your password | GreenChemistry.ai', robots: { index: false, follow: false } }
export default function ForgotPasswordPage() { return <PasswordResetForm mode="request" /> }
