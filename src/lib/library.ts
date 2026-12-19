import { Doc, Fact, Folder } from '../types';
import { SAMPLE_FACTS } from '../data/sampleFacts';

const LOCAL_LEGACY_FACTS_KEY = 'fact_store_local_facts_v1';
const LOCAL_FOLDERS_KEY = 'fact_store_folders_v1';
const LOCAL_DOCS_KEY = 'fact_store_docs_v1';
const SELECTED_DOCS_KEY = 'fact_store_selected_docs_v1';
const DOC_SHARD_PREFIX = 'fact_store_doc_facts_v1:';
const MIGRATED_FLAG_KEY = 'fact_store_library_migrated_v1';

export interface LocalLibraryState {
  folders: Folder[];
  docs: Doc[];
  selectedDocIds: string[];
}

function safeReadJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function safeWriteJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore quota/storage errors
  }
}

export function loadLocalFolders(): Folder[] {
  const data = safeReadJson<Folder[]>(LOCAL_FOLDERS_KEY);
  return Array.isArray(data) ? data : [];
}

export function saveLocalFolders(folders: Folder[]): void {
  safeWriteJson(LOCAL_FOLDERS_KEY, folders);
}

export function loadLocalDocs(): Doc[] {
  const data = safeReadJson<Doc[]>(LOCAL_DOCS_KEY);
  return Array.isArray(data) ? data : [];
}

export function saveLocalDocs(docs: Doc[]): void {
  safeWriteJson(LOCAL_DOCS_KEY, docs);
}

export function loadSelectedDocIds(): string[] | null {
  const data = safeReadJson<string[]>(SELECTED_DOCS_KEY);
  return Array.isArray(data) ? data : null;
}

export function saveSelectedDocIds(ids: string[]): void {
  safeWriteJson(SELECTED_DOCS_KEY, Array.from(new Set(ids)));
}

export function loadLocalFactsForDoc(docId: string): Fact[] {
  const data = safeReadJson<Fact[]>(`${DOC_SHARD_PREFIX}${docId}`);
  return Array.isArray(data) ? data : [];
}

export function saveLocalFactsForDoc(docId: string, facts: Fact[]): void {
  safeWriteJson(`${DOC_SHARD_PREFIX}${docId}`, facts);
}

export function deleteLocalFactsForDoc(docId: string): void {
  try {
    localStorage.removeItem(`${DOC_SHARD_PREFIX}${docId}`);
  } catch {
    // ignore
  }
}

/**
 * Loads ONLY the selected doc shards from localStorage into RAM.
 * Unselected docs remain on disk and are never parsed into MiniSearch.
 */
export function loadLocalFactsForSelectedDocs(docIds: string[]): Fact[] {
  const combined: Fact[] = [];
  for (const docId of docIds) {
    const shard = loadLocalFactsForDoc(docId);
    for (const f of shard) {
      combined.push(f);
    }
  }
  return combined.sort(
    (a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
  );
}

/**
 * Groups an array of facts by `entity` into Docs inside Unfiled (`folder_id: null`),
 * writing each doc's facts into its own shard so local mode supports true lazy loading.
 */
export function migrateFactsIntoEntityDocs(facts: Fact[]): LocalLibraryState {
  const now = new Date().toISOString();
  const existingFolders = loadLocalFolders();
  const existingDocs = loadLocalDocs();

  const docsByKey = new Map<string, Doc>();
  for (const d of existingDocs) {
    docsByKey.set(`${d.folder_id ?? 'null'}::${d.name.toLowerCase()}`, d);
  }

  const buckets = new Map<string, Fact[]>();
  const newDocs: Doc[] = [...existingDocs];

  for (const f of facts) {
    const docName = (f.entity || 'General').trim() || 'General';
    const key = `null::${docName.toLowerCase()}`;
    let doc = docsByKey.get(key);
    if (!doc) {
      doc = {
        id: crypto.randomUUID(),
        name: docName,
        folder_id: null,
        fact_count: 0,
        created_at: now,
      };
      docsByKey.set(key, doc);
      newDocs.push(doc);
    }
    const list = buckets.get(doc.id) ?? [];
    list.push({ ...f, doc_id: doc.id });
    buckets.set(doc.id, list);
  }

  for (const [docId, docFacts] of buckets.entries()) {
    const prevShard = loadLocalFactsForDoc(docId);
    const seenIds = new Set(prevShard.map((x) => x.id));
    const merged = [...docFacts.filter((x) => !seenIds.has(x.id)), ...prevShard];
    saveLocalFactsForDoc(docId, merged);
  }

  const docsWithCounts = newDocs.map((d) => {
    const shard = loadLocalFactsForDoc(d.id);
    return {
      ...d,
      fact_count: shard.filter((f) => f.status === 'active').length,
    };
  });

  const selectedDocIds = docsWithCounts.map((d) => d.id);
  saveLocalFolders(existingFolders);
  saveLocalDocs(docsWithCounts);
  saveSelectedDocIds(selectedDocIds);
  try {
    localStorage.setItem(MIGRATED_FLAG_KEY, '1');
  } catch {
    // ignore
  }

  return { folders: existingFolders, docs: docsWithCounts, selectedDocIds };
}

/**
 * Loads local folders, docs, and selected doc IDs, running a one-time migration
 * from legacy flat `fact_store_local_facts_v1` (or `SAMPLE_FACTS`) if needed.
 */
export function loadOrInitLocalLibrary(): LocalLibraryState {
  const alreadyMigrated = (() => {
    try {
      return localStorage.getItem(MIGRATED_FLAG_KEY) === '1';
    } catch {
      return false;
    }
  })();

  const existingDocs = loadLocalDocs();
  if (alreadyMigrated || existingDocs.length > 0) {
    const folders = loadLocalFolders();
    const docsWithCounts = existingDocs.map((d) => ({
      ...d,
      fact_count:
        typeof d.fact_count === 'number'
          ? d.fact_count
          : loadLocalFactsForDoc(d.id).filter((f) => f.status === 'active').length,
    }));
    const savedSelected = loadSelectedDocIds();
    const validIdSet = new Set(docsWithCounts.map((d) => d.id));
    const selectedDocIds = savedSelected
      ? savedSelected.filter((id) => validIdSet.has(id))
      : docsWithCounts.map((d) => d.id);

    return { folders, docs: docsWithCounts, selectedDocIds };
  }

  // First-time init / migration from legacy flat local facts
  const legacyFacts = safeReadJson<Fact[]>(LOCAL_LEGACY_FACTS_KEY);
  const seedFacts = Array.isArray(legacyFacts) && legacyFacts.length > 0 ? legacyFacts : SAMPLE_FACTS;
  return migrateFactsIntoEntityDocs(seedFacts);
}

/**
 * Persists a single fact inside its local shard (and updates/supersedes old fact if needed).
 */
export function upsertLocalFactInShard(fact: Fact, supersedeId?: string | null): number {
  const docId = fact.doc_id;
  if (!docId) return 0;
  const current = loadLocalFactsForDoc(docId);
  const updated = current.map((f) =>
    supersedeId && f.id === supersedeId
      ? { ...f, status: 'superseded' as const, superseded_by: fact.id }
      : f
  );
  const next = [fact, ...updated.filter((f) => f.id !== fact.id)];
  saveLocalFactsForDoc(docId, next);
  return next.filter((f) => f.status === 'active').length;
}

/**
 * Deletes a fact from its local shard and returns the updated active count.
 */
export function deleteLocalFactFromShard(docId: string, factId: string): number {
  const current = loadLocalFactsForDoc(docId);
  const next = current.filter((f) => f.id !== factId);
  saveLocalFactsForDoc(docId, next);
  return next.filter((f) => f.status === 'active').length;
}

/**
 * Groups an array of facts by `doc_id` and persists each shard into localStorage.
 */
export function cacheFactsByDocShards(facts: Fact[]): void {
  const grouped = new Map<string, Fact[]>();
  for (const f of facts) {
    if (!f.doc_id) continue;
    const list = grouped.get(f.doc_id) ?? [];
    list.push(f);
    grouped.set(f.doc_id, list);
  }
  for (const [docId, docFacts] of grouped.entries()) {
    saveLocalFactsForDoc(docId, docFacts);
  }
}
