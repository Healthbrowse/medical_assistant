import {symptomConcepts} from '../dist/symptom-concepts.js';
import {inspectQuery} from '../dist/clinical-engine.js';

export const evidenceGraphVersion = 'symptom-dijkstra-v1';
export const evidenceRankingVersion = 'symptom-ranking-v2';
export const evidenceRankingWeights = Object.freeze({
  primaryTerm:10,alternateTerm:15,textMention:20,headingMention:50,abstract:20,
  intentMiss:30,contextMiss:8,coverageMiss:12
});
export const evidenceRankingStrategies = Object.freeze(['dijkstra-v1','direct-v1','weighted-v2']);
const pilotBranches = new Set(['staging','feat/staging-evidence-graph-20261207']);
const limits = {nodes:256,edges:2048,settled:256,sourceScan:192,sourceCandidates:72};

export function graphRetrievalEnabled(env = {}) {
  if (env.EVIDENCE_GRAPH_ENABLED !== 'true') return false;
  if (env.HEALTHBROWSE_ENV === 'staging') return true;
  const branch = typeof HEALTHBROWSE_BUILD_BRANCH === 'undefined' ? '' : HEALTHBROWSE_BUILD_BRANCH;
  return env.HEALTHBROWSE_ENV === 'preview' && pilotBranches.has(branch);
}

const before = (a,b) => a.cost < b.cost || (a.cost === b.cost && a.node < b.node);
class Queue {
  rows = [];
  push(row) {
    let index = this.rows.push(row)-1;
    while (index > 0) {
      const parent = (index-1)>>1;
      if (!before(row,this.rows[parent])) break;
      this.rows[index] = this.rows[parent];index = parent;
    }
    this.rows[index] = row;
  }
  pop() {
    const first = this.rows[0],last = this.rows.pop();
    if (!this.rows.length) return first;
    let index = 0;
    while (index*2+1 < this.rows.length) {
      let child = index*2+1;
      if (child+1 < this.rows.length && before(this.rows[child+1],this.rows[child])) child++;
      if (!before(this.rows[child],last)) break;
      this.rows[index] = this.rows[child];index = child;
    }
    this.rows[index] = last;
    return first;
  }
}

function integerLimit(value,fallback,ceiling) {
  if (value === undefined) return fallback;
  if (!Number.isInteger(value) || value < 1 || value > ceiling) throw new RangeError('Invalid graph budget');
  return value;
}

// Costs are retrieval distances, not probability or clinical confidence. All
// returned distances have been settled, including when a budget ends the run.
export function boundedDijkstra(graph,start,options = {}) {
  const maxNodes = integerLimit(options.maxNodes,limits.nodes,limits.nodes);
  const maxEdges = integerLimit(options.maxEdges,limits.edges,limits.edges);
  const maxSettled = integerLimit(options.maxSettled,limits.settled,limits.settled);
  const maxCost = options.maxCost ?? Infinity;
  if (typeof maxCost !== 'number' || Number.isNaN(maxCost) || maxCost < 0) throw new RangeError('Invalid graph cost budget');
  if (!Array.isArray(graph?.nodes) || !Array.isArray(graph?.edges)) throw new TypeError('Expected a graph');
  if (graph.nodes.length > maxNodes || graph.edges.length > maxEdges) throw new RangeError('Graph exceeds its budget');
  const nodes = new Set(graph.nodes);
  if (nodes.size !== graph.nodes.length || [...nodes].some(node => typeof node !== 'string' || !node || node.length > 128))
    throw new TypeError('Graph node IDs must be distinct bounded strings');
  if (!nodes.has(start)) throw new RangeError('Unknown graph start');
  const adjacency = new Map([...nodes].map(node => [node,[]]));
  for (const edge of graph.edges) {
    if (!nodes.has(edge?.from) || !nodes.has(edge?.to) || !Number.isFinite(edge.cost) || edge.cost < 0)
      throw new TypeError('Graph edges require existing nodes and finite nonnegative costs');
    adjacency.get(edge.from).push({node:edge.to,cost:edge.cost});
  }
  for (const edges of adjacency.values()) edges.sort((a,b) => a.node.localeCompare(b.node) || a.cost-b.cost);
  const queue = new Queue(),tentative = new Map([[start,0]]),predecessor = new Map();
  const distances = new Map(),paths = new Map();
  let truncated = false,cutoffReached = false;
  queue.push({node:start,cost:0});
  while (queue.rows.length) {
    const current = queue.pop();
    if (distances.has(current.node) || current.cost !== tentative.get(current.node)) continue;
    if (distances.size >= maxSettled) {truncated = true;break;}
    distances.set(current.node,current.cost);
    const path = [current.node];
    while (predecessor.has(path[0])) path.unshift(predecessor.get(path[0]));
    paths.set(current.node,path);
    for (const edge of adjacency.get(current.node)) {
      if (distances.has(edge.node)) continue;
      const cost = current.cost+edge.cost;
      if (!Number.isFinite(cost) || cost > maxCost) {cutoffReached = true;continue;}
      if (cost >= (tentative.get(edge.node) ?? Infinity)) continue;
      tentative.set(edge.node,cost);predecessor.set(edge.node,current.node);
      queue.push({node:edge.node,cost});
    }
  }
  return {distances,paths,truncated,cutoffReached,settledCount:distances.size};
}

const normal = value => String(value || '').normalize('NFKC').toLowerCase().replace(/[^a-z]+/g,' ').trim();
const contains = (text,term) => (' '+text+' ').includes(' '+normal(term)+' ');

// These fixed patterns measure topical alignment only. They do not establish
// entailment, a diagnosis, severity, or whether a treatment applies to a person.
const intentPatterns = [
  {id:'seek-care',ask:/\b(?:when (?:should|do|must) (?:i|we|someone) (?:see|visit|seek|call|worry)|when to (?:see|visit|seek|call)|should i (?:see|visit|seek|call)|contact (?:a |my |your |the )?(?:doctor|clinician|health ?care provider)|seek (?:care|help)|see a doctor|medical assessment|what should i do)\b/,
    source:/\b(?:seek|medical (?:help|care|attention|assessment)|(?:see|contact) (?:a |your |the )?(?:doctor|clinician|health ?care provider)|call|emergency|assessment|consult)\b/},
  {id:'treatment',ask:/\b(?:treat\w*|therap\w*|medicines?|medications?|reliev\w*|ease|manage\w*|what can i (?:do|use|take)|what can help|what should i use)\b/,
    source:/\b(?:treat\w*|therap\w*|medicines?|medications?|reliev\w*|ease|manage\w*|moisturis\w*|moisturiz\w*|cool|avoid)\b/},
  {id:'causes',ask:/\b(?:caus\w*|why|trigger\w*|etiolog\w*)\b/,
    source:/\b(?:caus\w*|trigger\w*|due to|because|result\w* from|reaction\w*|allerg\w*|irritat\w*|inflamm\w*)\b/},
  {id:'tests',ask:/\b(?:diagnos\w*|tests?|testing|examin\w*|investigat\w*)\b/,
    source:/\b(?:diagnos\w*|tests?|testing|examin\w*|investigat\w*|assessment|history)\b/},
  {id:'outlook',ask:/\b(?:how long|duration|outlook|prognos\w*|recover\w*|follow up|timeline|go away|what can i expect)\b/,
    source:/\b(?:duration|last\w*|outlook|prognos\w*|recover\w*|follow up|timeline|persistent|persist\w*|clear\w*|improv\w*|return\w*|resolve\w*|monitor\w*)\b/}
];
const distributionPatterns = [
  /\b(?:whole body|all over|widespread|generali[sz]ed)\b/,
  /\b(?:face|facial)\b/,/\bneck\b/,/\bhands?\b/,/\b(?:feet|foot)\b/,
  /\barms?\b/,/\blegs?\b/,/\b(?:trunk|torso)\b/
];
const weightKeys = Object.keys(evidenceRankingWeights);
function rankingWeights(overrides) {
  if (overrides === undefined) return evidenceRankingWeights;
  if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides) ||
      Object.keys(overrides).some(key => !Object.hasOwn(evidenceRankingWeights,key))) throw new TypeError('Invalid ranking weights');
  const weights = {...evidenceRankingWeights,...overrides};
  if (weightKeys.some(key => !Number.isFinite(weights[key]) || weights[key] < 0 || weights[key] > 1000))
    throw new RangeError('Ranking weights must be finite nonnegative numbers at most 1000');
  return weights;
}
const featureCost = (features,weights) => weightKeys.reduce((sum,key) => sum+features[key]*weights[key],0);
function affirmativeDistribution(question,pattern) {
  // Omit locally negated or excluded sites rather than interpreting a clinical
  // distribution. Keep punctuation for scope boundaries; this is a small public
  // context vocabulary, not a general clinical negation model.
  const text = String(question).normalize('NFKC').toLowerCase();
  for (const match of text.matchAll(new RegExp(pattern.source,'g'))) {
    const before = text.slice(0,match.index).split(/[,.!?;\n]|\b(?:but|however|although)\b/).at(-1);
    const negative = /\b(?:no|not|without|except|excluding|other than)\b([^,.!?;]*)$/.exec(before);
    if (negative && negative[1].trim().split(/\s+/).filter(Boolean).length <= 8) continue;
    const after = text.slice(match.index+match[0].length);
    if (/^\s+(?:(?:is|are|was|were)\s+)?(?:not affected|unaffected|spared|excluded)\b/.test(after)) continue;
    return true;
  }
  return false;
}
function rankingContext(input,concepts) {
  const question = normal(input.question);
  return {concepts,intents:intentPatterns.filter(rule => rule.ask.test(question)),
    contexts:distributionPatterns.filter(pattern => affirmativeDistribution(input.question,pattern))};
}
function sourceMatches(source,concepts,context,weights=evidenceRankingWeights,weighted=false) {
  if (!source || typeof source.text !== 'string' || !source.text.trim() || source.text.length > 12000 || source.historical) return [];
  const text = normal(source.text),heading = normal([source.title,source.heading].filter(Boolean).join(' '));
  const matches = concepts.flatMap(concept => concept.aliases.flatMap((alias,index) => {
    const inText = contains(text,alias),inHeading = contains(heading,alias);
    if (!inText && !inHeading) return [];
    return [{concept:concept.id,alias:index,inText}];
  }));
  const scope = heading+' '+text,covered = new Set(matches.map(match => match.concept));
  const missing = (rules,predicate) => rules.length ? rules.filter(rule => !predicate(rule)).length/rules.length : 0;
  const intentMiss = weighted ? missing(context.intents,rule => rule.source.test(scope)) : 0;
  const contextMiss = weighted ? missing(context.contexts,pattern => pattern.test(scope)) : 0;
  const coverageMiss = weighted ? (concepts.length-covered.size)/concepts.length : 0;
  return matches.map(({concept,alias,inText}) => {
    const features = {primaryTerm:Number(alias===0),alternateTerm:Number(alias!==0),
      textMention:Number(inText),headingMention:Number(!inText),abstract:Number(!!source.abstractOnly),
      intentMiss,contextMiss,coverageMiss};
    // Terminology remains its own graph edge. All remaining penalties apply to
    // the alias -> source edge, so the direct baseline and Dijkstra are comparable.
    const cost = featureCost({...features,primaryTerm:0,alternateTerm:0},weights);
    return {concept,alias,cost,features,baselineCost:(inText?20:50)+(source.abstractOnly?20:0)};
  });
}

// Offline evaluation/training can inspect this exact feature vector. Runtime
// callers must never accept request-supplied weights or treat this cost as a
// probability. The selected vector may change when supplied weights change.
export function rankingFeatures(input,source,{weights:overrides} = {}) {
  const weights = rankingWeights(overrides);
  if (typeof input?.question !== 'string' || input.attachments || input.documentMode || inspectQuery(input.question) !== 'ok')
    return {cost:null,features:null,routes:[]};
  const concepts = symptomConcepts(input.question);
  if (!concepts.length) return {cost:null,features:null,routes:[]};
  const context = rankingContext(input,concepts);
  const routes = sourceMatches(source,concepts,context,weights,true).map(match => ({
    concept:match.concept,alias:match.alias,features:match.features,
    cost:(match.alias===0?weights.primaryTerm:weights.alternateTerm)+match.cost
  })).sort((a,b) => a.cost-b.cost || a.concept.localeCompare(b.concept) || a.alias-b.alias);
  return {cost:routes[0]?.cost??null,features:routes[0]?.features??null,routes};
}

export function rankEvidenceGraph(input,evidence,{maxSources = 12,strategy = 'dijkstra-v1',weights:overrides} = {}) {
  if (!evidence || !Array.isArray(evidence.sources) || evidence.documentMode || input?.attachments ||
      typeof input?.question !== 'string' || inspectQuery(input.question) !== 'ok') return evidence;
  const concepts = symptomConcepts(input.question);
  if (!concepts.length) return evidence;
  if (!evidenceRankingStrategies.includes(strategy)) throw new RangeError('Unknown evidence ranking strategy');
  if (strategy !== 'weighted-v2' && overrides !== undefined) throw new TypeError('Baseline ranking does not accept weight overrides');
  const weights = rankingWeights(overrides),weighted = strategy === 'weighted-v2',context = rankingContext(input,concepts);
  const take = integerLimit(maxSources,12,24);
  const scanned = evidence.sources.slice(0,limits.sourceScan).map((source,index) => ({source,index,matches:sourceMatches(source,concepts,context,weights,weighted)}))
    .filter(row => row.matches.length);
  // Reserve candidates per concept so many cheap itch passages cannot crowd
  // every pigmentation passage out of the bounded graph before pathfinding.
  const candidateIndexes = new Set();
  const perConcept = Math.floor(limits.sourceCandidates/concepts.length);
  for (const concept of concepts) {
    const matching = scanned.filter(row => row.matches.some(match => match.concept === concept.id));
    // Freeze candidate admission to v1 costs so strategy comparisons use the
    // same bounded source pool rather than silently changing the retriever.
    matching.sort((a,b) => Math.min(...a.matches.filter(m => m.concept === concept.id).map(m => m.baselineCost))-
      Math.min(...b.matches.filter(m => m.concept === concept.id).map(m => m.baselineCost)) || a.index-b.index);
    for (const row of matching.slice(0,perConcept)) candidateIndexes.add(row.index);
  }
  const candidates = scanned.filter(row => candidateIndexes.has(row.index));
  const nodes = [],edges = [];
  for (const concept of concepts) {
    const id = 'concept:'+concept.id;nodes.push(id);
    concept.aliases.forEach((alias,index) => {
      const aliasId = 'alias:'+concept.id+':'+index;nodes.push(aliasId);
      edges.push({from:id,to:aliasId,cost:index===0?weights.primaryTerm:weights.alternateTerm,type:'terminology'});
    });
  }
  for (const row of candidates) {
    const id = 'source:'+row.index;nodes.push(id);
    for (const match of row.matches) edges.push({from:'alias:'+match.concept+':'+match.alias,to:id,cost:match.cost,type:'mentions'});
  }
  const graph = {nodes,edges};
  const searches = strategy === 'direct-v1' ? null : new Map(concepts.map(concept => [concept.id,boundedDijkstra(graph,'concept:'+concept.id)]));
  const routes = row => concepts.flatMap(concept => {
    if (!searches) {
      const matches = row.matches.filter(match => match.concept === concept.id).map(match => ({...match,
        total:(match.alias===0?weights.primaryTerm:weights.alternateTerm)+match.cost}));
      matches.sort((a,b) => a.total-b.total || (a.alias===0?weights.primaryTerm:weights.alternateTerm)-
        (b.alias===0?weights.primaryTerm:weights.alternateTerm) || String(a.alias).localeCompare(String(b.alias)));
      const match = matches[0];
      return match ? [{concept:concept.id,sourceIndex:row.index,cost:match.total,
        path:['concept:'+concept.id,'alias:'+concept.id+':'+match.alias,'source:'+row.index]}] : [];
    }
    const result = searches.get(concept.id),id = 'source:'+row.index,cost = result.distances.get(id);
    return cost === undefined ? [] : [{concept:concept.id,sourceIndex:row.index,cost,path:result.paths.get(id)}];
  });
  const ranked = candidates.map(row => ({...row,routes:routes(row)})).filter(row => row.routes.length);
  const minimum = row => Math.min(...row.routes.map(route => route.cost));
  ranked.sort((a,b) => minimum(a)-minimum(b) || b.routes.length-a.routes.length || a.index-b.index);
  const selected = [],chosen = new Set();
  const add = row => {if (row && !chosen.has(row.index) && selected.length < take) {selected.push(row);chosen.add(row.index);}};
  // Each concept gets a reachable passage before optional additional passages.
  // A multi-source shortest path alone would cover only the nearest concept.
  for (const concept of concepts) {
    if (selected.some(row => row.routes.some(route => route.concept === concept.id))) continue;
    add(ranked.filter(row => row.routes.some(route => route.concept === concept.id)).sort((a,b) =>
      a.routes.find(route => route.concept === concept.id).cost-b.routes.find(route => route.concept === concept.id).cost || a.index-b.index)[0]);
  }
  for (const row of ranked) add(row);
  const covered = concepts.filter(concept => selected.some(row => row.routes.some(route => route.concept === concept.id))).map(concept => concept.id);
  return {...evidence,sources:selected.map(({source,routes}) => ({...source,graphConcepts:routes.map(route => route.concept),graphCost:Math.min(...routes.map(route => route.cost))})),
    graph:{version:evidenceGraphVersion,strategy,algorithm:strategy==='direct-v1'?'direct-min-cost':'dijkstra',concepts:concepts.map(({id,label}) => ({id,label})),
      covered,uncovered:concepts.filter(concept => !covered.includes(concept.id)).map(concept => concept.id),
      paths:selected.flatMap(row => row.routes),nodeCount:nodes.length,edgeCount:edges.length,
      candidateCount:candidates.length,selectedCount:selected.length,
      truncated:evidence.sources.length>limits.sourceScan || scanned.length>candidates.length,
      ranking:{version:evidenceRankingVersion,strategy,weightOrigin:overrides===undefined?'manual-heuristic':'experimental-override',
        weights:{...weights},features:weighted?['intentMiss','contextMiss','coverageMiss']:[],
        intentLabels:weighted?context.intents.map(rule=>rule.id):[],
        trained:false,calibrated:false},
      costMeaning:'Retrieval distance only; not diagnostic probability or clinical confidence.'}};
}
