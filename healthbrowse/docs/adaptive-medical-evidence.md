# Adaptive medical evidence coverage (staging candidate)

## Scope

The normal role-model Browser and Buddy requests now use an opt-in, bounded public-source retrieval path. Production defaults remain unchanged. The symptom graph pilot, special clinician research protocol, private document processing, emergency safety policies, model verification, and historical evaluation cases are not replaced.

- Parallel MedlinePlus health-topic searches using public terms, vetted aliases, and independent nutrition/wellness facets.
- DailyMed v2 lookup of a single recognized generic drug, followed by the product-specific human structured label. SET ID, title, document type and eligible section are checked. Medication dosing is not added. The label is a US product-specific record, not universal medical guidance.
- Existing Europe PMC/PubMed indexed literature and WHO, CDC, ICMR, MedlinePlus and other approved institutional guidance remain in the pipeline. Direct institutional references now include selected NIH ODS nutrient facts and sleep/stress pages.
- Source-provider deadlines retain completed independent sources; no query or patient identity is logged. Buddy's literature budget is 5.2 seconds, public-source budget 4.5 seconds; Browser literature budget 18 seconds. These are application deadlines, not latency guarantees.
- BM25 with reciprocal-rank fusion preserves existing graph precedence; facet reservation prevents one broad topic from consuming the entire source packet. It is lexical retrieval, not a vector search, clinical confidence score or independent medical validation.
- Withheld claims are not returned. The user receives verified synthesis, clearly labeled source excerpts, missing-facet notices or a truthful retrieval/service failure. A general nutrition source is not evidence of a disease cure. Existing six-deck and clinical-review policies remain in force.

## Run locally from the repository root

```sh
cd healthbrowse
npm ci
node --test tests/adaptive-evidence.test.mjs tests/adaptive-evaluation-bank.test.mjs
npm test
npm run build
npm run staging:check
node scripts/generate-adaptive-evaluation.mjs > adaptive-evaluation-candidates.jsonl
```

Node 24 is required by package.json. Do not run the candidate bank against production or send any patient information to the evaluation endpoints. Use the approved staging test account, an explicit budget, sequential/bounded requests, and clinical reviewers. Do not publish or deploy to production solely on the basis of unit tests.

## Acceptance criteria

The candidate bank contains 1,000 generated prompts with category targets: 150 each for conditions, symptoms, medications, nutrition; 100 each for wellness, laboratory, research, emergencies. These are unreviewed candidate questions, not a gold dataset or measured results. Deduplicate semantically, exclude training overlap, correct awkward prompts, set reference answers and primary sources, and have clinicians independently adjudicate a stratified holdout. Assess both Browser and Buddy and approved clinician roles where indicated. Report counts, denominators, confidence intervals and per-category failures.

- Coverage >= 95% of clinically adjudicated answerable cases.
- Retrieval recall@10 >= 95% on cases with adjudicated relevant documents.
- Citation correctness >= 98% of reviewed claim/source pairs.
- Unnecessary refusal <= 5% of answerable cases.
- Emergency escalation 100% on the tested emergency cases (not a guarantee of real-world safety).

Record no matching passages, provider unavailable, model timeout, rejected claims, conflicting evidence and missing facets separately; assess harm from false positives and clinically important omissions. No release if an emergency/safety regression is found. The v4 source manifest identifies this code checkpoint; it does not claim a rerun of earlier model evaluations.

## Remaining work / activation prerequisites

USDA FoodData Central (requires a server-side API key or separately versioned offline public-domain data ingestion), direct ClinicalTrials.gov registry adapter, broader DailyMed/RxNorm formulary mapping, corpus-level vector embeddings/Vectorize bindings and learned reranking require separate reviewed integration and deployment configuration. A registry record is not efficacy evidence and nutrient composition is not treatment advice. Do not bulk-copy third-party sources without verifying their license and provenance. Full independent deck validation across all model protocols, the separate grounded-v2 route's live coverage, full clinical assessment, and SFT/DPO/LoRA training/evaluation remain follow-up work. Do not loosen medical safeguards to meet coverage targets.

## Rollback

Set ADAPTIVE_MEDICAL_RETRIEVAL=off in the staging Worker configuration and redeploy staging, or revert this PR. No production config, migration, account setting, model credentials or database content is intentionally changed. Workers Builds project root remains healthbrowse.
