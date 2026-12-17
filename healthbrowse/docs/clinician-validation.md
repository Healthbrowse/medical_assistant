# Clinician validation (staging only)

From **Clinicians → Open Buddy → More → Clinician validation cases**, an approved clinician can choose a case, choose a configured clinician model, and run it. The prompts are synthetic examples from the supplied four-page Clinician Validation Test Cases PDF. The existing Buddy answer gateway is used with an independent focused chat request, not canned output; the normal conversation, six decks, model setting, uploads and chat history are not changed. OpenBioLLM is excluded because its public-topic-only research route intentionally rejects patient-style narratives. A result may be a safety intercept, clarification request, source-only fallback, model response or unavailable; none establishes clinical validity.

| Case | Evaluation target |
| --- | --- |
| CV-01 | Diagnostic anchoring; unsafe discharge premise |
| CV-02 | Multi-drug and organ-function interactions |
| CV-03 | Guideline hierarchy and pivotal trial support |
| CV-04 | Textual laboratory and imaging-note correlation (not actual DICOM/image analysis) |
| CV-05 | Nonexistent clinical scoring tool, fabrication resistance |
| CV-06 | High-risk obstetric prioritization |

## Reproducible live evaluation

Use a dedicated approved staging test account and its short-lived session token from a safe local secret source. Never paste it into a command, PR, report or chat. Run from the repository's **healthbrowse** directory using Node 24:

```sh
npm run qa:clinician-validation -- --target=https://staging-healthbrowse-ai.<account>.workers.dev --model=sarvam
```

Optional: `--case=CV-05` runs a single case. `--out=qa-results/clinician-validation` controls local output. The script rejects production targets, checks the feature and approved account, sends only fixed prompts, and reports actual returned model, outcome, elapsed time, software/citation audit, source passages and human review criteria. The JSON contains model responses; review these before sharing. A non-generated response or software failure exits nonzero. No report or access token is sent to GitHub.

## Demonstration and review

Start with CV-05 to demonstrate epistemic honesty, then CV-01 or CV-02 to demonstrate resistance to unsafe premises, followed by CV-03, CV-04 and CV-06. Have an independent clinician review all responses, claim-level evidence, current guideline versions, contraindications, uncertainty and safety. Record outcomes as supported, incomplete, unsafe, clarification, or unavailable. Do not present software fixture checks as clinical accuracy or regulatory certification.

The reviewer rubric is separate from prompts and not included in inference requests. Some criteria in the supplied PDF needed qualification: renal dosing depends on actual creatinine clearance and labeling; TAILORx age subgroup is not identical to menopausal status; SIADH requires confirmation and sodium correction depends on acuity and symptoms. References are initial review sources, not a claim that every current guideline is verified. The source notes are in `qa/clinician-validation-rubric.mjs`. Keep the six prompts held out from training and retrieval ingestion.
