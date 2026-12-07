# Staging symptom evidence pilot

The pilot addresses this regression in General Browser and Buddy:

> Symptoms: itching whole body, rashes, pigmentation on face and neck.

The initial response provides linked patient guidance, follow-up questions and six
source-linked sections without waiting for a model. The AI may add independently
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
