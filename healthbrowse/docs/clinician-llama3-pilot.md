# Clinician Llama 3 8B Instruct pilot

This is an opt-in, clinician-only inference route for the existing HealthBrowse evidence-grounded answer pipeline.

## What this change does

- Adds **Llama 3 8B Instruct** as a selectable model for the **Clinicians** reading role.
- Uses the existing Hugging Face Router chat-completions endpoint and the existing server-side `HF_TOKEN` secret.
- Keeps the existing evidence retrieval, claim validation, citation checks and six-deck behavior in place.
- Checks clinician verification on the server before allowing this model.
- Does not expose the Hugging Face token to browser configuration.

## What it does not claim

The route currently uses the hosted **base instruct checkpoint**:

`meta-llama/Meta-Llama-3-8B-Instruct:featherless-ai`

It does **not** load a HealthBrowse QLoRA adapter. The repository has separate SFT/QLoRA and DPO research implementations, but code and configuration are not trained weights. Do not describe this pilot as SFT-, QLoRA- or DPO-fine-tuned until a completed adapter, immutable manifest, held-out evaluation and independent clinical review are available.

## Staging setup

Run commands from the Workers project root, `healthbrowse/`.

1. Confirm the Hugging Face account associated with `HF_TOKEN` has accepted the Meta Llama 3 license and has access to the model/provider.
2. Confirm the staging Worker has the `HF_TOKEN` secret. If it is not already configured, add it interactively:

   ```sh
   npx wrangler secret put HF_TOKEN --env staging
   ```

3. Do not put the token in `wrangler.jsonc`, source files, browser configuration or commits.
4. Deploy the branch preview / staging Worker and sign in with a verified Clinicians account.
5. Select **Llama 3 8B Instruct · Clinicians (base model)** where the model selector is available. Confirm the response metadata reports the actual served model.

If the token is absent, the model is not advertised. If the account lacks model access or the hosted inference provider is unavailable, the request should fail through the existing model error/source-evidence handling rather than silently switching to another model.

## Validation before broader use

- Verify General users cannot select or call this model.
- Verify an unverified account receives the clinician-access denial.
- Compare the base model with the current clinician route on the same held-out test cases and identical retrieved evidence.
- Review directness, clinical terminology, claim support, citation precision, uncertainty, unsafe advice, hallucinations and latency.
- Do not treat automated support review as independent clinical validation.

## QLoRA / DPO next step

Run the separate model-lab workflow only on a CUDA-capable training environment with approved data splits. Train SFT QLoRA first, validate the adapter manifest and held-out results, then run DPO against a completed SFT parent and a separate preference set. Only after adapter artifacts and independent clinical evaluation exist should an adapter-loading inference route be added.