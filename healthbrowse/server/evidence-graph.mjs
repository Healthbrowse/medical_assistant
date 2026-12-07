import {symptomConcepts} from '../dist/symptom-concepts.js';
import {inspectQuery} from '../dist/clinical-engine.js';

export const evidenceGraphVersion = 'symptom-dijkstra-v1';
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

function sourceMatches(source,concepts) {
  if (!source || typeof source.text !== 'string' || !source.text.trim() || source.text.length > 12000 || source.historical) return [];
  const text = normal(source.text),heading = normal([source.title,source.heading].filter(Boolean).join(' '));
  return concepts.flatMap(concept => concept.aliases.flatMap((alias,index) => {
    const inText = contains(text,alias),inHeading = contains(heading,alias);
    if (!inText && !inHeading) return [];
    // A heading-only mention and abstract-only material are less direct routes.
    // This heuristic does not assess factual correctness or replace source checks.
    return [{concept:concept.id,alias:index,cost:(inText?20:50)+(source.abstractOnly?20:0)}];
  }));
}

export function rankEvidenceGraph(input,evidence,{maxSources = 12} = {}) {
  if (!evidence || !Array.isArray(evidence.sources) || evidence.documentMode || input?.attachments ||
      typeof input?.question !== 'string' || inspectQuery(input.question) !== 'ok') return evidence;
  const concepts = symptomConcepts(input.question);
  if (!concepts.length) return evidence;
  const take = integerLimit(maxSources,12,24);
  const scanned = evidence.sources.slice(0,limits.sourceScan).map((source,index) => ({source,index,matches:sourceMatches(source,concepts)}))
    .filter(row => row.matches.length);
  // Reserve candidates per concept so many cheap itch passages cannot crowd
  // every pigmentation passage out of the bounded graph before pathfinding.
  const candidateIndexes = new Set();
  const perConcept = Math.floor(limits.sourceCandidates/concepts.length);
  for (const concept of concepts) {
    const matching = scanned.filter(row => row.matches.some(match => match.concept === concept.id));
    matching.sort((a,b) => Math.min(...a.matches.filter(m => m.concept === concept.id).map(m => m.cost))-
      Math.min(...b.matches.filter(m => m.concept === concept.id).map(m => m.cost)) || a.index-b.index);
    for (const row of matching.slice(0,perConcept)) candidateIndexes.add(row.index);
  }
  const candidates = scanned.filter(row => candidateIndexes.has(row.index));
  const nodes = [],edges = [];
  for (const concept of concepts) {
    const id = 'concept:'+concept.id;nodes.push(id);
    concept.aliases.forEach((alias,index) => {
      const aliasId = 'alias:'+concept.id+':'+index;nodes.push(aliasId);
      edges.push({from:id,to:aliasId,cost:index===0?10:15,type:'terminology'});
    });
  }
  for (const row of candidates) {
    const id = 'source:'+row.index;nodes.push(id);
    for (const match of row.matches) edges.push({from:'alias:'+match.concept+':'+match.alias,to:id,cost:match.cost,type:'mentions'});
  }
  const graph = {nodes,edges};
  const searches = new Map(concepts.map(concept => [concept.id,boundedDijkstra(graph,'concept:'+concept.id)]));
  const routes = row => concepts.flatMap(concept => {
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
    graph:{version:evidenceGraphVersion,algorithm:'dijkstra',concepts:concepts.map(({id,label}) => ({id,label})),
      covered,uncovered:concepts.filter(concept => !covered.includes(concept.id)).map(concept => concept.id),
      paths:selected.flatMap(row => row.routes),nodeCount:nodes.length,edgeCount:edges.length,
      candidateCount:candidates.length,selectedCount:selected.length,
      truncated:evidence.sources.length>limits.sourceScan || scanned.length>candidates.length,
      costMeaning:'Retrieval distance only; not diagnostic probability or clinical confidence.'}};
}
