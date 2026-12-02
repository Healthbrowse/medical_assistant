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

## Verification status

Only deterministic fixture tests are included in this change. They verify the
new model catalog restrictions, authorized research routing, and synthetic
Space-outage fallback. They do not measure Cloudflare live inference time,
Supabase sessions, production secrets, or medical accuracy.
