import { Fact } from '../types';
import { expandRailwayAcronyms, isCodeLikeQuery } from './railwayAcronyms';
import { deleteVectorsByIds, getVectorsByIds, putVectors, StoredVector } from './vectorDb';

export const EMBED_VERSION = 'bge-small-v1.5-cls-v3';

export type SemanticStatus = 'idle' | 'loading-model' | 'indexing' | 'ready' | 'error';

export interface SemanticProgress {
  status: SemanticStatus;
  message: string;
  progress?: number; // 0..100
  embeddedCount: number;
  device?: 'webgpu' | 'wasm';
}

let worker: Worker | null = null;
let nextRequestId = 1;
let activeDevice: 'webgpu' | 'wasm' = 'wasm';
let currentProgressHandler: ((info: SemanticProgress) => void) | null = null;
const pendingRequests = new Map<
  number,
  {
    resolve: (value: unknown) => void;
    reject: (reason?: unknown) => void;
  }
>();

const embeddingCache = new Map<string, StoredVector>();

function factSignature(fact: Fact): string {
  const aliasesKey = (fact.aliases || []).join(',');
  return `${EMBED_VERSION}|${fact.updated_at}|${fact.attribute}|${aliasesKey}|${(fact.context_note || '').slice(0, 120)}`;
}

/**
 * Rich, boilerplate-free embedding text per fact for BGE v1.5 retrieval:
 * omits repetitive fields (`entity`, `source_ref`, `MSOP 2018`) that pull vectors
 * together, and appends expanded Railway acronyms silently.
 */
function factToEmbeddingText(fact: Fact): string {
  const parts: string[] = [];
  if (fact.attribute) parts.push(fact.attribute.trim());
  if (fact.aliases && fact.aliases.length > 0) {
    parts.push(fact.aliases.join(', '));
  }
  if (fact.context_note) {
    parts.push(fact.context_note.trim().slice(0, 500));
  }
  const base = parts.join('. ');
  return expandRailwayAcronyms(base);
}

function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  const len = Math.min(a.length, b.length);
  let dot = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
  }
  return dot; // Both vectors are L2-normalized
}

function getWorker(): Worker {
  if (worker) return worker;

  worker = new Worker(new URL('../workers/semantic.worker.ts', import.meta.url), {
    type: 'module',
  });

  worker.onmessage = (event: MessageEvent<Record<string, unknown>>) => {
    const msg = event.data;
    const type = String(msg.type || '');

    if (type === 'progress') {
      currentProgressHandler?.({
        status: 'loading-model',
        message: `Loading ${String(msg.file || 'bge-small-en-v1.5')}…`,
        progress: typeof msg.progress === 'number' ? msg.progress : 0,
        embeddedCount: embeddingCache.size,
      });
      return;
    }

    const requestId = Number(msg.requestId);
    const pending = pendingRequests.get(requestId);
    if (!pending) return;
    pendingRequests.delete(requestId);

    if (type === 'error') {
      pending.reject(new Error(String(msg.message || 'Semantic worker error')));
      return;
    }

    if (msg.device === 'webgpu' || msg.device === 'wasm') {
      activeDevice = msg.device;
    }
    pending.resolve(msg);
  };

  worker.onerror = (err) => {
    const error = new Error(err.message || 'Semantic worker crashed');
    for (const [, p] of pendingRequests) {
      p.reject(error);
    }
    pendingRequests.clear();
  };

  return worker;
}

function callWorker<T>(payload: Record<string, unknown>): Promise<T> {
  const w = getWorker();
  const requestId = nextRequestId++;
  return new Promise<T>((resolve, reject) => {
    pendingRequests.set(requestId, {
      resolve: resolve as (v: unknown) => void,
      reject,
    });
    w.postMessage({ ...payload, requestId });
  });
}

export function getCachedEmbeddingCount(loadedFactIds?: Set<string>): number {
  if (!loadedFactIds) return embeddingCache.size;
  let count = 0;
  for (const id of loadedFactIds) {
    if (embeddingCache.has(id)) count += 1;
  }
  return count;
}

export function getActiveSemanticDevice(): 'webgpu' | 'wasm' {
  return activeDevice;
}

/**
 * Hydrates cached vectors from IndexedDB first, then embeds only missing/updated
 * facts inside the Web Worker (`Xenova/bge-small-en-v1.5`, WebGPU → WASM fallback)
 * and persists new vectors back to IndexedDB.
 */
export async function indexFactsSemantically(
  facts: Fact[],
  onProgress?: (info: SemanticProgress) => void
): Promise<number> {
  currentProgressHandler = onProgress ?? null;
  const factIds = facts.map((f) => f.id);
  const idSet = new Set(factIds);

  // 1. Hydrate from IndexedDB for instant startup without recomputing
  const missingFromRam = factIds.filter((id) => !embeddingCache.has(id));
  if (missingFromRam.length > 0) {
    const stored = await getVectorsByIds(missingFromRam);
    for (const [id, vec] of stored.entries()) {
      embeddingCache.set(id, vec);
    }
  }

  // 2. Find facts with missing, stale, or older-version signatures
  const pending = facts.filter((f) => {
    const cached = embeddingCache.get(f.id);
    return !cached || cached.version !== EMBED_VERSION || cached.sig !== factSignature(f);
  });

  if (pending.length === 0) {
    const total = getCachedEmbeddingCount(idSet);
    onProgress?.({
      status: 'ready',
      message: `Semantic ready (${total} facts cached · ${activeDevice.toUpperCase()})`,
      progress: 100,
      embeddedCount: total,
      device: activeDevice,
    });
    return total;
  }

  // 3. Ensure Web Worker model is loaded (cached in Browser Cache Storage)
  onProgress?.({
    status: 'loading-model',
    message: 'Loading Xenova/bge-small-en-v1.5 (~33 MB, cached after first load)...',
    progress: 0,
    embeddedCount: getCachedEmbeddingCount(idSet),
  });

  await callWorker<{ device: 'webgpu' | 'wasm' }>({ type: 'init' });

  // 4. Compute embeddings in batches on the Worker and save to IndexedDB
  const batchSize = 16;
  for (let i = 0; i < pending.length; i += batchSize) {
    const batch = pending.slice(i, i + batchSize);
    const texts = batch.map(factToEmbeddingText);

    const res = await callWorker<{ vectors: ArrayBuffer[]; device: 'webgpu' | 'wasm' }>({
      type: 'embed-batch',
      texts,
    });

    const toStore: StoredVector[] = [];
    for (let j = 0; j < batch.length; j++) {
      const f = batch[j];
      const vec = new Float32Array(res.vectors[j]);
      const entry: StoredVector = {
        id: f.id,
        sig: factSignature(f),
        version: EMBED_VERSION,
        vec,
      };
      embeddingCache.set(f.id, entry);
      toStore.push(entry);
    }
    await putVectors(toStore);

    const done = Math.min(i + batch.length, pending.length);
    onProgress?.({
      status: 'indexing',
      message: `Embedding facts (${done}/${pending.length}) via ${activeDevice.toUpperCase()}...`,
      progress: Math.round((done / pending.length) * 100),
      embeddedCount: getCachedEmbeddingCount(idSet),
      device: activeDevice,
    });
  }

  const totalLoaded = getCachedEmbeddingCount(idSet);
  onProgress?.({
    status: 'ready',
    message: `Semantic ready (${totalLoaded} facts · ${activeDevice.toUpperCase()})`,
    progress: 100,
    embeddedCount: totalLoaded,
    device: activeDevice,
  });
  return totalLoaded;
}

/**
 * Scores `facts` by cosine similarity against `query` using the Web Worker.
 */
export async function semanticScoreFacts(
  query: string,
  facts: Fact[]
): Promise<Map<string, number>> {
  const trimmed = query.trim();
  const scores = new Map<string, number>();
  if (!trimmed || facts.length === 0) return scores;

  const expandedQuery = expandRailwayAcronyms(trimmed);
  const res = await callWorker<{ vector: ArrayBuffer; device: 'webgpu' | 'wasm' }>({
    type: 'embed-query',
    query: expandedQuery,
  });
  const qVec = new Float32Array(res.vector);

  for (const fact of facts) {
    const cached = embeddingCache.get(fact.id);
    if (!cached) continue;
    scores.set(fact.id, cosineSimilarity(qVec, cached.vec));
  }
  return scores;
}

/**
 * Reciprocal Rank Fusion (RRF):
 * Merges 0 ms MiniSearch keyword/alias rankings with semantic cosine-similarity rankings.
 * Keyword matches receive higher weight (1.6 vs 1.0) so exact railway codes (PH-53, Item 39(B), PCMD)
 * stay pinned at the top while natural-language queries surface strong semantic hits.
 */
export function mergeHybridRRF(
  keywordResults: Fact[],
  semanticCandidates: Fact[],
  semanticScores: Map<string, number>,
  semanticThreshold: number,
  query = ''
): Fact[] {
  // Route short or Railway code queries (PH-53, Item 39, PCMD) strictly keyword-first
  if (query && isCodeLikeQuery(query) && keywordResults.length > 0) {
    return keywordResults;
  }

  const K = 20;
  const KEYWORD_WEIGHT = 1.6;
  const SEMANTIC_WEIGHT = 1.0;

  const byId = new Map<string, Fact>();
  const rrfScores = new Map<string, number>();

  keywordResults.forEach((f, idx) => {
    byId.set(f.id, f);
    rrfScores.set(f.id, (rrfScores.get(f.id) ?? 0) + KEYWORD_WEIGHT / (K + idx + 1));
  });

  const rankedSemantic = semanticCandidates
    .filter((f) => (semanticScores.get(f.id) ?? 0) >= semanticThreshold)
    .sort((a, b) => (semanticScores.get(b.id) ?? 0) - (semanticScores.get(a.id) ?? 0));

  rankedSemantic.forEach((f, idx) => {
    byId.set(f.id, f);
    rrfScores.set(f.id, (rrfScores.get(f.id) ?? 0) + SEMANTIC_WEIGHT / (K + idx + 1));
  });

  return Array.from(byId.values()).sort(
    (a, b) => (rrfScores.get(b.id) ?? 0) - (rrfScores.get(a.id) ?? 0)
  );
}

/**
 * Finds the Top N most similar facts to `anchorFact`:
 * uses cached `bge-small-en-v1.5` cosine similarity when available, and falls back
 * smoothly to instant 0 ms token overlap so manual linking always suggests matches.
 */
export function findTopSimilarFacts(
  anchorFact: Fact,
  allFacts: Fact[],
  limit = 5
): Array<{ fact: Fact; score: number; method: 'semantic' | 'token' }> {
  const candidates = allFacts.filter((f) => f.id !== anchorFact.id);
  if (candidates.length === 0) return [];

  const anchorVec = embeddingCache.get(anchorFact.id)?.vec;
  if (anchorVec) {
    const semScored = candidates
      .map((f) => {
        const vec = embeddingCache.get(f.id)?.vec;
        return vec ? { fact: f, score: cosineSimilarity(anchorVec, vec), method: 'semantic' as const } : null;
      })
      .filter((x): x is { fact: Fact; score: number; method: 'semantic' } => x !== null)
      .sort((a, b) => b.score - a.score);

    if (semScored.length > 0) {
      return semScored.slice(0, limit);
    }
  }

  // Instant 0 ms token overlap fallback when semantic embeddings aren't loaded yet
  const tokenize = (f: Fact) =>
    new Set(
      `${f.entity} ${f.attribute} ${(f.aliases || []).join(' ')}`
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((t) => t.length >= 2)
    );
  const anchorTokens = tokenize(anchorFact);
  if (anchorTokens.size === 0) return candidates.slice(0, limit).map((fact) => ({ fact, score: 0, method: 'token' }));

  return candidates
    .map((fact) => {
      const otherTokens = tokenize(fact);
      let overlap = 0;
      for (const tok of anchorTokens) {
        if (otherTokens.has(tok)) overlap += 1;
      }
      const denom = Math.max(1, Math.min(anchorTokens.size, otherTokens.size));
      return { fact, score: overlap / denom, method: 'token' as const };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

/**
 * Removes cached RAM embeddings for unloaded docs (IndexedDB keeps them for instant reload).
 */
export function pruneEmbeddingsToFacts(activeFactIds: Set<string>): number {
  for (const id of Array.from(embeddingCache.keys())) {
    if (!activeFactIds.has(id)) {
      embeddingCache.delete(id);
    }
  }
  return embeddingCache.size;
}

/**
 * Permanently removes deleted fact vectors from RAM and IndexedDB.
 */
export function deleteFactEmbeddings(ids: string[]): void {
  for (const id of ids) {
    embeddingCache.delete(id);
  }
  void deleteVectorsByIds(ids);
}

/**
 * Selectively invalidates cached embeddings ONLY for facts that contain one
 * of the newly added or updated acronym codes (avoiding a full re-index).
 */
export function invalidateEmbeddingsForAcronyms(
  changedCodes: string[],
  facts: Fact[]
): number {
  if (changedCodes.length === 0 || facts.length === 0) return 0;

  const patterns = changedCodes.map((raw) => {
    const escaped = raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`\\b${escaped}\\b`, 'i');
  });

  const impactedIds: string[] = [];
  for (const f of facts) {
    const haystack = `${f.attribute} ${(f.aliases || []).join(' ')} ${f.context_note || ''}`;
    if (patterns.some((re) => re.test(haystack))) {
      impactedIds.push(f.id);
    }
  }

  if (impactedIds.length > 0) {
    deleteFactEmbeddings(impactedIds);
  }
  return impactedIds.length;
}
