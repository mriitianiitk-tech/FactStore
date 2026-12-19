import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { Doc, Fact, Folder, SupabaseConfig } from '../types';
import {
  cacheFactsByDocShards,
  deleteLocalFactFromShard,
  deleteLocalFactsForDoc,
  loadLocalFactsForDoc,
  loadLocalFactsForSelectedDocs,
  loadOrInitLocalLibrary,
  saveLocalDocs,
  saveLocalFactsForDoc,
  saveLocalFolders,
  upsertLocalFactInShard,
} from './library';

const CONFIG_KEY = 'fact_store_supabase_config_v1';
const LOCAL_FACTS_KEY = 'fact_store_local_facts_v1';

const FACT_COLUMNS =
  'id, doc_id, chain_id, related_group_id, entity, attribute, value_text, value_num, unit, category, aliases, context_note, source_ref, effective_date, status, superseded_by, updated_at';

export function getSavedConfig(): SupabaseConfig {
  const envUrl = import.meta.env.VITE_SUPABASE_URL || '';
  const envKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as SupabaseConfig;
      if (parsed.url && parsed.anonKey) return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return { url: envUrl, anonKey: envKey };
}

export function saveConfig(config: SupabaseConfig): void {
  try {
    if (!config.url.trim() || !config.anonKey.trim()) {
      localStorage.removeItem(CONFIG_KEY);
    } else {
      localStorage.setItem(
        CONFIG_KEY,
        JSON.stringify({ url: config.url.trim(), anonKey: config.anonKey.trim() })
      );
    }
  } catch {
    // ignore
  }
}

export function getSupabaseClient(config?: SupabaseConfig): SupabaseClient | null {
  const cfg = config ?? getSavedConfig();
  if (!cfg.url || !cfg.anonKey) return null;
  return createClient(cfg.url, cfg.anonKey);
}

export function saveLocalFacts(facts: Fact[]): void {
  try {
    localStorage.setItem(LOCAL_FACTS_KEY, JSON.stringify(facts));
  } catch {
    // ignore
  }
}

/**
 * Fetches lightweight folder & doc metadata (no fact payloads!) for instant startup.
 * Falls back cleanly to local sharded library if offline or if schema migration hasn't run yet.
 */
export async function fetchLibraryMetadata(client: SupabaseClient | null): Promise<{
  folders: Folder[];
  docs: Doc[];
  source: 'supabase' | 'local';
  hasSchemaSupport: boolean;
  error?: string;
}> {
  if (!client) {
    const lib = loadOrInitLocalLibrary();
    return {
      folders: lib.folders,
      docs: lib.docs,
      source: 'local',
      hasSchemaSupport: true,
    };
  }

  const foldersRes = await client
    .from('folders')
    .select('id, name, created_at')
    .order('name', { ascending: true });

  if (foldersRes.error) {
    // Likely tables not migrated yet — fall back gracefully to local library metadata
    const lib = loadOrInitLocalLibrary();
    return {
      folders: lib.folders,
      docs: lib.docs,
      source: 'local',
      hasSchemaSupport: false,
      error: foldersRes.error.message,
    };
  }

  const rpcRes = await client.rpc('get_docs_with_counts');
  let docs: Doc[] = [];
  if (!rpcRes.error && Array.isArray(rpcRes.data)) {
    docs = (rpcRes.data as Array<Doc & { fact_count: number | string }>).map((d) => ({
      ...d,
      fact_count: Number(d.fact_count || 0),
    }));
  } else {
    const docsRes = await client
      .from('docs')
      .select('id, name, folder_id, created_at')
      .order('name', { ascending: true });
    if (docsRes.error) {
      const lib = loadOrInitLocalLibrary();
      return {
        folders: (foldersRes.data || []) as Folder[],
        docs: lib.docs,
        source: 'local',
        hasSchemaSupport: false,
        error: docsRes.error.message,
      };
    }
    docs = ((docsRes.data || []) as Doc[]).map((d) => ({ ...d, fact_count: 0 }));
  }

  const folders = (foldersRes.data || []) as Folder[];
  saveLocalFolders(folders);
  saveLocalDocs(docs);

  return { folders, docs, source: 'supabase', hasSchemaSupport: true };
}

/**
 * Lazy-loads ONLY facts belonging to the selected `docIds` into browser RAM.
 */
export async function fetchFactsForSelectedDocs(
  client: SupabaseClient | null,
  docIds: string[]
): Promise<{ facts: Fact[]; source: 'supabase' | 'local'; error?: string }> {
  if (docIds.length === 0) {
    return { facts: [], source: client ? 'supabase' : 'local' };
  }

  if (!client) {
    return {
      facts: loadLocalFactsForSelectedDocs(docIds),
      source: 'local',
    };
  }

  const { data, error } = await client
    .from('facts')
    .select(FACT_COLUMNS)
    .in('doc_id', docIds)
    .order('updated_at', { ascending: false })
    .limit(5000);

  if (error) {
    return {
      facts: loadLocalFactsForSelectedDocs(docIds),
      source: 'local',
      error: error.message,
    };
  }

  const facts = (data || []) as Fact[];
  cacheFactsByDocShards(facts);
  return { facts, source: 'supabase' };
}

/**
 * Folder CRUD
 */
export async function createFolder(
  client: SupabaseClient | null,
  name: string,
  existingFolders: Folder[]
): Promise<Folder> {
  const folder: Folder = {
    id: crypto.randomUUID(),
    name: name.trim(),
    created_at: new Date().toISOString(),
  };

  if (client) {
    const { data, error } = await client
      .from('folders')
      .insert({ id: folder.id, name: folder.name })
      .select('id, name, created_at')
      .single();
    if (error) throw new Error(error.message);
    const created = data as Folder;
    saveLocalFolders([...existingFolders, created]);
    return created;
  }

  saveLocalFolders([...existingFolders, folder]);
  return folder;
}

export async function deleteFolder(
  client: SupabaseClient | null,
  folderId: string,
  existingFolders: Folder[],
  existingDocs: Doc[]
): Promise<{ folders: Folder[]; docs: Doc[] }> {
  if (client) {
    const { error } = await client.from('folders').delete().eq('id', folderId);
    if (error) throw new Error(error.message);
  }
  const folders = existingFolders.filter((f) => f.id !== folderId);
  const docs = existingDocs.map((d) =>
    d.folder_id === folderId ? { ...d, folder_id: null } : d
  );
  saveLocalFolders(folders);
  saveLocalDocs(docs);
  return { folders, docs };
}

/**
 * Doc CRUD
 */
export async function createDoc(
  client: SupabaseClient | null,
  name: string,
  folderId: string | null,
  existingDocs: Doc[]
): Promise<Doc> {
  const trimmed = name.trim();
  const existing = existingDocs.find(
    (d) => d.name.toLowerCase() === trimmed.toLowerCase() && d.folder_id === folderId
  );
  if (existing) return existing;

  const doc: Doc = {
    id: crypto.randomUUID(),
    name: trimmed,
    folder_id: folderId,
    fact_count: 0,
    created_at: new Date().toISOString(),
  };

  if (client) {
    const { data, error } = await client
      .from('docs')
      .insert({ id: doc.id, name: doc.name, folder_id: doc.folder_id })
      .select('id, name, folder_id, created_at')
      .single();
    if (error) throw new Error(error.message);
    const created = { ...(data as Doc), fact_count: 0 };
    saveLocalDocs([...existingDocs, created]);
    saveLocalFactsForDoc(created.id, []);
    return created;
  }

  saveLocalDocs([...existingDocs, doc]);
  saveLocalFactsForDoc(doc.id, []);
  return doc;
}

export async function moveDocToFolder(
  client: SupabaseClient | null,
  docId: string,
  folderId: string | null,
  existingDocs: Doc[]
): Promise<Doc[]> {
  if (client) {
    const { error } = await client
      .from('docs')
      .update({ folder_id: folderId })
      .eq('id', docId);
    if (error) throw new Error(error.message);
  }
  const next = existingDocs.map((d) => (d.id === docId ? { ...d, folder_id: folderId } : d));
  saveLocalDocs(next);
  return next;
}

export async function deleteDocAndFacts(
  client: SupabaseClient | null,
  docId: string,
  existingDocs: Doc[]
): Promise<Doc[]> {
  if (client) {
    const { error: factsErr } = await client.from('facts').delete().eq('doc_id', docId);
    if (factsErr) throw new Error(factsErr.message);
    const { error: docErr } = await client.from('docs').delete().eq('id', docId);
    if (docErr) throw new Error(docErr.message);
  }
  deleteLocalFactsForDoc(docId);
  const next = existingDocs.filter((d) => d.id !== docId);
  saveLocalDocs(next);
  return next;
}

/**
 * Fact CRUD (scoped to a Doc shard for lazy loading)
 */
export async function insertFactAndOptionallySupersede(
  client: SupabaseClient | null,
  newFact: Omit<Fact, 'id' | 'updated_at'>,
  supersedeId?: string | null
): Promise<Fact> {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const fullFact: Fact = { ...newFact, id, updated_at: now };

  if (client) {
    const { error: insertErr } = await client.from('facts').insert({
      id: fullFact.id,
      doc_id: fullFact.doc_id ?? null,
      chain_id: fullFact.chain_id ?? null,
      related_group_id: fullFact.related_group_id ?? null,
      entity: fullFact.entity,
      attribute: fullFact.attribute,
      value_text: fullFact.value_text,
      value_num: fullFact.value_num,
      unit: fullFact.unit,
      category: fullFact.category,
      aliases: fullFact.aliases,
      context_note: fullFact.context_note,
      source_ref: fullFact.source_ref,
      effective_date: fullFact.effective_date || null,
      status: fullFact.status,
      superseded_by: fullFact.superseded_by,
    });
    if (insertErr) throw new Error(insertErr.message);

    if (supersedeId) {
      const { error: updateErr } = await client
        .from('facts')
        .update({ status: 'superseded', superseded_by: fullFact.id })
        .eq('id', supersedeId);
      if (updateErr) throw new Error(updateErr.message);
    }
  }

  upsertLocalFactInShard(fullFact, supersedeId);
  return fullFact;
}

export async function updateFactById(
  client: SupabaseClient | null,
  updatedFact: Fact,
  previousDocId?: string | null
): Promise<Fact> {
  const now = new Date().toISOString();
  const nextFact: Fact = { ...updatedFact, updated_at: now };

  if (client) {
    const { error } = await client
      .from('facts')
      .update({
        doc_id: nextFact.doc_id ?? null,
        entity: nextFact.entity,
        attribute: nextFact.attribute,
        value_text: nextFact.value_text,
        value_num: nextFact.value_num,
        unit: nextFact.unit,
        category: nextFact.category,
        aliases: nextFact.aliases,
        context_note: nextFact.context_note,
        source_ref: nextFact.source_ref,
        effective_date: nextFact.effective_date || null,
      })
      .eq('id', nextFact.id);
    if (error) throw new Error(error.message);
  }

  // If moved to a different Doc, remove from old shard first
  if (previousDocId && previousDocId !== nextFact.doc_id) {
    deleteLocalFactFromShard(previousDocId, nextFact.id);
  }
  upsertLocalFactInShard(nextFact);
  return nextFact;
}

export async function batchUpdateFactLinks(
  client: SupabaseClient | null,
  factsToUpdate: Fact[]
): Promise<void> {
  if (factsToUpdate.length === 0) return;

  for (const f of factsToUpdate) {
    if (client) {
      const { error } = await client
        .from('facts')
        .update({
          chain_id: f.chain_id ?? null,
          related_group_id: f.related_group_id ?? null,
          status: f.status,
          superseded_by: f.superseded_by ?? null,
        })
        .eq('id', f.id);
      if (error) {
        console.warn('Could not update fact links in Supabase:', error.message);
      }
    }
    upsertLocalFactInShard(f);
  }
}

export async function deleteFactById(
  client: SupabaseClient | null,
  fact: Fact
): Promise<void> {
  if (client) {
    const { error } = await client.from('facts').delete().eq('id', fact.id);
    if (error) throw new Error(error.message);
  }
  if (fact.doc_id) {
    deleteLocalFactFromShard(fact.doc_id, fact.id);
  }
}

export function getLocalShardActiveCount(docId: string): number {
  return loadLocalFactsForDoc(docId).filter((f) => f.status === 'active').length;
}

/**
 * Syncs custom acronyms to Supabase `acronyms` table (gracefully ignored if table not migrated yet).
 */
export async function syncAcronymsToSupabase(
  client: SupabaseClient | null,
  entries: Record<string, string>
): Promise<void> {
  if (!client) return;
  const rows = Object.entries(entries).map(([code, expansion]) => ({
    code: code.trim().toUpperCase(),
    expansion: expansion.trim(),
    updated_at: new Date().toISOString(),
  }));
  if (rows.length === 0) return;
  const { error } = await client.from('acronyms').upsert(rows, { onConflict: 'code' });
  if (error) {
    // Table may not exist yet in older Supabase setups; keep local acronyms working
    console.warn('Could not sync acronyms to Supabase:', error.message);
  }
}

/**
 * Fetches dynamic acronyms from Supabase `acronyms` table (returns {} if unavailable).
 */
export async function fetchAcronymsFromSupabase(
  client: SupabaseClient | null
): Promise<Record<string, string>> {
  if (!client) return {};
  const { data, error } = await client.from('acronyms').select('code, expansion');
  if (error || !Array.isArray(data)) return {};
  const out: Record<string, string> = {};
  for (const row of data as Array<{ code: string; expansion: string }>) {
    if (row.code && row.expansion) {
      out[row.code.trim().toUpperCase()] = row.expansion.trim();
    }
  }
  return out;
}
