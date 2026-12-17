import {graphRetrievalEnabled} from './evidence-graph.mjs';

// Runtime selection is deliberately narrower than the offline evaluation API.
// Unknown values roll back to the original policy; production cannot opt in.
export function evidenceRankingStrategy(env = {}) {
 return graphRetrievalEnabled(env) && env.EVIDENCE_RANKING_STRATEGY === 'weighted-v2'
  ? 'weighted-v2' : 'dijkstra-v1';
}

export function evidenceAssessmentEnabled(env = {}) {
 return evidenceRankingStrategy(env) === 'weighted-v2';
}
