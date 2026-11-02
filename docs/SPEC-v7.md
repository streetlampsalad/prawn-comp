# Prawn Peeling Judging — Spec (v7): 6-Digit PIN Host Login

Builds on [SPEC-v6.md](./SPEC-v6.md). Terms in **bold** are defined in [GLOSSARY.md](../GLOSSARY.md). Where this spec contradicts earlier specs, this spec wins.

---

## Problem Statement

When the **Host** uses an enterprise corporate email address (such as `@bunnings.com.au`) to sign in:

1. **Enterprise Email Security Scanners:** Corporate email infrastructure (e.g. Microsoft Defender for Office 365 "Safe Links", Proofpoint, Mimecast) automatically pre-fetches and crawls all hyperlinks inside incoming emails before delivering the email to the recipient's inbox.
2. **Token Exhaustion:** Supabase magic links use single-use authentication tokens. When the corporate security bot issues an automated HTTP `GET` request to the magic link URL, Supabase validates and consumes the one-time token immediately.
3. **Premature Expiration Error:** When the human **Host** clicks the link in their inbox (even seconds after delivery), Supabase rejects the request because the token has already been consumed by the scanner, displaying:
   > *"That magic link is invalid or has expired. Please request a new one."*
4. **Time Limits Ineffective:** Increasing the Supabase OTP expiration duration (default 3,600 s / 1 hour) does not solve the issue, as the token is not failing due to elapsed time, but because it was already redeemed by the automated scanner.

---

## Solution

Implement **6-digit numeric PIN / OTP sign-in** directly on the Host login page (`/login`):

1. **Dual Verification Flow on `/login`:**
   - **Step 1 (Request):** The Host enters their email address and clicks **"Send Sign-In Code"**.
   - **Step 2 (Enter Code or Tap Link):** The UI transitions to a code entry state displaying the target email. The Host can either:
     - Type/paste the **6-digit PIN** sent in their email and click **"Verify & Sign In"** (immune to link-crawling bots, enabling seamless corporate login).
     - Or tap the magic link in the email if using a standard personal email provider (e.g., Gmail) without link crawlers.
2. **Server-Side OTP Verification:**
   - A dedicated server action (`verifyHostOtp`) validates that the email matches an allowed Host (`isHostEmail`), calls Supabase `auth.verifyOtp({ email, token, type: 'email' })`, establishes the session cookie, and redirects to `/host`.
3. **Resend & Edit Options:**
   - From the code entry state, the Host can click **"Send a new code"** if needed or **"Use a different email"** to return to Step 1.
4. **Supabase Email Template Configuration:**
   - Document the required update to the Supabase **Magic Link** email template so the 6-digit code (`{{ .Token }}`) is displayed prominently in the email body and subject.

---

## User Stories

### Requesting the Login PIN

1. As a **Host**, I want to enter my registered Host email address on `/login` and submit, so that a 6-digit login PIN and magic link are sent to my inbox.
2. As a **Host**, I want the email input to reject non-Host email addresses immediately with an unauthorized message, so that unauthorized users cannot trigger login emails.
3. As a **Host**, I want clear feedback once the email is sent, explaining that a 6-digit code has been delivered.

### Entering the 6-Digit PIN

4. As a **Host** using a corporate email with automated link scanning (e.g., Bunnings), I want to enter the 6-digit PIN from my email into the login form, so that I can sign in even if corporate security scanners clicked the magic link.
5. As a **Host**, I want the 6-digit PIN input to support numeric keyboard mode (`inputMode="numeric"`), auto-complete (`autoComplete="one-time-code"`), and pasting full 6-digit codes cleanly.
6. As a **Host**, I want submitting a valid 6-digit PIN to establish my authenticated session and redirect me immediately to the `/host` dashboard.
7. As a **Host**, I want an invalid or expired PIN to show an explicit inline error message without losing the entered email address, so that I can easily retry or request a new code.

### Flexibility & Resend

8. As a **Host**, I want to still be able to click the magic link from personal accounts (e.g., Gmail), so that both authentication methods work side-by-side.
9. As a **Host**, I want a **"Resend code"** button on the code entry screen, so that I can request a fresh code if the previous one expired or was delayed.
10. As a **Host**, I want a **"Use a different email"** button, so that I can correct typos without refreshing the page.

---

## Technical Architecture & Implementation

### 1. Supabase Auth Integration

Supabase's `auth.signInWithOtp({ email })` method automatically generates a 6-digit numeric token (`Token`) alongside the token hash and confirmation URL.

Verification is performed server-side via Supabase's `verifyOtp`:
```typescript
const { data, error } = await supabase.auth.verifyOtp({
  email,
  token,
  type: 'email',
})
```

### 2. Server Actions (`src/app/login/actions.ts`)

- `requestMagicLink(prevState, formData)`:
  - Validates `email`.
  - Verifies `isHostEmail(email)`.
  - Calls `supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: `${origin}/auth/callback` } })`.
  - Returns state `{ status: 'sent', submittedEmail: email, message: '...' }`.
- `verifyHostOtp(prevState, formData)`:
  - Extracts `email` and `token` (6-digit numeric PIN).
  - Trims and normalizes input.
  - Verifies `isHostEmail(email)`.
  - Calls `supabase.auth.verifyOtp({ email, token, type: 'email' })`.
  - If error, returns `{ status: 'error', message: error.message, submittedEmail: email }`.
  - On success, redirects to `/host`.

### 3. UI Flow (`src/app/login/login-form.tsx`)

The login form component manages two views:

- **State 1: Email Input**
  - Host email text field (`name="email"`).
  - Submit button: *"Send Sign-In Code"*.
- **State 2: PIN Verification**
  - Displays: *"Code sent to [email]"*.
  - Hidden input holding `email`.
  - 6-digit input field:
    ```tsx
    <input
      id="token"
      name="token"
      type="text"
      inputMode="numeric"
      pattern="[0-9]{6}"
      maxLength={6}
      autoComplete="one-time-code"
      placeholder="123456"
      required
      autoFocus
    />
    ```
  - Submit button: *"Verify & Sign In"*.
  - Action links:
    - *"Resend code"* (re-triggers `requestMagicLink`).
    - *"Use a different email"* (resets back to State 1).

### 4. Supabase Email Template Setup (Host Action Required)

In the **Supabase Dashboard** under **Authentication → Email Templates → Magic Link**:

- **Subject:** `Your Prawn Peeling Host sign-in code is {{ .Token }}`
- **Body:**
  ```html
  <h2>Prawn Peeling Competition — Host Sign In</h2>
  <p>Your 6-digit sign-in code is:</p>
  <h1 style="font-size: 36px; letter-spacing: 6px; font-family: monospace; color: #d97706;">
    {{ .Token }}
  </h1>
  <p>Enter this code on the Host sign-in page to access the dashboard.</p>
  <p style="color: #64748b; font-size: 13px;">
    Alternatively, if your email client does not pre-click links, you can 
    <a href="{{ .ConfirmationURL }}">sign in directly with this magic link</a>.
  </p>
  ```

---

## Out of Scope

- SMS / phone number OTP (Host uses email-delivered OTP).
- Authenticator app (TOTP) setup (overkill for family competition host authentication).
- Changing Judge authentication (Judges continue to use secret invite tokens, requiring no email sign-in).

---

## Verification Plan

1. **Unit Tests:**
   - Verify server actions in `actions.ts` handle missing tokens, malformed tokens, and unauthorized emails gracefully.
   - Verify `verifyOtp` error responses return user-friendly messages.
2. **Build & Type Check:**
   - Run `npm test` to verify all Vitest tests pass.
   - Run `npm run build` to verify Next.js TypeScript and Turbopack compilation.
3. **End-to-End Flow:**
   - Request sign-in code for `jack.bares@bunnings.com.au`.
   - Copy 6-digit PIN from email into login form.
   - Submit and verify successful redirect to `/host`.
   - Verify personal email (e.g. `jackbares@gmail.com`) can still use either the PIN or the direct magic link.
