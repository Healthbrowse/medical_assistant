# Temporary Workers AI timeout mitigation (2026-12-02)

## Observation versus diagnosis

The operator reports that Cloudflare-hosted `@cf/qwen/qwen3.8-27b` and
`@cf/google/gemma-4-26b-a4b-it` time out in HealthBrowse while
`deepseekv4.1-flash-1017` works through the **separate Sarvam API**.
The repository has no production Workers AI latency traces or error-code samples
for those requests. This is **not evidence of model retirement**, a broken
CUDA configuration, or clinical model quality.

The current source deadlines are tight for structured medical completions:
ordinary Buddy chat has a 24-second server budget and 35-second client budget.
Automatic Qwen generation can get only 6.5 seconds and Gemma 11 seconds in chat,
with a separate support-review stage. Generated medical claims must still pass
local shape and citation checks; increasing timeouts is not a replacement for
evidence review.

## Interim policy

Until a *pinned, authenticated* Cloudflare inference and citation-review
regression passes:

- Keep `MODEL_PROVIDER=sarvam` / `SARVAM_MODEL=deepseekv4.1-flash-1017`
  as the default. Do not label this model a Cloudflare-hosted checkpoint.
- Add only the two exact Workers AI IDs to `MODEL_DISABLED_MODELS` for the
  production, staging and Preview deployment defaults. Their choices should
  disappear, not silently become Flash when specifically selected.
- Only **verified** clinician research on staging retains the explicit
  `aaditya/Llama3-OpenBioLLM-8B` primary and may use the separately
  configured Sarvam Flash if the disabled Qwen backup is unavailable. The
  reported generator/reviewer model IDs must reflect what actually served.
- If neither the Space nor an eligible configured backup is available, show
  source excerpts and an evidence gap; never invent medical claims.
- Do not add production clinician-research eligibility or bypass clinician
  verification; keep private patient information out of the model probes.

A fallback to Flash is an availability measure, **not independent medical
validation**. The same Flash checkpoint may produce a draft and verify its
citations. Qualified clinical review is still required.

## Diagnose before re-enabling either model

1. Use an administrator-owned staging environment with a Cloudflare AI binding
   and a dedicated testing login. Never use patient data in the probe.
2. Under Cloudflare **Workers & Pages → Worker → Observability / Logs**,
   correlate `ai_completion_failed` and `ai_model_fallback` entries with the
   request timestamp and model. The application deliberately logs model IDs,
   phases, and safe error codes but no question text, bearer tokens or provider
   error bodies.
3. Distinguish a **client abort**, the application's own `model_timeout`,
   and Cloudflare AI error `3007` / HTTP 408. A 429 / `3040` means
   temporary capacity; 429 / `3036` means exhausted free daily allowance.
   403 / `5035` is an account-plan/model permission problem; 410 /
   `5028` indicates a deprecated checkpoint.
4. Test each ID **directly** through the Cloudflare Workers AI Playground
   or one authenticated bound `AI.run()` probe using a short public prompt,
   small output limit (128 or 256), no schema and no other model fallback.
   This separates account/model access from HealthBrowse's schema and citation
   pipeline. Record latency, status and error code **without raw requests**.
5. Only when the basic probe passes, test schema-only generation and then the
   full two-stage HealthBrowse generation plus source review with a public
   topic such as “What is leukemia?”. Track p50 / p95 latency, request budgets,
   response completeness, correct model IDs, supported claims and safe failure
   behaviour. A source-only 200 is not successful inference.
6. Enable each checkpoint separately by removing its **exact** ID from the
   relevant deployment environment's `MODEL_DISABLED_MODELS`, redeploy to
   staging, and rerun the signed-in Browser/Buddy and clinician access tests.
   Do not remove other disabled model entries.

Reference documentation:
- https://developers.cloudflare.com/workers-ai/models/qwen3.8-27b/
- https://developers.cloudflare.com/workers-ai/models/gemma-4-26b-a4b-it/
- https://developers.cloudflare.com/workers-ai/platform/errors/
- https://developers.cloudflare.com/workers-ai/platform/limits/

## Medical Browser and Buddy full-pipeline timeout follow-up (2 December 2026)

The operator repeated a **real HealthBrowse cited-answer QA workflow** with
public synthetic authentication and a public leukemia explanation. This
invoked the real evidence prompt and fixed schema through Cloudflare REST
using the project's local QA gateway (not a mocked model):

| Surface | Selected Qwen generation | Provider calls | User-visible state |
| --- | ---: | ---: | --- |
| Buddy | 16,015 ms, timed out | 1 | `sourced`, `model_timeout` |
| Medical Browser | 35,021 ms, timed out | 1 | `sourced`, `model_timeout` |

These observations do **not** establish an upstream Cloudflare timeout:
the application imposes the 16/35-second generation ceilings. The second
citation/source-review request was never reached in either run. Six previous
minimal `/ai/run` arithmetic requests succeeded, but they did not model
the real prompt complexity.

**Controlled candidate:** Qwen's cited-answer adapter now sends
`response_format: {type:"json_object"}` rather than a provider-enforced
strict JSON-schema grammar. It adds the **exact same** schema instructions
to the system prompt. A Cloudflare issue describes a long-prompt hang with
Qwen strict schemas on certain requests; JSON-object mode recovered in
the reporter's trial: https://github.com/cloudflare/workers-sdk/issues/16165
This is a hypothesis, not a proven fix for HealthBrowse.

**Safety boundary:** `readDeepSeekResult` still enforces exact schema,
model identity, refusal and output completeness locally. `prepareCitedReview`
and `applyCitedReview` still require and evaluate citations and a separate
claim support review. If those checks fail or either request times out,
the platform must return labeled source excerpts rather than an
unverified generated medical answer. The selected checkpoint must not
silently switch to Flash.

The candidate does not change generation output-token limits, source
ranking, medical claims, deadlines, or production enablement; this isolates
the schema-decoding variable. Run the same bounded live Browser and Buddy
QA inputs against this branch before deciding whether to reduce
generation length or adjust timing.

The test gateway now includes *metadata only* in its traces: `format`,
`reasoningEffort`, `maxOutputTokens`, `promptChars`. It never includes
medical prompts, responses, user tokens or provider secret values.

## Confirmed application trace and upstream Qwen JSON-schema investigation (2 December 2026)

The operator's live production `wrangler tail healthbrowse-ai` captured
`ai_completion_failed` with `phase: "generation"`, model
`@cf/qwen/qwen3.8-27b` and code `model_timeout`. The HTTP request lasted
approximately 24 seconds, matching Buddy's existing 24-second server budget.
This confirms a generation-stage deadline, **not** a failed sign-in or an
independently proven Cloudflare 408.

The serving adapter previously combined Qwen `reasoning_effort: "low"` with
`response_format: "json_schema"`. A separate public Cloudflare issue reports
stalls for that combination with some large inputs; medium reasoning completed
in that reporter's tests: https://github.com/cloudflare/workers-sdk/issues/16165 .
The issue is evidence of a plausible integration interaction, not proof of
the root cause for this account. The candidate now uses `medium` for Qwen
while preserving the exact JSON-schema contract, but **Qwen remains disabled
by operator policy pending a pinned live test**.

To distinguish the settings without Observability, run **two separate**
manual diagnostics on the GitHub workflow: select `qwen`, turn on
`structured`, first use Qwen reasoning `low`, and repeat with `medium`.
The result artifact will state the selected effort and whether each probe
finished. The synthetic schema is deliberately small: passing does not prove
the full medical evidence prompt can finish within Buddy's deadline.

For a locally configured probe, use:

~~~shell
node scripts/probe-workers-ai-rest.mjs --only=qwen --structured --qwen-reasoning=low
node scripts/probe-workers-ai-rest.mjs --only=qwen --structured --qwen-reasoning=medium
~~~

Do not change production client timeouts or re-enable the model until it
passes a staging Browser+Buddy source-validation run. Keep Flash the stable
default and maintain the existing clinician approval gate.

## Diagnostics without the Cloudflare Observability dashboard

### Option A: Wrangler real-time tail (no Workers Logs subscription)

In a Windows PowerShell terminal, open the checked-out HealthBrowse project and run:


~~~powershell
cd healthbrowse
npx wrangler login
npx wrangler tail --env staging --format pretty
~~~

Trigger one synthetic test request from the staging web application while the
terminal is listening. Wrangler streams **current** Worker events even when
persistent Workers Logs / Observability is not enabled. The CLI requires
appropriate Cloudflare access and an already deployed Worker, and only sees
events that occur while the tail is connected.

Never share raw request bodies, Authorization headers or patient information.
Application logs intentionally include only safe model identifiers, phase and
error category. If Tail is also unavailable, use Option B.

### Option B: Cloudflare REST API direct diagnostic (no Worker logs)

The repository contains `scripts/probe-workers-ai-rest.mjs`.
It directly calls the two **fixed model IDs** with a short public arithmetic
prompt. The default is one call per model, without any structured JSON
constraint; passing `--structured` additionally runs one small JSON-mode
request per selected model. No patient data or arbitrary URL is accepted.

Run locally on Node.js 24 from `healthbrowse/` with
`CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` set
securely in the environment:


~~~shell
node scripts/probe-workers-ai-rest.mjs --only=both
node scripts/probe-workers-ai-rest.mjs --only=qwen --structured
~~~

Or use the **HealthBrowse Workers AI direct diagnostics** manual GitHub Action
after its workflow has been merged into the repository's default branch:

1. Configure repository `CLOUDFLARE_ACCOUNT_ID` as an Actions variable
   (or secret), and `CLOUDFLARE_AI_DIAGNOSTIC_TOKEN` as an Actions
   secret. An existing `CLOUDFLARE_API_TOKEN` secret is also supported.
   Use a scoped, short-lived token with Workers AI inference permission.
2. Open GitHub → Actions → HealthBrowse Workers AI direct diagnostics →
   **Run workflow**. Choose `both`, leave structured off initially,
   and run. This action is deliberately manual to avoid surprise billable use.
3. Open the run's **Artifacts** and inspect
   `healthbrowse-workers-ai-direct-probe`. It contains only
   model IDs, response status, numeric Cloudflare error codes, elapsed
   milliseconds, and fixed test metadata—not credentials or generated text.
4. If basic inference passes, rerun with structured on. If basic succeeds but
   structured fails or stalls, investigate output schema handling and token
   budgets. If both succeed but Buddy fails, investigate the two-step medical
   generation/review deadlines and evidence-retrieval work. If both fail, check
   Cloudflare access, capacity, quotas and model access rather than extending
   Buddy deadlines.

The diagnostic runs *outside* the deployed Worker and therefore does not test
its actual AI binding, Supabase authentication or medical citation safety.
It can consume Workers AI allocation or incur charges according to the account
plan. No production feature flags are changed by running it.

## Verification status

Only deterministic fixture tests are included in this change. They verify the
new model catalog restrictions, authorized research routing, and synthetic
Space-outage fallback. They do not measure Cloudflare live inference time,
Supabase sessions, production secrets, or medical accuracy.
