# Local MedGemma staging trial

Use synthetic material only. The bridge is a single-user research utility. It is independent of the hosted MONAI service and does not implement clinical auditing or clinical output verification. The web app checks approval and the research agreement. The local utility trusts the chosen browser origin and the temporary code. Keep the code private.

On the same compatible Ryzen AI PC as the browser, use Node 24 and [FastFlowLM](https://fastflowlm.com/docs/models/medgemma/). From healthbrowse, open two terminals. Replace the example origin with the exact staging origin from the address bar, without any path or trailing slash.

```powershell
flm serve medgemma1.5:4b
```

```powershell
node scripts/local-medgemma.mjs https://staging.example.org
```

1. Sign in as an approved clinician with current credentials and accept the research agreement. Open AI Agents. For text, attach one synthetic report with Medical Report Agent, check the extracted text and reopen AI Agents. For an image, skip the report attachment.
2. Open Local MedGemma review. Enter the code printed in the second terminal. For image review select a single PNG/JPEG. Verify no identifiers remain, including burned-in labels. Confirm and choose the matching review button. Allow browser access to the local network if prompted.
3. Check that a synthetic CBC with “Hb 13.1 g/dL. No interval change.” retains the number, units and negation. Check a nonmedical phantom for abstention. Discard inaccurate drafts. Do not use for care.
4. Stop the bridge and repeat. Expect an unavailable message and no cloud retry. Close the panel and remove attachments separately. Stop both processes after the trial.

Only the text or re-encoded pixels selected for a local run go to the loopback bridge. Account checks still use the staging server. Other Buddy actions follow their usual data policies. The app does not control FastFlowLM logging or caches. Raw DICOM, volumes and series are outside this route. No OCR or automatic validation of generated statements is provided.

The bridge expects a non-streaming OpenAI-compatible response with model medgemma1.5:4b and finish reason stop. Verify those fields on your installed version. The tests use simulated completions.

```sh
node --test tests/local-medgemma.test.mjs
```

## Mobile browser preview

On phones and tablets the same Local MedGemma review entry uses [MedGemma 2 E4B with LiteRT-LM](https://developers.google.com/edge/litert-lm/models/medgemma-2) in a dedicated WebGPU worker. No PC or bridge code is required. Browser support is experimental. WebGPU detection alone cannot guarantee sufficient GPU memory, model compatibility, or speed.

1. Sign in to staging as a verified clinician with current imaging credentials and a research agreement. Open Buddy, AI Agents, Local MedGemma review.
2. If WebGPU is available, follow the [gated model link](https://huggingface.co/litert-community/medgemma-2-e4b-it-litert-lm/tree/main). Review the terms yourself. Download the standard medgemma-2-e4b-it.litertlm file (about 4.69 GB) from the official repository. Keep it on your device. The picker checks name and approximate size only. Never open an untrusted model.
3. For text, attach one synthetic report in Medical Report Agent and check its text before opening local review. For vision, select a single synthetic PNG or JPEG. Select the downloaded model, confirm the input and tap the matching review button. Reopen local review after changing attachments.
4. Use Stop review to release the worker. Closing the panel also stops the job. Verify the displayed draft against the original. Do not use it for patient care.

The worker loads the pinned browser runtime from jsDelivr. The app requires network access for that and for authenticated access checks. It passes the selected local model and one synthetic input to the browser worker. There is no cloud model fallback or server upload in this flow. The model is loaded anew for each request. The app does not persist the draft. Other Buddy actions follow their own data policies.

For device acceptance, test a synthetic text report with negation, a nonmedical PNG, cancellation, an incomplete model file and low memory. Inspect network requests to verify that no study content leaves the device. The automated adapter tests use simulated inference and do not establish device compatibility or clinical performance.
