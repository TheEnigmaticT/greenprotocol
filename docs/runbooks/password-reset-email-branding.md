# Password-reset email branding — staging only

## Applied configuration

- Authorized target: Supabase staging `qqyzyezwlzvckjtggoes` only.
- Subject (`mailer_subjects_recovery`): `Reset your GreenChemistry.ai password`.
- Content (`mailer_templates_recovery_content`): exact bytes of `supabase/templates/recovery.html`.
- SHA-256: `dd38692a630bf49f992594d25426e8085a5a76d44c9912ce7c91b61007e63859`.
- Preserve this link expression exactly in both button and fallback:
  `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&amp;type=recovery`.
- Existing OTP expiry is 3600 seconds. Recheck before reusing the one-hour copy elsewhere.

Only the recovery subject and content were PATCHed. A subsequent GET confirmed both exactly; comparison across every returned auth configuration field found no unrelated changes in this pass. The initial immediate GET returned stale configuration; a later GET confirmed persistence without another write. The earlier activation's OAuth normalization to 32767 remains unchanged, not repaired here.

Private full before/after snapshots are mode 0600 outside Git at `/Users/ct-mac-mini/.hermes/cache/scratch/password-reset-branding/`. They may contain sensitive provider configuration; do not publish them. Rollback, if authorized, must PATCH only these same two fields from the private before snapshot, then read back and compare all fields. Never replay a full configuration snapshot.

## Review artifacts

`/Users/ct-mac-mini/.hermes/cache/scratch/password-reset-branding/` contains:

- `verification.json`: non-secret configuration readback receipt.
- `mock-preview.html`: visibly labeled, synthetic local preview; no real recovery token.
- `recovery-desktop.png` and `recovery-mobile.png`: Chromium renders, visually inspected. Both have no horizontal overflow; heading, CTA, expiration and ignore note are readable.

This is browser rendering, not native Gmail/Outlook inbox testing. Table layout and inline styles keep essential content independent of images, webfonts and scripts. No email was sent and no recovery link was consumed. No app deployment, Git push/merge, production mutation, provider-account mutation or DNS change was made.

## Branded sender: not configured

Staging Supabase still returns null `smtp_host`, `smtp_admin_email` and `smtp_sender_name`; the default Supabase sender remains in use and the default 2 emails/hour limit remains unchanged. A branded subject/body does **not** change the From address.

Existing repository capability: `lib/integrations/scisure/mail.ts` supports Private Email SMTP at `mail.privateemail.com`, using only the existing `trevor@greenchemistry.ai` identity and `GCAI_PARTNER_MAIL_*` configuration. It is separate from Supabase Auth. Current Vercel project environment metadata has no MAIL/SMTP/Resend/Postmark/SendGrid key names in any scope. Repo runbooks expressly defer SMTP delivery; source support is not operational proof.

Read-only public DNS discovery: MX is `smtp.google.com`; SPF includes `_spf.google.com`; no TXT answer was returned for `_dmarc.greenchemistry.ai`. This proves neither Private Email authorization nor provider-side domain/DKIM verification. No authenticated transactional-provider verification status was available through the discovered configuration.

Recommended next path: have the owner identify the existing authorized outbound service/mailbox (Google Workspace according to current MX/SPF, or confirm the legacy Private Email configuration is still valid), its SMTP/relay availability and allowed sender identity. Confirm provider-side domain/DKIM status and sending limits without exposing credentials. Obtain explicit approval to connect that existing service to staging Supabase custom SMTP using an approved existing From address and GreenChemistry.ai display name; read back only scoped fields before any separately approved single-email acceptance test. Do not invent a noreply/support address or add DNS/provider resources on speculation. Google MX alone does not establish SMTP relay authorization or suitability for automated Auth mail.
