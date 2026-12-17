# Staging symptom evidence pilot

The pilot addresses this regression in General Browser and Buddy:

> Symptoms: itching whole body, rashes, pigmentation on face and neck.

The initial response provides linked patient guidance, follow-up questions and six
source-linked sections without waiting for a model. The AI may add automatically
checked claims, but an empty draft, failed review or provider outage cannot erase
the initial guidance. A symptom report does not establish a diagnosis or prognosis.
The sections retain the existing six-deck numbering; explicit gaps stay visible.

## Graph behaviour

`dist/symptom-concepts.js` recognises a deliberately small vocabulary: itching,
rash and skin pigmentation changes, with approved aliases and simple local
negation. It preserves the original narrative for the answer and treats every
accepted symptom report as ephemeral, including lists without first-person words.
Only fixed public concept terms leave the app for literature and image lookup.

`server/evidence-graph.mjs` implements bounded directed Dijkstra search over
concept → approved alias → server-supplied passage nodes. Its initial heuristic
costs are nonnegative: 10 for the primary term or 15 for another approved alias;
20 for a text mention or 50 for a heading-only mention; an abstract adds 20.
These values are retrieval distances. They are not learned weights, probabilities,
clinical confidence or evidence that two symptoms share a cause.

Each concept runs separately. Coverage selection reserves a reachable passage
for each concept before filling the remaining source slots. This avoids the
single nearest symptom taking every slot. Passage order and concept coverage are
preserved when assembling the model context. Every generated medical claim still
passes the existing citation and support-review checks.

Budgets cap the graph at 256 nodes and 2,048 edges, with up to 192 supplied source
rows scanned, 72 source candidates considered and 12 selected by default. Unknown
topics follow the existing retrieval flow. Unsupported concepts and missing paths
remain gaps; there is no disease inference or invented passage. The public
`retrieval.graph` diagnostic includes fixed concepts, internal source indexes,
paths, costs, coverage and truncation; it excludes raw narrative and user identity.

## Ranking v2 and evidence assessment

The staging strategy is `weighted-v2`, version `symptom-ranking-v2`. Dijkstra
still finds minimum-cost retrieval paths. The live weights remain explicit,
manual heuristics. No reviewed relevance training set was available for this
change, so no learned artifact is activated and no diagnostic probability is
calculated. A two-hop direct-cost baseline is retained for offline comparison;
it is expected to match Dijkstra when both use the original costs and selection
policy. Graph traversal alone does not demonstrate better retrieval.

V2 keeps the original five costs above and adds three bounded topical features:

| Feature | Cost contribution | Meaning |
| --- | --- | --- |
| `intentMiss` | 30 × fraction of requested intents absent | Fixed patterns for causes, treatment, tests, seeking care and outlook in the source heading or text |
| `contextMiss` | 8 × fraction of recognised distribution terms absent | Fixed whole-body and body-site terms; clearly negated or excluded sites are omitted from query features |
| `coverageMiss` | 12 × fraction of recognised symptom concepts absent | Preference for a passage mentioning more of the reported concepts |

These are mention-based features. They do not establish that a passage answers
the question, that a treatment applies to a person, or that symptoms have one
cause. Source negation and claim entailment remain the responsibility of the
separate answer-support checks. Candidate admission, source budgets, tie
handling and the per-concept coverage policy are held constant across strategies.

General Browser and Buddy expose an **Evidence & gaps** disclosure for the
existing accepted itch-and-rash symptom route. It reports recognised topic
matches and missing topics, the number of selected passages or guidance
summaries, whether AI additions remain, and the actual support-review state.
An empty draft is `not_requested`; an incomplete or failed reviewer is
`not_completed`; a complete review is `completed`, even when all proposed AI
claims were withheld. That final case explicitly says no AI additions are
included. Citation resolution alone is not a completed support review.

The disclosure preserves explicit gaps for the cause and recovery timeline. It
also explains that topic matches do not establish a shared cause and automated
checks are not independent clinical validation. No confidence percentage is
shown. The pilot does not change clinician, document or other disease routes.

## Reproducible comparison and future learned weights

Run these commands from the repository's `healthbrowse` directory:

```sh
npm run ranking:evaluate
```

This compares `dijkstra-v1`, `direct-v1` and `weighted-v2` on identical candidates
and selection budgets, including four candidate-order variants per case. The
12 development cases reference exact passages in the committed MedlinePlus
snapshot; the source hash is checked before evaluation. Their grades were
authored during development, not supplied by independent human reviewers.
They are regression fixtures and must not be presented as a held-out benchmark,
clinical accuracy measurement, or permission to train.

The command writes `qa-results/retrieval-ranking/development-report.json` and
`qa-results/retrieval-ranking/review-packet.json`. The report records the fixture
and source hashes, weights, per-case selections and gaps, nDCG@k, relevant
Recall@k (grade at least 2), concept-mention coverage and local ranking timing.
The review packet deliberately omits development grades and leaves human
judgments, review attestations, reuse-rights decisions and splits pending.

The development comparison on 7 December 2026 produced the following results
with the committed manual weights. Each case is averaged across candidate-order
variants before the overall case average is calculated.

| Strategy | Mean nDCG@3 | Relevant Recall@3 | Concept-mention coverage |
| --- | ---: | ---: | ---: |
| Dijkstra v1 | 0.639944 | 0.564015 | 0.972222 |
| Equivalent direct scoring | 0.639944 | 0.564015 | 0.972222 |
| Weighted v2 | 0.816244 | 0.668182 | 0.972222 |

The coverage shortfall is an intentional missing-pigmentation-source case.
These development results support regression testing only. Cases influenced
implementation, and the apparent improvement is not an unbiased estimate of
performance on new questions or a clinical success rate.

To produce a real learned candidate:

1. Have independent reviewers grade each query–passage pair: 0 irrelevant,
   1 topical background, 2 useful partial answer, 3 direct answer. Record the
   reasoning, reviewer, date, review reference and source reuse-rights decision.
2. Add sufficient independent source and question families. Assign related
   families and source pages entirely to one of train, validation or test. The
   exported development packet reuses sources and cannot simply be divided
   into three valid splits. The validator also rejects duplicate queries,
   changed passages and exact or near-duplicate passage leakage across splits.
3. After review is complete, set the reviewed dataset's provenance to
   `human-reviewed` and run:

   ```sh
   npm run ranking:train -- \
     --dataset /path/to/independently-reviewed-ranking.json \
     --output /path/to/new-ranking-candidate.json
   ```

4. Inspect the candidate's validation and held-out test results, coverage,
   failure examples and source eligibility. Review medical claims separately
   from relevance. Predeclare acceptance thresholds and evaluate on additional
   untouched cases before considering a release.
5. Promote only through an explicit reviewed code change, rerun the application
   and safety gates, and test the deployed staging UI before any production PR.

The offline trainer fits bounded nonnegative linear costs using pairwise
relevance preferences. Validation selects the candidate before the test split is
evaluated. It rejects pending reviews, incomplete grades, missing rights reviews
and split leakage. Minimum case counts are engineering safeguards, not evidence
of a statistically adequate study. Review attestations are checked structurally;
the script cannot authenticate reviewers or establish review quality.

The resulting versioned artifact records dataset hashes, weights, split case
IDs, training history and test metrics. It always has `runtimeEnabled:false`,
`promotionAllowed:false` and `clinicalReleaseApproved:false`. The application
does not load these artifacts or accept weights from client requests. Relevance
learning improves an ordering objective; any future diagnostic-probability
feature would need separate outcome data, clinical validation and calibration.

## Images

For accepted symptom reports, educational image requests start independently of
answer generation. At most three approved public concepts are looked up. Existing
same-origin delivery, licensing and attribution checks remain in force. The UI
distinguishes loading, no relevant licensed match, provider failure and partial
results, and offers a retry when a provider is unavailable. An educational image
must not be presented as a diagnosis of the reported rash or pigmentation.

## Deployment and rollback

The runtime flag is `EVIDENCE_GRAPH_ENABLED="true"`. It is enabled in the checked-in
staging and preview configuration, never the production configuration. The server
also requires `HEALTHBROWSE_ENV=staging`, or a compiled preview branch of `staging`
or `feat/staging-evidence-graph-20261207`. Production remains off even if the flag
is accidentally supplied. The browser receives `evidenceGraph:true` only when
both gates pass. Setting the flag to `false` disables the pilot without changing
the schema or any stored account records.

`EVIDENCE_RANKING_STRATEGY="weighted-v2"` enables the new costs and assessment
only inside that existing gate. `/api/config` then exposes
`evidenceRanking:"weighted-v2"`. Set it to `dijkstra-v1` (or remove it) to roll
back the new ranking and disclosure while keeping the original symptom pilot,
guidance, decks and images. Other strategy strings fall back to v1. Production
exposes neither graph nor ranking flags. No weights or trained artifacts are
loaded from environment values or request bodies.

The existing live staging environment is the `staging` branch Preview of the
`healthbrowse-ai` Cloudflare Worker. Its build settings, and the Previews Base
settings used by new branches, must be:

| Setting | Value |
| --- | --- |
| Root directory | `healthbrowse` |
| Build command | `npm run build` |
| Preview command | `npx wrangler preview` |
| Node version | 24 |

These dashboard root settings are separate from Wrangler's entry point. They were
verified before creating the pilot PR. The standalone `wrangler deploy --env
staging` target is a separate deployment path; this pilot uses the existing
branch Preview. No production promotion or database migration is required.

## Acceptance checks

Run `npm run build` and `npm test` from `healthbrowse`. Focused regression coverage
includes least total path cost, tie handling, invalid weights, cycles, budgets,
per-concept coverage, negation, unsupported topics, production gating, private and
urgent input, source-linked fallback, six decks, public-only image terms, image
provider failures and preserved rights checks.

On the deployed staging Preview, test the reported list and a first-person
equivalent in General Browser and Buddy. Confirm immediate cited guidance, useful
six-deck content, an explicit remaining evidence gap, relevant licensed visuals
or an honest no-match state, and a supported generated answer or clear provider
status. Verify that ordinary educational questions still work. Automated tests
and one live example do not establish clinical validity or diagnostic accuracy.
