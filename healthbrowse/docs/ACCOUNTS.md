# Accounts and email delivery

The hosted research desk redirects signed-out visitors to `/account.html`. Login requires a configured Supabase project; the hosted personal workspace uses the D1 migration described in [Workspace storage](WORKSPACE.md). The browser uses a locally bundled, pinned SDK and PKCE for Google and email links. Sessions are scoped to a tab through sessionStorage. Access tokens are sent only to same-origin account endpoints, and the server must authenticate the token before serving personal data.

## Provider configuration

1. Enable email authentication and **Confirm email** in Supabase Auth. Configure a minimum password length of 12 on the server as well as the UI; enable leaked-password protection when available. The UI accepts passphrases within the provider's 72-byte bcrypt boundary and offers a 24-character cryptographically random suggestion. Password login and passwordless email-code login are separate sign-in methods. Email confirmation or passwordless OTP alone does not enforce second-factor authentication on password logins.
2. Use a real SMTP service with a verified sender. In the **Confirm signup**, **Magic Link**, and **Reset password** templates include the numeric code variable `{{ .Token }}` and explain the purpose of that code. Keep the provider expiry, retry limit, and rate-limit settings appropriate for the team. Passwordless email-code login sets `shouldCreateUser: false`. To register, use the signup form and verify the emailed code.
3. Set the Site URL to the browser's HTTPS origin. Allow redirects to the exact production URLs `https://YOUR_HOST/account.html` and `https://YOUR_HOST/account.html?flow=recovery`. List localhost test URLs separately. Recovery codes can be typed in the originating tab; a PKCE callback link also needs that original tab's verifier.
4. In Google Cloud create a Web application OAuth client for the deployment and add the callback URL displayed by Supabase (normally `https://PROJECT.supabase.co/auth/v1/callback`). Enable Google in Supabase and enter the Google client ID and secret there. Keep the Google client secret out of frontend files, build logs, and public environment variables.
5. Set the server's Supabase URL and public anon/publishable key. `GET /api/config` returns `supabaseUrl` and `supabaseAnonKey`; never return service-role or SMTP credentials. Allow only this Supabase origin in the account page's CSP connect-src and script-src 'self'. Run `npm ci` and `npm run build` to produce `dist/supabase-client.js`.
6. Test from a fresh browser tab with an explicitly designated test mailbox. Exercise signup, expired and valid email codes, existing-user OTP login, password login, Google consent and return, reset and update, signout, denial without a bearer token, and user isolation. This repository's tests use fixtures and do not deliver emails.

The contact form needs a server-configured mailbox and mail sender. A pending result is distinct from delivered. Feedback sentiment and type are triage fields; reviewing a source correction requires a human or the clinical verification workflow.

## Current hosted callbacks and manual acceptance test

For the current deployment, use Site URL `https://healthbrowseai.abhaysrivastava518.chatgpt.site` and allow both:

- `https://healthbrowseai.abhaysrivastava518.chatgpt.site/account.html`
- `https://healthbrowseai.abhaysrivastava518.chatgpt.site/account.html?flow=recovery`

The hosting provider now returns this `abhaysrivastava518` host as the production URL. Keep any still-used legacy callbacks, but do not leave only the former `auralflour` hostnames in the allowlist. A successful request means the provider accepted it; it does not prove inbox delivery. Supabase's default sender only delivers to authorized organization members. Public signup and recovery require a configured SMTP provider or Send Email hook. The public Auth settings endpoint does not reveal SMTP configuration or redirect allowlists.

1. Use a designated mailbox and a unique test password. Create an account, confirm the newest email code, and verify arrival at the research desk.
2. Sign out from the header; log in with email/password. Check that an incorrect password keeps you on login and gives a useful error.
3. Sign out, choose **Forgot password?**, and request a reset email. Verify a code or open the email link in the originating tab. The code verifier is tab-scoped, so opening a PKCE link in another tab/browser may fail; enter the numeric code in the original tab instead. Include `{{ .Token }}` in the Reset password template.
4. Confirm that recovery opens **Choose a new password**, not the desk. Enter a new password privately. Confirm that the old password fails and the new one signs in.
5. Check expired/used codes and links, email rate limits, and a mobile menu opened/closed with touch and keyboard. Confirm that **Sign out** and Light/Dark controls appear inside the mobile menu.

Automated flow tests and browser fixtures simulate provider responses. They do not send or read emails and cannot certify SMTP delivery, real user sessions, or production redirect configuration.

[Supabase email OTP](https://supabase.com/docs/guides/auth/auth-email-passwordless) · [Password and recovery](https://supabase.com/docs/guides/auth/passwords) · [Google OAuth](https://supabase.com/docs/guides/auth/social-login/auth-google) · [PKCE](https://supabase.com/docs/guides/auth/sessions/pkce-flow)

## Three-day sign-in

On this browser, ordinary sign-in survives closing the tab or browser for up to 72 hours. Supabase token refresh preserves the original deadline. Signing out clears the remembered session. PKCE verifiers and password recovery sessions stay in the initiating tab. A previously open session migrates the first time this version reads it and starts its 72-hour window then.

To enforce the same limit for clients that use Supabase directly, set **Time-boxed sessions** to 72 hours in the Supabase project's Auth session settings where the plan supports it. Supabase applies the limit at refresh and existing access tokens can remain valid until JWT expiry. [Supabase session settings](https://supabase.com/docs/guides/auth/sessions)

## Profile and chat settings

The Settings page edits the display name in the owner-scoped workspace database. Email changes use Supabase `auth.updateUser({ email })`, never an editable database identity column. Keep **Secure email change** enabled in Supabase; confirmation delivery depends on your configured email sender. The UI reports a requested change, not delivery or successful verification. A pending email is displayed separately from the current email.

Saved conversations are distinct from the opt-in topic activity list. See [Workspace storage](WORKSPACE.md) for deletion, retention, and cross-account tests.

## Notifications on staging

Open **Account → Notifications** on the staging `workers.dev` address to see the inbox. Each designated reviewer can select **Enable browser alerts** and allow the browser permission on the devices they use. Select **Disable browser alerts** to stop alerts on that browser. The inbox also works on browsers without push support. The signed-in research desk shows the unread count in its Account menu.

Submitting a clinician access request creates a receipt for the applicant and an inbox item for every other UID listed in `CLINICIAN_REVIEWER_IDS`. **Review clinician requests** opens the profile with the existing review controls. Approvals, declines, and revocations notify the applicant. Browser alerts contain generic text. Application details remain behind reviewer authentication.

After the first verified sign-in, the inbox shows the account creation date supplied by Supabase. When Supabase returns a recovery request timestamp, the next authenticated inbox refresh records it. A recent recovery request can then alert opted-in devices. A successful password change also confirms in the form and can alert the browser that completed it. Confirmation and recovery codes or links continue through Supabase Auth.

The staging Worker uses the existing D1 binding to store private, issuer-scoped inboxes, per-origin signing keys and opted-in devices. It generates its Web Push key on first use. No email-sending domain, external messaging account or additional secret is required for these alerts. A push service failure leaves the inbox available.
