# HealthBrowse AI | Teaching hospital pilot

## The decision for the medical director

Approve a four-week simulation with one teaching unit, a faculty supervisor, a nursing educator and a privacy lead. Residents lose time switching between references and repeating explanations. Test whether a short, sourced ward answer plus a reusable explanation helps them verify a plan and explain it clearly. Keep the treating team responsible for decisions, discharge instructions and consent. Start with synthetic scenarios only.

**Demonstration** — Give an intern a pneumonia teaching case. Open the CURB-65 criteria, select component points and verify the total. Compare a sourced deck with the hospital protocol. Confirm the checklist only after review. From a supported deck, generate a branded draft, check every claim and ask a simulated patient to explain the plan back. In General mode try “CAG”, confirm its meaning and inspect the questions for the next appointment.

**Evaluation** — In week one, time the current workflow. In weeks two and three counterbalance comparable cases with and without Buddy. Have blinded faculty assess the bottom line, omissions, applicability, citations, dose safety and tone. In week four compare paired times, faculty ratings and correct teach-back of purpose, preparation and warning signs. Track corrections and failures alongside speed. Stop for an identifier leak, dangerous recommendation, missed emergency or fabricated source. Resume only after remediation and independent retest.

## Product and architecture

- Existing account roles and access checks remain. Academic reading supports interns, JRs, SRs and MBBS/PG students. Restricted models still require approval. No change to training or model weights.
- Browser and Buddy use the shared advisory policy in dist/advisory.js. Generation receives the resident or patient instruction plus courtesy and pacing from server/advisory-prompts.mjs. The 40-word lead is a target. Time readers separately against the 15-second goal. A phrase filter catches some disrespectful completions. Neither a prompt nor a phrase list guarantees tone.
- Medical relevance, safety, symptom graph coverage and the citation review remain primary. Cited retrieval breaks ties by audience. Suggested articles also score readability and education signals. Buddy ranks blocks within each deck, keeps citations attached and adds a small English glossary to general summaries only. No new guideline corpus is ingested. Local teams must approve protocol versions and resolve disagreements.
- The explainer uses existing cited generation. Sections without matching evidence defer to the care team. Source excerpts can still contain technical terms. Check acronym expansion, grouping and readability with patients. Verified clinicians can create a draft from each supported clinical deck. Printing is for review. Never distribute unreviewed output or use a draft to document consent.
- Scores are local point sums. Select component points using the linked criteria. No auto-extraction, patient risk interpretation or treatment direction. Faculty must check definitions, variants and boundaries against [Wells PE](https://www.nice.org.uk/guidance/ng158/chapter/recommendations), [HEART](https://pmc.ncbi.nlm.nih.gov/articles/PMC6005932/), [CURB-65](https://www.nice.org.uk/guidance/ng250/chapter/recommendations) and [original SOFA](https://www.merckmanuals.com/professional/multimedia/table/sequential-organ-failure-assessment-sofa-score) before use.

## Pilot counters and governance

The browser classifies submissions locally. The Worker independently infers pacing before generation. A separate authenticated POST to /api/me/advisory sends six fields only. Supabase verifies identity for access. The Worker projects allowed enums to integers and uses ctx.waitUntil for an atomic D1 batch. No transcript, IP, user ID, session ID, prompt hash or provider response belongs in this table. Timestamps are server receipt hours in IST. Morning is 06–09, OPD 10–16, evening 17–21 and night 22–05. These labels describe clock times only.

| Dashboard signal | How to read it |
| --- | --- |
| Ward lookup mean | Total client elapsed milliseconds divided by reported ward submissions, capped at 180 seconds per report. Includes failures and stops. Validate successful time to first answer separately. |
| Education drafts | Generated drafts reported by verified accounts. Count actual delivery, counseling time and understanding separately. |
| Guideline activity | Keyword requests and confirmed protocol checklists are separate counts. Audit guideline concordance through independent chart review under local governance. |
| Identifier screen | Pass percentage equals lookups divided by lookups plus blocked submissions. Some invalid terms also fail. Independently test false negatives with seeded identifiers. Report confirmed escapes separately. |
| Trends | Intent, estimated tone, weekday and time band. Groups under five are hidden in trends. Tone is a text heuristic and must never be used to evaluate staff or infer mental health. |

Events are best effort and client-reported. Direct API calls, disconnects, retries and local shortcuts can cause discrepancies. Counts are unsuitable for individual audit or billing. The dashboard filters to 30 days. Writes prune expired rows. Schedule independent deletion when idle and purge at pilot close. A dedicated Worker and D1 database per hospital are required for isolation in this design.

## Staging checklist

1. Work from healthbrowse. Run npm ci, npm run build, npm test and npm run staging:check. Review drizzle/0010_advisory.sql against an isolated preview database. Never point the test at production.
2. On an isolated staging Worker set HOSPITAL_PILOT=true, HOSPITAL_NAME to the approved public display name and PILOT_REVIEWERS to comma-separated approved Supabase user UUIDs. Leave the pilot off on shared deployments. Only the public name and enabled flag enter client configuration.
3. Check anonymous, general, learner, verified, revoked and reviewer access. Confirm blocked submissions make no inference call. Inspect traffic, local storage, print preview, model fallbacks, mobile layout and emergency handling. Verify that history, bookmarks, transcript restoration and imaging are unavailable in pilot mode. Check that unrelated account and authentication features still work.
4. The filter rejects detected identifiers on client and edge. Free text can still carry indirect identifiers or unlabeled names. Review URL logs, tracing, backups, third-party retrieval, model retention, account records, exports and printing with privacy staff. Obtain hospital security and legal review, including applicable DPDP and HIPAA obligations, before considering real data. This implementation makes no compliance certification. See [HHS de-identification guidance](https://www.hhs.gov/hipaa/for-professionals/special-topics/de-identification/index.html).
5. To stop the pilot, restrict access first, clear active sessions, disable the flag and purge pilot counters under the approved policy. Disabling restores ordinary history behavior. Keep the environment isolated.
