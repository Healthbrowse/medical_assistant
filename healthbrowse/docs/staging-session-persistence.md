# Staging account session persistence

## Intended behavior

A normal sign-in persists in this browser for an absolute 72-hour window. Opening Profile, Chat History, another tab, or the research desk must reuse that session. Access tokens still refresh through the Supabase SDK; refreshing a token does not extend the original browser deadline. A deliberate sign-out or a provider-ended session still requires a new sign-in.

The research agreement is a separate, versioned acknowledgement. Server-confirmed acceptance for the same authentication issuer, account and agreement version must not require another checkbox on each visit or each sign-in. A different account or a changed agreement version must obtain its own server decision and, when required, explicit acceptance.

## Problems fixed

- Account HTML previously flashed **Sign in**, then a follow-up introduced a full-page **Opening your account** screen on every visit. Account and desk pages now show their normal navigation with neutral loading placeholders. Login controls and private account content stay hidden until restoration resolves.
- Password/OTP success and OAuth callback cleanup discarded the requested account section. Only named account sections and the existing `/feedback.html` and `/contact.html` support destinations can now survive method changes and callbacks. The intent stays in the initiating tab and is consumed when fulfilled.
- The desk treated any restoration error as signed-out. Transient bootstrap, storage and refresh failures now provide Retry without redirecting to login or clearing the stored session.
- Account requests had no recovery from a stale access token. HTTP 401 now permits one shared token refresh and one retry, preserving the request and abort semantics. HTTP 403 and other failures do not trigger refresh. A retry cannot cross an account change.
- Storage capability detection tested reads only. Readable but write-blocked persistent storage now preserves the session and original deadline in a tab fallback. Shared sign-out/account changes supersede stale fallback data. An unusable store is an error, rather than evidence that the user is signed out.
- An abandoned password-recovery marker could send a later ordinary login into recovery storage. The marker now clears only after a conclusively absent/ended session, and remains during temporary failures.
- Account changes could retain displayed identity while the next profile loaded. Deactivation now clears identity, security summaries, forms, research lists and stale status messages.
- The desk rechecked its durable agreement over the network on every visit. A small receipt cache now remembers only positive server-confirmed acceptance. It stores the agreement version and acceptance timestamp, keyed by issuer and account. Existing server enforcement is unchanged.

## Navigation and connection recovery

- Profile and Chat History retain the normal account layout during startup. A brief session check does not replace the page with a sign-in or restoration message.
- Account restoration has a ten-second visible deadline. Configuration fetches and their response bodies are aborted on timeout; non-cancellable SDK operations remain shared. Retry reattaches to a pending restore instead of exchanging an OAuth code or refreshing a token twice. A late account restoration can still finish automatically.
- Back/Forward navigation hides cached private content and revalidates the current account in the same document. An unfinished interactive login or recovery retains the previous reload behavior so its pending completion cannot compete with another login. Account changes invalidate stale results and discard armed deletion confirmations.
- Slow profile, history or settings requests remain ordinary in-page data loads after authentication succeeds. They do not restart sign-in or trigger a restoration timeout.

## Recovery and authentication boundaries

PKCE verifiers and recovery sessions remain in the initiating tab. The installed Supabase SDK consumes the PKCE verifier after either success or failure of code exchange. A failed exchange therefore returns actionable sign-in methods; it is not replayed using a consumed verifier. A configuration/session lookup can be retried, including a lookup that fails after a successful callback, without exchanging the successful code twice.

This change does not lengthen access-token JWT lifetime or alter hosted Supabase session settings. The 72-hour claim describes the app's browser persistence policy, not a newly configured provider-side cutoff. Server routes continue to verify access tokens and applicable account permissions.

Primary references: [Supabase session lifecycle](https://supabase.com/docs/guides/auth/sessions) and [SDK session restoration](https://supabase.com/docs/reference/javascript/auth-getsession).

## Validation

Regression tests cover the exact 72-hour boundary with a controlled clock, refresh without deadline extension, reopening tabs, storage failures, recovery/PKCE isolation, bounded concurrent 401 recovery, aborts, owner changes, and receipt scope/version/failure cases. Account- and desk-page tests execute the actual page scripts with controlled session responses to check initial visibility, timeout/retry sharing, Back/Forward transitions, sign-out, account changes, recovery and destinations. Additional account regressions cover late completion, pending interactive login, slow data requests and destructive-dialog reset.

From `healthbrowse/`:

```sh
npm run build
npm test
npm run qa:red-team
```

On the deployed staging browser, check an already signed-in session through Research → Chat History → Profile → Research, reload each destination, and open a second tab. The expected result is no full-page restoration message, login-form flash or repeated agreement confirmation. On a slow connection, the normal page layout remains visible with placeholders; a failed connection offers Retry without clearing the saved sign-in. Live navigation checks do not substitute for an actual 72-hour elapsed observation; expiry is covered with the controlled-clock regression.

## Deployment

The feature branch and PR target `staging`. Cloudflare uses the existing `healthbrowse-ai` staging branch Preview with **root directory `healthbrowse`**, build command `npm run build`, and Preview command `npx wrangler preview`. No database migration or new secret is required. Production promotion is separate.

Rollback consists of reverting this PR on staging and allowing the existing Preview build to deploy. The session envelope remains compatible with the previous reader (`id`, `until`, `value`); the additional revision field and separate agreement/fallback keys do not require a database rollback.
