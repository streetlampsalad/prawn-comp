# Prawn Peeling Judging — Spec (v7): Click-to-Confirm Magic Link for Corporate Email
> **Withdrawn — superseded by [SPEC-v8](./SPEC-v8.md).** The click-to-confirm page could not stop Safe Links, because Supabase uses up the token at its own verify address before `/auth/callback` is reached.

Builds on [SPEC-v6.md](./SPEC-v6.md). Terms in **bold** are defined in [GLOSSARY.md](../GLOSSARY.md). Where this spec contradicts earlier specs, this spec wins.

---

## Problem Statement

When the **Host** requests a magic sign-in link to an enterprise corporate email address (such as `@bunnings.com.au`):

1. **Enterprise Email Security Pre-Fetching:**
   Enterprise email security systems (e.g., Microsoft Defender for Office 365 "Safe Links", Proofpoint, Mimecast) automatically pre-fetch and inspect every hyperlink inside incoming emails via automated HTTP `GET` requests before releasing the email to Outlook.
2. **Premature Single-Use Code Consumption:**
   In the current implementation, `src/app/auth/callback/route.ts` runs on HTTP `GET` and immediately executes:
   ```typescript
   await supabase.auth.exchangeCodeForSession(code)
   ```
   Because Supabase PKCE authorization codes are strictly **single-use**, the automated Microsoft Safe Links crawler consumes the code on its background inspection request (~40 seconds after being sent, as recorded in `auth.users`).
3. **Invalid Link Error for the Host:**
   When the human **Host** opens the email in Outlook and clicks the link, their browser makes a second `GET` request with the already-used `code`. Supabase rejects the duplicate exchange, and the user is redirected to `/login?error=invalid_link`:
   > *"That magic link is invalid or has expired. Please request a new one."*
4. **Free Tier Constraint:**
   Editing the Supabase email template (to display a numeric PIN or alter the link target) is locked behind Supabase Pro or custom SMTP setup. The Host does not want to pay for Supabase Pro or configure third-party SMTP servers. The solution must work using Supabase Free tier's default built-in mailer and default email template (`{{ .ConfirmationURL }}`).

---

## Solution

Convert the authentication callback route from an automated `GET` handler into an **interactive "Click-to-Confirm" landing page**:

1. **Crawler Immunity (GET):**
   When Microsoft Safe Links (or any corporate email scanner) follows the magic link from the email, it makes an HTTP `GET` request to `/auth/callback?code=...`.
   - The page returns a clean, fast HTML confirmation view.
   - **No code exchange or token verification is executed during the `GET` request.**
   - The scanner checks the HTML, confirms it is benign, and exits without clicking the button.
   - The single-use authorization code remains completely **untouched and valid**.
2. **Human Confirmation (POST):**
   When the human **Host** clicks the link in their Outlook inbox:
   - The landing page opens in their browser displaying:
     > **🦐 Host Sign In**  
     > *Tap the button below to complete sign-in and open the Host dashboard.*  
     > `[ Enter Host Dashboard → ]`
   - Clicking the button submits a form via HTTP `POST` (Server Action).
   - The server action exchanges the PKCE code (`exchangeCodeForSession`), verifies `isHostEmail()`, sets the Supabase session cookies in the Host's browser, and redirects to `/host`.
3. **Zero Configuration in Supabase:**
   - Works 100% out-of-the-box on the Supabase Free tier default mailer.
   - No custom SMTP provider required.
   - No email template modifications required.
   - Works identically for corporate inboxes (`@bunnings.com.au`) and personal inboxes (`@gmail.com`).

---

## User Stories

### Link Delivery & Inspection

1. As a **Host**, I want to enter my registered Host email address on `/login` and receive a standard Supabase magic link in my inbox, without requiring custom SMTP or a paid Supabase plan.
2. As a **Host** using an enterprise corporate email with automated security scanning (e.g. Bunnings Microsoft Defender Safe Links), I want automated scanner `GET` requests to receive the confirmation page without consuming my single-use sign-in code, so that my link remains valid when I open it.

### Host Confirmation & Access

3. As a **Host**, when I tap the link in my email, I want to see a clear, branded confirmation page with a single **"Enter Host Dashboard →"** button.
4. As a **Host**, I want tapping the button to submit the code, establish my authenticated session cookie, and redirect me immediately to the `/host` dashboard.
5. As a **Host**, I want the button to display a clear pending state (e.g. *"Entering dashboard…"*) while the session is established, so that I know the sign-in is processing.
6. As a **Host**, if I tap an already-used or truly expired link, I want to be redirected to `/login` with the clear message *"That magic link is invalid or has expired. Please request a new one."*
7. As an unauthorized user who somehow triggers or intercepts a link, I want access denied and to be redirected to `/login?error=unauthorized` if my email is not in the Host allowlist.

---

## Technical Architecture

### 1. Replacement of `/auth/callback/route.ts` with `/auth/callback/page.tsx`

Next.js App Router route handlers (`route.ts`) execute backend logic on `GET`. By replacing `src/app/auth/callback/route.ts` with a React Server Component page (`src/app/auth/callback/page.tsx`), we can decouple page rendering (`GET`) from session exchange (`POST`).

#### Page Component (`src/app/auth/callback/page.tsx`)
- Reads search parameters: `code`, `token_hash`, `type`, `next`.
- If neither `code` nor `token_hash` is present:
  - Redirects immediately to `/login?error=invalid_link`.
- If valid parameters are present:
  - Renders a lightweight confirmation card with:
    - Prawn icon 🦐 and title: *"Host Sign In"*.
    - Prompt: *"Click below to confirm your sign-in and open your Host dashboard."*
    - A form pointing to the `completeHostAuthAction` server action.
    - Hidden inputs for `code`, `token_hash`, `type`, and `next`.
    - A `<PendingButton>` labeled **"Enter Host Dashboard →"** (pending: *"Opening dashboard…"*) styled with the primary amber theme.

### 2. Server Action (`src/app/auth/callback/actions.ts`)

A dedicated server action to perform the exchange on human form submission:
```typescript
'use server'

import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { isHostEmail } from '@/lib/auth/host'
import { type EmailOtpType } from '@supabase/supabase-js'

export async function completeHostAuthAction(formData: FormData): Promise<void> {
  const code = formData.get('code') as string | null
  const token_hash = formData.get('token_hash') as string | null
  const type = formData.get('type') as EmailOtpType | null
  const nextRaw = formData.get('next') as string | null
  const next = nextRaw && nextRaw.startsWith('/') ? nextRaw : '/host'

  const supabase = await createClient()
  let authError: Error | null = null

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code)
    authError = error
  } else if (token_hash && type) {
    const { error } = await supabase.auth.verifyOtp({ token_hash, type })
    authError = error
  } else {
    redirect('/login?error=invalid_link')
  }

  if (authError) {
    redirect('/login?error=invalid_link')
  }

  const { data: { user } } = await supabase.auth.getUser()
  if (!user || !isHostEmail(user.email)) {
    await supabase.auth.signOut()
    redirect('/login?error=unauthorized')
  }

  redirect(next)
}
```

### 3. Proxy & Middleware Consistency

`src/proxy.ts` matcher already excludes `/auth/callback` from redirection checks, allowing unauthenticated requests carrying `?code=...` to reach the callback page without interception.

---

## Out of Scope

- Upgrading to Supabase Pro or paying monthly fees.
- Setting up custom SMTP relays (Resend, SendGrid, Postmark, AWS SES).
- Modifying email templates in the Supabase Dashboard.
- Judge authentication (Judges continue to use secret invite URLs).

---

## Verification Plan

1. **Unit Tests:**
   - Test `completeHostAuthAction` with mock Supabase client:
     - Successfully exchanges code and redirects to `/host`.
     - Rejects missing code/token with `/login?error=invalid_link`.
     - Rejects unauthorized user email with `/login?error=unauthorized`.
2. **Build & Type Checking:**
   - Run `npm test` to verify all test suites pass.
   - Run `npm run build` to verify zero Turbopack/TypeScript errors.
3. **End-to-End Test with Bunnings Corporate Email:**
   - Request magic link for `jack.bares@bunnings.com.au` at `/login`.
   - Allow corporate Microsoft Defender Safe Links to inspect incoming email.
   - Open link in Outlook → Observe confirmation landing page with button.
   - Click **"Enter Host Dashboard →"** → Verify successful login and redirect to `/host`.
