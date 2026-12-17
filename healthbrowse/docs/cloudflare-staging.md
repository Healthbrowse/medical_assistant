# Cloudflare staging and production promotion

## Status and deployment boundary

The [staging Worker](https://staging-healthbrowse-ai.abhaysrivastava518.workers.dev/) binds `DB` to **healthbrowse-preview**. Staging and branch previews share this database, including schema and test records. Production uses **healthbrowse-db**.

The GitHub check for staging commit `c9324a2` links to the **staging** branch Preview of **healthbrowse-ai**. The branch Preview uses the top-level `previews` configuration. The separately named `env.staging` is available for a standalone Worker deployment. It has its own runtime secrets.

| Setting | Active staging Preview | Production |
| --- | --- | --- |
| Git branch | `staging` | `main` |
| Cloudflare target | `healthbrowse-ai` → Previews → `staging` | `healthbrowse-ai` → Production |
| Root directory | `healthbrowse` | `healthbrowse` |
| Deploy command | `npx wrangler preview` | `npx wrangler deploy` |
| D1 binding | `healthbrowse-preview` | `healthbrowse-db` |
| Default provider | Sarvam Flash | Sarvam Flash |

### Configure sign-in and Flash on the active staging Preview

From an authenticated checkout, run these commands in `healthbrowse/` and enter each staging value at its hidden prompt. The explicit Preview name targets the existing branch.

```sh
npx --no-install wrangler preview secret put SUPABASE_URL --name staging
npx --no-install wrangler preview secret put SUPABASE_PUBLISHABLE_KEY --name staging
npx --no-install wrangler preview secret put SARVAM_API_KEY --name staging
```

Use the URL and publishable key from the same Supabase project. The app also accepts the legacy anon key under `SUPABASE_ANON_KEY`. On the active Preview, `/api/config` should report `authConfig.configured: true`, and `/api/ai/status` should report configured routes. Finish by signing in and trying Browser and Buddy with public educational questions. A green build verifies deployment only. [Cloudflare Preview secrets](https://developers.cloudflare.com/workers/previews/configuration/#secrets)

Staging uses the separately hosted Flash checkpoint. It is not an alias for the earlier DeepSeek R1 distill or V3.2 checkpoints. Its configured `AI` binding is explicit; that binding does not change the selected Sarvam default or establish model availability.

`MODEL_DISABLED_MODELS` excludes `deepseek-ai/DeepSeek-R1-Distill-Llama-8B` and `deepseek-ai/DeepSeek-R1-Distill-Qwen-32B` at the top level, in staging, and in existing Previews. These exact IDs were absent from the Hugging Face router catalog checked on 28 November 2026. This records observed serving availability, not global model retirement. The tracked production default is Sarvam Flash. Re-enabling a route requires checking its actual serving availability and responses.

## 1. Prepare and verify the staging branch

Create `staging` from the reviewed candidate revision in the same repository. Record the exact candidate commit in the PR. The configuration itself does not create a branch or merge a PR.

Use Node 24. From `healthbrowse/`:

```sh
npm ci
npm run build
npm test
npm audit --audit-level=high
```

Wrangler is pinned to **4.169.0** in `package.json` and the lockfile. The deployment wrapper invokes that local installation and refuses a version mismatch; it does not download a different CLI during deployment. Current [Worker Previews setup](https://developers.cloudflare.com/workers/previews/get-started/) requires Wrangler 4.135.0 or later.

## 2. Check the staging database

The account uses the existing **healthbrowse-preview** D1 database for staging. Its ID is `9ef3126c-c6fe-4571-ae39-78136741b970`. The staging command checks that the configured staging and preview bindings match and rejects the production database.

```sh
npm run staging:check
npm run db:staging:list
```

Inspect pending migrations before running `npm run db:staging:migrate`. Changes apply to both staging and preview records. Migrations are read from `drizzle/`. [D1 migration tracking](https://developers.cloudflare.com/d1/reference/migrations/)

## 3. Optional standalone Worker deployment and runtime secrets

After checking the staging migration state, deploy the reviewed build.

```sh
npm run deploy:staging
```

The wrapper constructs `wrangler deploy --config wrangler.jsonc --env staging`. It accepts no extra flags and rejects a `WRANGLER_CI_OVERRIDE_NAME` targeting any Worker other than **staging-healthbrowse-ai**. Inspect the existing staging Worker's bindings before deploying. Authentication and model calls remain unavailable until their runtime configuration is supplied.

Set staging runtime values through interactive secret input, not command arguments or committed files:

```sh
npx --no-install wrangler secret put SARVAM_API_KEY --env staging
npx --no-install wrangler secret put SUPABASE_URL --env staging
npx --no-install wrangler secret put SUPABASE_PUBLISHABLE_KEY --env staging
```

In the dashboard, set these values in **Variables and Secrets for the existing staging-healthbrowse-ai Worker**. Values entered only under **Builds → Build variables/secrets** are available during the build and are not automatically supplied to the running Worker. This app reads its authentication configuration from the request-time Worker `env`; its build scripts do not embed these values. A key stored in the private ChatGPT testing Site or another Worker is not automatically present here. Ensure the runtime changes are active before rechecking sign-in.

Use these runtime names for the standalone Worker. The active branch Preview uses the Preview-specific commands above.

| Runtime name | Accepted value |
| --- | --- |
| `SUPABASE_URL` | The HTTPS project origin, such as `https://<project-ref>.supabase.co`, with no `/auth/v1`, `/rest/v1`, dashboard path, query, fragment, or embedded credentials. |
| `SUPABASE_PUBLISHABLE_KEY` | Preferred name for the project's public `sb_publishable_…` key. The same browser-safe validation also accepts a legacy anon JWT whose payload has `role: "anon"`. |
| `SUPABASE_ANON_KEY` | Supported legacy name for either accepted public-key format; used when `SUPABASE_PUBLISHABLE_KEY` is absent or blank. |
| `SARVAM_API_KEY` | The staging Sarvam credential. This is independent of account setup. |

A nonblank `SUPABASE_PUBLISHABLE_KEY` takes precedence when both names are present. An invalid selected value fails closed; it does not silently fall back to a different key. Leading and trailing whitespace is normalized consistently for the browser bootstrap, account authentication, Supabase REST calls, and AI request authentication. Paste raw values without surrounding quotes. `VITE_SUPABASE_*` and `NEXT_PUBLIC_SUPABASE_*` are not read by this application. Both public-key names reject `sb_secret_…` and legacy `service_role` keys. `SUPABASE_SERVICE_ROLE_KEY` remains separate and is never used as a browser-key fallback.

The validated project URL and public key are returned to the browser through `/api/config`, retaining the existing `supabaseUrl` and `supabaseAnonKey` response fields regardless of which runtime name was selected. The added `authConfig` object contains only `configured` plus `urlStatus` and `keyStatus`; each status is exactly `valid`, `missing`, or `invalid`. `valid` means the value passed local format checks, not that the remote service has confirmed key activation or project membership. Publishable keys require a nonempty suffix without whitespace, quotes, or control characters; no exact key length is assumed. For example, `{"configured":false,"urlStatus":"valid","keyStatus":"missing"}` identifies a missing runtime public key without revealing a value. Share only this diagnostic object when reporting setup issues. The sign-in screen keeps its normal user-facing message; fixed `Error.code` values distinguish URL/key setup failures from bootstrap HTTP or JSON failures.

Allow the app's exact staging callback URLs in the staging authentication project's redirect URL configuration:

- `https://staging-healthbrowse-ai.abhaysrivastava518.workers.dev/account.html`
- `https://staging-healthbrowse-ai.abhaysrivastava518.workers.dev/account.html?flow=recovery`

Check [the staging `/api/config` endpoint](https://staging-healthbrowse-ai.abhaysrivastava518.workers.dev/api/config) before attempting sign-in. Successful local validation returns `authConfig.configured: true` and nonempty `supabaseUrl` and `supabaseAnonKey` fields. When either dimension is missing or invalid, both public fields are blank and `authConfig` identifies the affected dimension. HTTP 200 alone does not establish account readiness. The account page's setup error can also result from a non-success response from this endpoint, so check its HTTP status before assuming credentials are missing. A valid-looking public key does not prove that it belongs to the configured project, so complete a staging sign-in after fixing the bootstrap. `/healthz` and `/readyz` check service/assets, not authentication or database configuration.

Protect staging with Cloudflare Access before sharing private test content. Use synthetic cases and test accounts. Do not import production account data, patient material or outbound email credentials to make a smoke test pass.


### External-user authentication acceptance gate

Do not promote an authentication change from staging to production solely because a build passes.

1. In Cloudflare confirm that the staging branch Preview (or the standalone staging Worker, if that is the URL being shared) has the runtime Supabase URL and matching publishable/anon key. The root directory is `healthbrowse`. A healthy `/api/config` response must have `authConfig.configured: true`. Share only the three diagnostic status fields, never bearer tokens or private keys.
2. In Supabase Authentication → URL Configuration, authorize the exact HTTPS origin and callback paths for the actual staging URL being shared, including `/account.html` and `/account.html?flow=recovery`. Keep production callbacks intact. In Google Cloud, verify the OAuth client callback is the Supabase project's `/auth/v1/callback` URL. If the Google consent screen is in Testing mode, check the test-user list; public sign-in requires the appropriate published consent configuration.
3. Confirm signup is enabled, email confirmations and password recovery work for an external test mailbox, and a configured custom SMTP sender or Send Email hook supports public email delivery. The default Supabase sender is restricted to authorized team addresses. Do not disable verification or loosen clinician authorization to bypass this failure.
4. Open the actual staging link in a fresh browser profile without an existing session. Test a new external Google account, a verified email/password account, signup and OTP, and password recovery. Record the visible error or sanitized status code, not email addresses, passwords, tokens, or medical information.
5. Check profile and chat history without repeated login; close and reopen the browser, confirm the existing 72-hour window is preserved, sign out and confirm a new sign-in is required. Check Android, iOS and desktop. Verify account isolation using synthetic accounts only.
6. Simulate an unavailable account module and a slow or failed bootstrap request. The independent account startup guard should replace the loading placeholder with a reload message after its 12-second deadline; the normal account startup timeout retains its in-place retry. The static HTML also offers a reload link if scripts cannot initialize. Normal login, recovery and authenticated settings must not be hidden by the fallback. Check that no automatic reload or repeated OAuth exchange occurs.

The fallback addresses indefinite loading, not provider-side authorization or email delivery. A live external-account sign-in is still required.

## 4. Optional GitHub connection for a standalone staging Worker

In Cloudflare **Workers & Pages**, select **staging-healthbrowse-ai**, then its **Settings → Builds** connection. Connect **Healthbrowse/medical_assistant** and use the staging column of the table above. Set the build variable **`NODE_VERSION=24`**. Set **staging** as this Worker's production branch; the dashboard term refers to the active deployment of this particular Worker.

Initially disable branch Preview builds on the staging Worker. The persistent staging branch is sufficient for this release path. Do not use a copied production deploy command: Workers Builds can override a configured Worker name while still using the wrong top-level resource bindings. The explicit staging environment is essential.

Cloudflare documents [multiple environment Workers connected to one repository](https://developers.cloudflare.com/workers/ci-cd/builds/advanced-setups/), [build commands and runtime/build separation](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/), [Node version selection](https://developers.cloudflare.com/workers/ci-cd/builds/build-image/), and [Worker name overrides](https://developers.cloudflare.com/workers/ci-cd/builds/troubleshoot/).

## 5. Validate staging, then promote the reviewed revision

Both the HealthBrowse verification workflow and red-team workflow run on pushes to `staging` and `main`, as well as their existing PR triggers. Their Cloud Run release condition remains restricted to `main`; a staging push does not satisfy it.

Before promotion, record the deployed staging commit and check:

- CI, red-team and dependency/security gates succeed.
- `/healthz` and `/readyz` respond; these only establish service/asset readiness.
- Staging sign-in and an account-backed operation work against healthbrowse-preview.
- General and clinician/Buddy requests use the intended model, preserve cited source meaning, and disclose insufficient evidence correctly. Use synthetic inputs and inspect actual output; an HTTP success or mechanical score is not clinical validation.
- Any provider evaluation is explicitly initiated and bounded. The opt-in `scripts/test-sarvam.mjs` harness may consume API credits and does not, by itself, test the deployed website's authentication or UI.

Open or update the PR from `staging` to `main` with the tested commit, results, model selection and outstanding limitations. If the candidate changes, test the changed candidate before merging. Do not copy staging secrets or the staging database into the top-level production configuration.

After review, merge the tested changes to `main`. The existing production Cloudflare connection should still target **healthbrowse-ai**, branch **main**, root **healthbrowse**, with its existing production bindings and runtime credentials. Inspect these external settings before release; the repository cannot prove how the dashboard is currently configured.

Also check the repository variable `HEALTHBROWSE_AUTO_DEPLOY`: when true, the existing GitHub workflow can independently release **Cloud Run** after a `main` push. Choose the intended deployment owners explicitly so a merge does not unexpectedly release through two systems. This change does not enable Cloud Run auto-deployment or alter its main-only gate.

## Routine changes after the initial setup

Keep both long-lived branches. Start each change from the current staging branch:

```sh
git fetch origin
git switch staging
git pull --ff-only origin staging
git switch -c feat/describe-the-change
```

Commit and push the feature branch, then open its PR with **base `staging`**. Merge after its checks and review; Cloudflare deploys the resulting staging revision. Verify that deployed revision, then open the promotion PR with **base `main`, compare `staging`**. Merge only after the staging acceptance results are recorded. A production hotfix should also be merged back into staging so subsequent releases retain it.

An administrator should configure branch rules for `main` and `staging` to require PRs, review and the intended verification checks, including `verify` and `red-team`. Confirm the actual check names in the repository before selecting them. Do not enable automatic merging of an untested promotion. Repository configuration files alone do not install these branch rules.

## Additional branch Previews

Persistent staging and branch Previews can coexist. To add branch Previews under staging, first define **`env.staging.previews`** with its own variables, bindings and secrets, then use **`npx --no-install wrangler preview --env staging`**. The existing top-level `previews` block belongs to the production Worker and is not this staging environment.

Previews do not inherit production settings. Two Previews using one D1 UUID share its rows and schema; database isolation requires separate resources. The existing `wrangler.preview-migrations.jsonc` targets the same D1 database. Check applied migrations once before scheduling schema changes. See [Preview configuration](https://developers.cloudflare.com/workers/previews/configuration/) and [resources and migrations](https://developers.cloudflare.com/workers/previews/resources/).

Older Workers Builds connections may require a one-time, irreversible switch to Worker Previews. Inspect the [current branch controls](https://developers.cloudflare.com/workers/ci-cd/builds/build-branches/) before changing that setting. Version URLs from `wrangler versions upload` use their configured Worker resources and are not a substitute for an isolated staging environment.

## Optional same-model retry for staging

The Browser and Buddy can retry an explicitly selected Gemma or Qwen checkpoint through Hugging Face if Workers AI times out, returns a different model, or encounters a retryable upstream error. The default is off. Setting an HF token alone does not enable the retry.

| Workers AI selection | Hugging Face request |
| --- | --- |
| `@cf/google/gemma-4-26b-a4b-it` | `google/gemma-4-26B-A4B-it:deepinfra` |
| `@cf/qwen/qwen3.8-27b` | `Qwen/Qwen3.8-27B:deepinfra` |

For a zero-cost Browser and Buddy check, run this from `healthbrowse/` with Playwright and its Chromium browser installed:

```sh
python qa/general-playwright.py --models gemma,qwen,gemma-hf-retry,qwen-hf-retry
```

The two retry profiles inject a wrong-model response and check the model and provider displayed to the reader. For a later funded trial, set the secret `HF_TOKEN` on the staging Worker, with inference-provider permission and credits, and change `HF_SAME_MODEL_RETRY` to `on` in the named staging environment. This opt-in sends eligible questions and their retrieved evidence to DeepInfra via the Hugging Face router. Use public educational questions. Uploads, recognized personal context and explicit clinical cases are excluded. A retry during generation can make two hosted requests, one to draft and one to review. A retry during review sends only the review. Set the flag back to `off` to stop further hosted retries.

Check the response for the generation model, review model, and `modelFallback.phase`. If the router returns HTTP 402 or an unverified model ID, an answer with retrieved evidence uses the labeled source-excerpt response. Tests use synthetic credentials and provider responses.

## OpenBioLLM clinician research

The named staging Worker and the Cloudflare branch Previews for `staging` and `feature/openbiollm-clinician-integration` can use `aaditya/Llama3-OpenBioLLM-8B` for Medical Browser and Buddy. Workers Builds runs `npm run build` from `healthbrowse` and then `npx wrangler preview` for these branch Previews. The build records Cloudflare's Git branch in the Worker bundle. The research route also requires the Preview runtime marker and feature switch, so an unrelated branch Preview cannot enable it by presenting a request header or URL.

The encrypted runtime binding `HB_API_KEY` must match the Space secret of the same name. Each Preview has its own secrets. To set the key for one Preview, run `npx --no-install wrangler preview secret put HB_API_KEY --name staging` from `healthbrowse/`, substituting the full Git branch name for a feature Preview. Enter the value at the hidden prompt. Use the same Preview scope for the Supabase sign-in bindings. On the deployed Preview, `/api/ai/status` reports `clinicianResearch.configured` and `/api/config` reports `authConfig.configured`. These checks inspect bindings without running inference. To turn off research routing, set `OPENBIOLLM_ENABLED` to `false` in the applicable configuration.

Designate one or more trusted reviewers once. In the existing Supabase project open **Authentication → Users** and copy each reviewer's User UID. From `healthbrowse/`, run `npx --no-install wrangler preview secret put CLINICIAN_REVIEWER_IDS --name staging` and enter the comma-separated UIDs at the hidden prompt. Alternatively, set that runtime secret on the staging Preview in Cloudflare. For a separately deployed named staging Worker, use `npx --no-install wrangler secret put CLINICIAN_REVIEWER_IDS --env staging`. The reviewer list is server-side. Being a clinician, choosing a reading mode or editing a public profile does not confer reviewer permission.

On staging, applicants sign in, open **Account → My profile → Clinician research access**, and submit their registered name, licensing authority and registration number. The same page shows the request status. Reviewers open **Review clinician access** on their own profile, verify the applicant's identity and current registration with the licensing authority, then approve or decline. They can revoke access under **Approved accounts**. A second reviewer must decide a reviewer's own application. Applicants can correct their details and reapply after a decline or revocation.

These decisions are stored in the staging/feature Preview D1 database, scoped to the Supabase project and user. On the staging research branches, the first signed-in account or model request applies the ten additive D1 migrations through 0009, including profile storage and inference limits. It records their filenames in the Wrangler migration journal and preserves existing records. Subsequent migrations use the regular staging migration process. No per-user SQL or Supabase administrator key is needed. A legacy boolean `app_metadata.healthbrowse_clinician` grant is still recognized, and appears on the approved roster after the holder opens the desk or account page. An in-app revocation takes precedence. On each eligible inference the Worker verifies the session and reads the current decision. Reopen the desk after approval to refresh both OpenBioLLM-8B selectors.

In clinician mode, Automatic in Browser and the default Buddy selection use OpenBioLLM. An explicit existing-model selection keeps its previous routing. The public research route reconstructs questions from catalog subjects and supported research intents before live retrieval and inference. Examples include “What is leukemia?”, “What are the symptoms of asthma?” and “Compare asthma and bronchitis.” Follow-ups can reference the active topic. Unrecognized free-form questions, patient cases and uploads need a public-topic reformulation. History, browser summaries and free-text case context are excluded from outgoing packets.

The authenticated Gradio queue accepts a prompt and key and returns a single string. Complete public passages and source IDs fit a 3,600-byte prompt budget. The Space caps generation at 256 tokens. The clinician Workers AI binding reviews claims against the full prepared evidence and can take over generation on a queue outage, timeout or invalid structured output. Failed support checks withhold claims. If generation or review cannot finish, readers see source excerpts or an evidence gap. The response identifies the generator and completed reviewer separately. Automated checks and the Space smoke tests do not establish clinical validity.

Clinician research allows five seconds for live retrieval before using relevant local evidence. Automatic waits up to 30 seconds for the Space within a 60-second inference budget. Selecting OpenBioLLM by name allows up to 105 seconds for the Space, including its 90-second GPU allocation and additional queue time, within a 140-second inference budget. The client reserves another 15 seconds for sign-in and transport. These are deadlines. Actual completion depends on queue availability.

When Qwen generates a fallback and Sarvam is the configured clinician provider, the Worker sends the public draft and evidence to that clinician reviewer. If either reviewer stalls or is temporarily unavailable, the other can check the same draft within the remaining review window. Refusals still withhold the draft. The response reports generation and review failovers separately and publishes only claims that pass the existing checks.

See [private imaging and clinician verification](clinician-imaging.md) for the private service binding, encryption key and license-review workflow.
