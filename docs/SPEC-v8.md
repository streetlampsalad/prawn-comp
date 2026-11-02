# Prawn Peeling Judging — Spec (v8): Host Password Sign-In alongside the Magic Link

Builds on [SPEC-v6.md](./SPEC-v6.md). Terms in **bold** are defined in [GLOSSARY.md](../GLOSSARY.md). This spec **withdraws [SPEC-v7.md](./SPEC-v7.md)** (Click-to-Confirm Magic Link). Its implementation (#76, #77, #78, #79) is reverted. Where this spec contradicts earlier specs, this spec wins.

## Problem Statement

The **Host** can't sign in from their work laptop (a Mac using Outlook, with the work address `@bunnings.com.au`). Every magic link fails with *"That magic link is invalid or has expired."*

1. **The link is used up before the Host clicks it.** Microsoft Defender for Office 365 "Safe Links" opens every link in an incoming email to scan it. The default Supabase email links to Supabase's own verify address (`https://<project>.supabase.co/auth/v1/verify?token=…`, the template's `{{ .ConfirmationURL }}`). Supabase uses up the single-use token on that first `GET`, then redirects to `/auth/callback`. The scanner gets there first: `auth.users` showed the user confirmed about 40 s after the email was sent, before the Host opened it.
2. **SPEC-v7 fixed the wrong hop.** v7 replaced the `/auth/callback` route with a click-to-confirm page so a scanner's `GET` wouldn't exchange the code. But by the time anything reaches `/auth/callback`, Supabase has already used up the token at its verify address. No change inside the app can protect a link that points at Supabase.
3. **Email-based fixes aren't dependable here.** Supabase's documented fix for scanners is editing the email template, either to send a 6-digit code or to link to the app's own domain. On the free tier with the built-in mailer, templates can't be edited unless a custom SMTP sender is set up. Corporate email protection may also delay, rewrite or block any sign-in email, code or link. The Host doesn't want to upgrade Supabase and doesn't want to rely on email reaching the work inbox.

## Solution

- **Revert SPEC-v7.** Remove the click-to-confirm page and server action, and restore the original, simple `/auth/callback` route handler. Keep one hardening fix: `next` must be a same-site path.
- **Two ways to sign in, one account.** `/login` offers **Email link** (the original magic link, unchanged) and **Password** (email + password via Supabase `signInWithPassword`). Both sign in to the same Supabase `auth.users` record for that email, so it's the same session, the same host checks and the same shared dashboard.
- **Password sign-in never uses email.** Nothing is sent and nothing can be pre-opened by a scanner. It works on the Supabase free tier with no SMTP and no template changes.
- **Host sets their own password.** While signed in (by magic link on a personal device), the Host opens **Account** in the host header and sets or changes a password. On the work laptop they then sign in with email + password.
- **Multi-host-email support stays.** `HOST_EMAILS` / `HOST_EMAIL`, `isHostEmail()` and `public.host_allowlist` are unchanged. All host emails share one dashboard, so a password set on `jackbares@gmail.com` reaches the same competitions from the work laptop.

## User Stories

### Sign-in options

1. As a **Host**, I want `/login` to offer **Email link** and **Password**, so I can choose whichever works on the device I'm using.
2. As a **Host**, I want the Email link option to behave exactly as it did before SPEC-v7: enter my email, get a link, tap it, land on `/host`.
3. As a **Host** on a work laptop with email link scanning, I want to sign in with my email and password without any email being sent.
4. As a **Host**, I want both options to sign me in to the same account, so I see the same competitions whichever one I use.

### Password management

5. As a signed-in **Host**, I want an **Account** page where I can set a password the first time and change it later.
6. As a **Host**, I want to type the new password twice and be told if they don't match or it's shorter than 8 characters.
7. As a **Host**, I want a clear success message telling me to use this password on `/login` → Password.

### Errors and safety

8. As a **Host**, I want a wrong password to show one generic message ("Incorrect email or password.") that doesn't reveal whether an account exists.
9. As someone who isn't a host, I want password sign-in to give the same "Access denied" message the magic link gives, without contacting Supabase.
10. As a **Host** whose magic link has expired, I want the error to suggest password sign-in as an alternative.

## Implementation Decisions

### Revert of SPEC-v7

- Revert commits `700d9c0`, `8594b31` and `b6829b1` (newest first). This restores `src/app/auth/callback/route.ts`, the `GET` handler that calls `exchangeCodeForSession(code)` or `verifyOtp({ token_hash, type })`, checks `isHostEmail`, and redirects. It removes `src/app/auth/callback/page.tsx`, `actions.ts`, `actions.test.ts` and `callback.test.ts`.
- Keep `docs/SPEC-v7.md` in the repo for history, with a banner at the top: *"Withdrawn — superseded by SPEC-v8."* (Resolve the revert of `b6829b1` so it keeps the file.)
- **Hardening carried forward from #79:** in the restored `route.ts`, accept `next` only if it starts with `/` and not `//`. Otherwise fall back to `/host`, so a crafted link can't redirect to another site.
- Multi-host-email support (`55e88b5`) is unaffected.

### Password sign-in (`src/app/login/actions.ts`)

- New server action `signInWithPassword(prevState: LoginActionState, formData: FormData): Promise<LoginActionState>`, alongside `requestMagicLink` and reusing its `LoginActionState` type and `normalizeEmail` / `isHostEmail` helpers.
- Order: normalize email → empty email error → `isHostEmail` check (same "Access denied" message; no Supabase call) → empty password error → `supabase.auth.signInWithPassword({ email, password })`.
- Any Supabase error (wrong password, no password set yet, unknown user) → `{ status: 'error', message: 'Incorrect email or password.', submittedEmail }`.
- On success: `getUser()`; if the user is missing or fails `isHostEmail`, `signOut()` and return the access-denied error. Otherwise `redirect('/host')`.

### Login form (`src/app/login/login-form.tsx`)

- A two-option switch at the top of the card, **Email link | Password**, held in `useState`, default **Email link**.
- Email link mode: the current form and its "Check your email" confirmation, unchanged.
- Password mode: email input (`type="email"`, `autoComplete="username"`), password input (`type="password"`, `autoComplete="current-password"`), and an amber `PendingButton` labelled **Sign in** (pending: *"Signing in…"*). It's wired to a second `useActionState(signInWithPassword, initialState)`.
- If the Host has already typed an email, it carries over when they switch modes.
- `invalid_link` banner copy becomes: *"That link has expired. Request a new one, or sign in with your password."*
- Error banners use the existing rose styling. The Judge note at the bottom of the card is unchanged.

### Account page (`src/app/host/account/`)

- `page.tsx`: a server component inside the existing host layout, which already redirects anyone who isn't a host. It shows the signed-in email and a "Set password" form.
- `actions.ts`: server action `setHostPassword(prevState, formData)` returning `{ status: 'idle' | 'saved' | 'error', message? }`.
  - `getUser()`: if there's no user or they fail `isHostEmail`, return an error.
  - Check `password` is at least 8 characters and `confirmPassword === password`.
  - `supabase.auth.updateUser({ password })`. Pass any Supabase error message through, for example a weak-password policy or a reauthentication requirement.
  - On success: *"Password saved. Use it with your email on /login → Password."*
- Form inputs use `autoComplete="new-password"`. The form shows the emerald success banner and rose error banner styling used on `/login`.
- `src/app/host/layout.tsx`: add an **Account** link (`/host/account`) next to **Sign out** in the header, styled the same way.

### Supabase configuration (manual, free tier)

- Authentication → Sign In / Providers → **Email** enabled. This one provider covers both magic link and password.
- Recommended: minimum password length 8, to match the form.
- If **Secure password change** is enabled, `updateUser` requires a recent sign-in. Setting the password right after a magic link sign-in satisfies this.
- No custom SMTP, no email template changes and no plan upgrade.

### Proxy

- No changes to `src/proxy.ts`. `/login` stays public and `/host/account` is covered by the existing `/host` rules.

## Testing Decisions

- Vitest, with `@/lib/supabase/server` and `next/navigation` mocked as in the reverted callback tests (the mock setup in `git show 700d9c0:src/app/auth/callback/actions.test.ts`). `redirect` is mocked to throw so tests can check where it goes.
- `src/app/login/actions.test.ts` covers `signInWithPassword`:
  - success calls `signInWithPassword` with the normalized email and redirects to `/host`
  - a non-host email returns access denied and never calls Supabase
  - an empty password returns an error and never calls Supabase
  - a Supabase error returns the generic "Incorrect email or password."
  - a user who fails the host check after sign-in is signed out and shown access denied
- `src/app/host/account/actions.test.ts` covers `setHostPassword`: not signed in, not a host, too short, mismatch, Supabase error passed through, and success calling `updateUser({ password })`.
- Existing suites (`host.test.ts`, `site-url.test.ts`, etc.) keep passing. `npm run build` succeeds.

## Out of Scope

- Custom SMTP, editing email templates, or emailed 6-digit codes.
- Google or other OAuth providers.
- A "forgot password" email flow. A Host who forgets their password signs in by magic link on a personal device and sets a new one on **Account**.
- Self-service sign-up. Only allowlisted host emails can sign in.
- Setting a password for a host email that can't receive working magic links anywhere. Use an email that can (e.g. `jackbares@gmail.com`), since the dashboard is shared.
- Changes to Judge invite links.

## Verification Plan

1. `npm test` and `npm run build` pass.
2. Personal device: `/login` → Email link → tap the link → `/host` (unchanged behaviour).
3. On `/host`, open **Account** → set a password (check the mismatch and too-short errors) → success message → **Sign out**.
4. Work laptop: `/login` → Password → same email and password → `/host` shows the same competitions.
5. Wrong password shows "Incorrect email or password." A non-host email shows "Access denied".
6. Magic link sign-in still works on the personal device after a password is set.
7. Crafted `/auth/callback?…&next=//evil.example.com` redirects to `/host`, not off-site.
