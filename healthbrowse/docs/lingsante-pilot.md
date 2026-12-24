# LingSante synthetic checks on staging

This Worker route is separate from Buddy, model selection and patient workflows. It accepts no query parameters or request body. Only the three fixtures in server/lingsante-pilot.mjs are sent to Computrix. The pilot is off when settings are absent. Never enable this for clinical use.

## Operator setup

1. Confirm account access, spend limits, regional processing and model IDs in Computrix. Verify the [chat endpoint](https://computrix.ai/dt-maas-docs-global/en-US/quick-access) and image data URL support. The accepted model names are LingSante-3.1-flash and LingSante-3.1-air-VL, optionally prefixed by a provider namespace. Use the exact casing returned by the provider. Other aliases require review.
2. In the staging-healthbrowse-ai Worker only, set LINGSANTE_FLASH_MODEL and/or LINGSANTE_AIR_VL_MODEL to the confirmed IDs. Store LINGSANTE_API_KEY and LINGSANTE_OPERATOR_TOKEN as separate encrypted Worker secrets. Generate the operator token with openssl rand -hex 32. Never put credentials in the browser, source control, logs or chat.
3. Set LINGSANTE_PILOT to enabled last. Leave HEALTHBROWSE_ENV set to staging. Hospital pilot mode blocks this route. Each authenticated check makes one potentially billable request, with a 25 second timeout and a 1024 token output cap.
4. From a trusted shell with STAGING_ORIGIN set to the verified HTTPS staging origin and LINGSANTE_OPERATOR_TOKEN loaded securely, run the following command. Use evidence or clarify for Flash and report for Air-VL.

```sh
printf 'Authorization: Bearer %s\n' "$LINGSANTE_OPERATOR_TOKEN" |
  curl -sS -X POST -H @- "$STAGING_ORIGIN/api/evaluation/lingsante/evidence"
```

A successful response includes the exact model, elapsedMs and exactMatch. The checks cover insufficient evidence, a missing unit and a printed synthetic PNG. A mismatch may reflect formatting. A match does not validate clinical safety, handwriting, radiology or retrieval accuracy. No provider answer text is returned. A 404 indicates unavailable or unauthorized access, 503 missing configuration, 502 upstream or model verification failure and 504 timeout.

Disable by removing LINGSANTE_PILOT and verify a 404. Remove the dedicated secrets after testing. Run node --test tests/lingsante-pilot.test.mjs from healthbrowse for offline checks.
