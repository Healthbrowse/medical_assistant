# Qwen 3.8 27B staging pilot — Medical Browser and Buddy

## Scope and reasons

The operator asked for Qwen to be usable in both **Medical Browser** and
**Buddy**. The current application already resolves a named
`@cf/qwen/qwen3.8-27b` selection for both surfaces; previously the
deployment disabled the checkpoint by policy.

The operator's six direct Cloudflare REST probes (2 Qwen-low, 2 Qwen-medium,
2 Gemma) returned HTTP 200 for simple synthetic arithmetic and minimal
structured-output requests. These are **connectivity** checks, not medical
quality, evidence review, or sustained inference benchmarks. A separate
source-linked Buddy request for public leukemia evidence timed out after
16,015 milliseconds in **generation**, before the source-review stage.

## Rollout boundary

- Keep Sarvam `deepseekv4.1-flash-1017` as the default for both readers.
- Offer Qwen as an **explicit named choice** in Medical Browser and Buddy,
  in both General and Clinicians reading modes, on the **named staging
  Worker** and the Git-branch **staging Preview**.
- Continue to quarantine Gemma everywhere in this change.
- Continue to quarantine Qwen in the **production deployment**. The
  generic Preview configuration has Qwen's exact ID removed from its
  disablement list so the staging Preview can expose it, but the Workers
  routing code refuses Qwen for every other Preview branch (including
  `main` and feature Previews).
- The staging clinician OpenBioLLM research route retains **Flash** for
  review and availability fallback. It does not silently switch its
  reviewer to Qwen during this pilot.
- An explicitly selected Qwen request stays pinned to the Qwen checkpoint,
  retaining the existing evidence-only response and visible failure reason
  when generation or source review cannot finish.

No runtime secrets, patient cases, or real clinician accounts are needed to
validate routing. This change does not bypass clinician verification or
promote Qwen to a medical decision-support model.

## Staging acceptance plan

1. Verify the intended `staging` branch Preview was rebuilt with
   `WORKERS_CI=1` and `WORKERS_CI_BRANCH=staging` in the bundle, and that
   it has an AI binding. A build or menu entry alone cannot prove inference.
2. At `/api/config`, confirm that the `browserModels` list includes
   `@cf/qwen/qwen3.8-27b` and `buddyModels.workers.professional`
   reports that exact model ID. Confirm that the default `preferred` is
   still `sarvam`.
3. In the Medical Browser, manually select Qwen and run a public test
   such as **"What is leukemia?"**. Confirm the response's generation
   identity is Qwen and that source citations appear. An HTTP 200
   `status:sourced` fallback is **not** a passing AI inference.
4. In Buddy, test Qwen on a public follow-up with no patient data and
   confirm that the generated answer is cited and passed source review.
   The existing **16-second Buddy generation** ceiling remains unchanged;
   this pilot can still time out. Do not paper over it by swapping in a
   different model without telling the user.
5. Test a second public topic, e.g. the heart's pumping mechanism,
   and an unsupported question. Verify the model doesn't invent sources,
   and source-excerpt or evidence-gap responses appear on failure.
6. Compare phase elapsed times and `reviewModel`/generation model
   identities with Flash on the same public prompts; record failures,
   token budgets and elapsed time with no raw question or patient data
   in runtime logs. Use the existing direct REST probe or controlled
   local gateway for diagnosis.
7. If the pilot repeatedly times out or fails validation, restore
   `@cf/qwen/qwen3.8-27b` in staging/Preview
   `MODEL_DISABLED_MODELS` and redeploy the staging Preview.
   Do not merge Qwen enablement into production until tests pass.

The Browser allows a longer generation attempt (currently up to 35 seconds)
and separate evidence review than a quick Buddy message. Its success has
**not yet been demonstrated** by the direct arithmetic probes.
