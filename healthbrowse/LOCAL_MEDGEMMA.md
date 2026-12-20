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

## Hosted report and image review

On staging, open Buddy → AI Agents → Report & image review. No local runtime, model file, PC or access token is required on mobile. The service uses Qwen 3.8 27B via the configured Cloudflare Workers AI binding. This is a general vision model, not MedGemma. The desktop FastFlowLM route remains local.

Use synthetic examples only. Do not send patient data. After verifying clinician credentials and research consent, attach one checked report (up to 12,000 characters) or choose a synthetic photo, scanned PDF page, or supported single DICOM frame up to 24 MiB. Confirm the synthetic input and use the matching Send button. Attaching a file alone does not request inference. The existing written findings action remains available without sending the example to a model.

The Worker limits requests to 12 per hour shared with imaging research, records account, revision, time and outcome in the imaging audit table, and excludes the study and generated text from that record. Cloudflare handles the selected input under the provider's terms. There is no automatic fallback to another provider. Only re-encoded preview pixels are sent. DICOM headers, PDF files, and complete volumes are never sent through this route. Always inspect for labels burned into pixels.

Test with a synthetic report including numbers and negation, a synthetic image, and a nonmedical image. Verify model responses and provider availability on the deployment. The automated tests simulate model responses and do not validate clinical accuracy.

### File handling

- JPEG, PNG, WebP and browser-decodable HEIC/HEIF photos are resized to a maximum long edge of 2048 pixels, with further reduction if needed. Convert unsupported phone photos to JPEG. Previews are lossy and unsuitable for diagnosis.
- For an unlocked PDF of up to 80 pages, select one page and verify the preview. A changed page resets confirmation. The handwriting task requests a literal draft and marks uncertain text as [unclear]. Never infer medication names or use the draft for dosing.
- The DICOM preview accepts a limited subset of Part 10 single-frame MR and radiography files with 8- or 16-bit grayscale pixels, native explicit or implicit little endian, and linear windowing. It uses the first window when present and otherwise scales the pixel range. It does not apply geometric corrections, presentation states or overlays. Undefined-length sequences, compressed syntax, color, ZIP, NIfTI and multi-frame studies require a separate viewer or an exported synthetic PNG. The private abdominal CT service is unchanged.
- In Medical Report Agent, use Preview original in Report & image review when the attachment has no text. The normal text attachment path remains separate.
