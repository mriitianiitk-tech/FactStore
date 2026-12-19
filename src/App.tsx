import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  X,
  Upload,
  Plus,
  Settings,
  History,
  RefreshCw,
  Zap,
  Database,
  PanelLeft,
  Palette,
  Sparkles,
  Filter,
} from 'lucide-react';
import { Doc, Fact, Folder, ImportFactInput, SupabaseConfig } from './types';
import { CATEGORIES } from './data/sampleFacts';
import { createSearchEngine } from './lib/search';
import {
  loadSearchSettings,
  saveSearchSettings,
  SearchSettings,
} from './lib/searchSettings';
import { estimateMemoryUsage, formatBytes } from './lib/memory';
import {
  deleteFactEmbeddings,
  getCachedEmbeddingCount,
  indexFactsSemantically,
  invalidateEmbeddingsForAcronyms,
  mergeHybridRRF,
  pruneEmbeddingsToFacts,
  SemanticProgress,
  semanticScoreFacts,
} from './lib/semantic';
import { upsertCustomAcronyms } from './lib/railwayAcronyms';
import {
  AppearanceSettings,
  applyAppearance,
  loadAppearance,
  saveAppearance,
} from './lib/appearance';
import {
  loadSelectedDocIds,
  saveSelectedDocIds,
} from './lib/library';
import {
  batchUpdateFactLinks,
  createDoc,
  createFolder,
  deleteDocAndFacts,
  deleteFactById,
  deleteFolder,
  fetchAcronymsFromSupabase,
  fetchFactsForSelectedDocs,
  fetchLibraryMetadata,
  getLocalShardActiveCount,
  getSavedConfig,
  getSupabaseClient,
  insertFactAndOptionallySupersede,
  moveDocToFolder,
  saveConfig,
  syncAcronymsToSupabase,
  updateFactById,
} from './lib/supabase';
import { AppearancePopover } from './components/AppearancePopover';
import { BulkImportItem, BulkImportModal, BulkImportTarget } from './components/BulkImportModal';
import { FactCard } from './components/FactCard';
import { FactFormModal } from './components/FactFormModal';
import { FactTimelineModal } from './components/FactTimelineModal';
import { FolderSidebar } from './components/FolderSidebar';
import { LinkFactsModal } from './components/LinkFactsModal';
import { SettingsModal } from './components/SettingsModal';

const SIDEBAR_KEY = 'fact_store_sidebar_open_v1';

export function App() {
  const [appearance, setAppearance] = useState<AppearanceSettings>(() => loadAppearance());
  const [appearanceOpen, setAppearanceOpen] = useState(false);

  useEffect(() => {
    applyAppearance(appearance);
    saveAppearance(appearance);
  }, [appearance]);

  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(SIDEBAR_KEY);
      if (saved === '0') return false;
    } catch {
      // ignore
    }
    return true;
  });

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_KEY, sidebarOpen ? '1' : '0');
    } catch {
      // ignore
    }
  }, [sidebarOpen]);

  const [config, setConfig] = useState<SupabaseConfig>(() => getSavedConfig());
  const [folders, setFolders] = useState<Folder[]>([]);
  const [docs, setDocs] = useState<Doc[]>([]);
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [facts, setFacts] = useState<Fact[]>([]);
  const [source, setSource] = useState<'supabase' | 'local'>('local');
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [loadingDocs, setLoadingDocs] = useState(false);

  // 3-way search mode: 'keyword' (0 ms default), 'hybrid' (RRF), 'semantic' (pure vector)
  const [searchMode, setSearchMode] = useState<'keyword' | 'hybrid' | 'semantic'>('keyword');
  const semanticEnabled = searchMode !== 'keyword';
  const [semanticProgress, setSemanticProgress] = useState<SemanticProgress>({
    status: 'idle',
    message: '',
    embeddedCount: 0,
  });
  const [semanticScores, setSemanticScores] = useState<Map<string, number>>(new Map());
  const [embeddedCount, setEmbeddedCount] = useState(0);
  const [heapTick, setHeapTick] = useState(0);

  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('All');
  const [showHistory, setShowHistory] = useState(false);
  const [searchSettings, setSearchSettings] = useState<SearchSettings>(() => loadSearchSettings());

  useEffect(() => {
    saveSearchSettings(searchSettings);
  }, [searchSettings]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [importOpen, setImportOpen] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editingFact, setEditingFact] = useState<Fact | null>(null);
  const [revisingFact, setRevisingFact] = useState<Fact | null>(null);
  const [timelineFact, setTimelineFact] = useState<Fact | null>(null);
  const [relatedFact, setRelatedFact] = useState<Fact | null>(null);
  const [linkingFact, setLinkingFact] = useState<Fact | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const searchInputRef = useRef<HTMLInputElement>(null);

  const client = useMemo(() => getSupabaseClient(config), [config]);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((prev) => (prev === msg ? null : prev)), 2200);
  };

  /**
   * Loads only facts belonging to `docIds` into RAM (MiniSearch).
   */
  const loadFactsForSelection = async (
    activeClient: ReturnType<typeof getSupabaseClient>,
    docIds: string[]
  ) => {
    setLoadingDocs(true);
    const res = await fetchFactsForSelectedDocs(activeClient, docIds);
    setFacts(res.facts);
    if (res.error) setSyncError(res.error);
    setLoadingDocs(false);
  };

  /**
   * Loads lightweight Folder & Doc metadata on startup, then lazy-loads facts
   * ONLY for the currently selected doc IDs.
   */
  const loadLibrary = async (overrideCfg?: SupabaseConfig) => {
    setSyncing(true);
    setSyncError(null);
    const activeClient = getSupabaseClient(overrideCfg ?? config);
    const meta = await fetchLibraryMetadata(activeClient);
    setFolders(meta.folders);
    setDocs(meta.docs);
    setSource(meta.source);
    if (meta.error) setSyncError(meta.error);

    const savedSelected = loadSelectedDocIds();
    const validIds = new Set(meta.docs.map((d) => d.id));
    const nextSelected = savedSelected
      ? savedSelected.filter((id) => validIds.has(id))
      : meta.docs.map((d) => d.id);

    setSelectedDocIds(nextSelected);
    saveSelectedDocIds(nextSelected);

    await loadFactsForSelection(activeClient, nextSelected);
    if (activeClient) {
      const remoteAcronyms = await fetchAcronymsFromSupabase(activeClient);
      if (Object.keys(remoteAcronyms).length > 0) {
        upsertCustomAcronyms(remoteAcronyms);
      }
    }
    setSyncing(false);
  };

  useEffect(() => {
    void loadLibrary();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const applyDocSelection = (nextIds: string[]) => {
    const unique = Array.from(new Set(nextIds));
    setSelectedDocIds(unique);
    saveSelectedDocIds(unique);
    void loadFactsForSelection(client, unique);
  };

  const handleToggleDoc = (docId: string) => {
    const isSelected = selectedDocIds.includes(docId);
    const next = isSelected
      ? selectedDocIds.filter((id) => id !== docId)
      : [...selectedDocIds, docId];
    applyDocSelection(next);
  };

  const handleToggleFolderDocs = (folderDocIds: string[], select: boolean) => {
    const idSet = new Set(folderDocIds);
    const next = select
      ? [...selectedDocIds, ...folderDocIds]
      : selectedDocIds.filter((id) => !idSet.has(id));
    applyDocSelection(next);
  };

  const handleSelectAllDocs = () => applyDocSelection(docs.map((d) => d.id));
  const handleClearAllDocs = () => applyDocSelection([]);

  const handleCreateFolder = async (name: string) => {
    const created = await createFolder(client, name, folders);
    setFolders((prev) => [...prev, created].sort((a, b) => a.name.localeCompare(b.name)));
    showToast(`Created folder "${created.name}"`);
  };

  const handleDeleteFolder = async (folderId: string) => {
    const res = await deleteFolder(client, folderId, folders, docs);
    setFolders(res.folders);
    setDocs(res.docs);
    showToast('Folder deleted (docs moved to Unfiled)');
  };

  const handleMoveDoc = async (docId: string, folderId: string | null) => {
    const nextDocs = await moveDocToFolder(client, docId, folderId, docs);
    setDocs(nextDocs);
    showToast('Doc moved');
  };

  const handleDeleteDoc = async (docId: string) => {
    const nextDocs = await deleteDocAndFacts(client, docId, docs);
    setDocs(nextDocs);
    const nextSelected = selectedDocIds.filter((id) => id !== docId);
    setSelectedDocIds(nextSelected);
    saveSelectedDocIds(nextSelected);
    setFacts((prev) => prev.filter((f) => f.doc_id !== docId));
    showToast('Doc deleted');
  };

  const searchEngine = useMemo(() => createSearchEngine(facts), [facts]);

  const { facts: keywordResults, termsById } = useMemo(() => {
    return searchEngine.searchWithMeta(query, category, showHistory, searchSettings.keywordMode);
  }, [searchEngine, query, category, showHistory, searchSettings.keywordMode]);

  // Periodically refresh JS heap reading when sidebar/header is visible
  useEffect(() => {
    const timer = window.setInterval(() => setHeapTick((t) => t + 1), 4000);
    return () => window.clearInterval(timer);
  }, []);

  // Re-index semantic embeddings when semantic mode is enabled or loaded facts change
  useEffect(() => {
    if (!semanticEnabled) {
      setSemanticScores(new Map());
      return;
    }
    let cancelled = false;
    const activeIds = new Set(facts.map((f) => f.id));
    pruneEmbeddingsToFacts(activeIds);

    indexFactsSemantically(facts, (info) => {
      if (!cancelled) {
        setSemanticProgress(info);
        setEmbeddedCount(info.embeddedCount);
      }
    })
      .then((count) => {
        if (!cancelled) setEmbeddedCount(count);
      })
      .catch((err) => {
        if (!cancelled) {
          setSemanticProgress({
            status: 'error',
            message: err instanceof Error ? err.message : 'Semantic model failed to load',
            embeddedCount: getCachedEmbeddingCount(activeIds),
          });
          setSearchMode('keyword');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [semanticEnabled, facts]);

  // Run semantic cosine similarity query when enabled + model ready
  useEffect(() => {
    if (!semanticEnabled || semanticProgress.status !== 'ready' || !query.trim()) {
      setSemanticScores(new Map());
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      semanticScoreFacts(query, facts)
        .then((scores) => {
          if (!cancelled) setSemanticScores(scores);
        })
        .catch(() => {
          if (!cancelled) setSemanticScores(new Map());
        });
    }, 120);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [semanticEnabled, semanticProgress.status, query, facts]);

  // Combine Keyword / Hybrid (RRF) / Pure Semantic results based on `searchMode`
  const results = useMemo(() => {
    if (searchMode === 'keyword' || !query.trim()) {
      return keywordResults;
    }

    const eligibleFacts = facts.filter((f) => {
      if (!showHistory && f.status !== 'active') return false;
      if (category !== 'All' && f.category !== category) return false;
      return true;
    });

    if (searchMode === 'semantic') {
      if (semanticScores.size === 0) return [];
      return eligibleFacts
        .filter((f) => (semanticScores.get(f.id) ?? 0) >= searchSettings.semanticThreshold)
        .sort((a, b) => (semanticScores.get(b.id) ?? 0) - (semanticScores.get(a.id) ?? 0));
    }

    if (semanticScores.size === 0) {
      return keywordResults;
    }

    return mergeHybridRRF(
      keywordResults,
      eligibleFacts,
      semanticScores,
      searchSettings.semanticThreshold,
      query
    );
  }, [
    searchMode,
    keywordResults,
    semanticScores,
    query,
    facts,
    showHistory,
    category,
    searchSettings.semanticThreshold,
  ]);

  const memoryStats = useMemo(() => {
    return estimateMemoryUsage(facts, semanticEnabled ? embeddedCount : 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [facts, semanticEnabled, embeddedCount, heapTick]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query, category, showHistory]);

  // Global Spotlight shortcuts: / or Cmd/Ctrl+K to focus, Arrows + Enter to copy
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      } else if (
        e.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA' &&
        document.activeElement?.tagName !== 'SELECT'
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (document.activeElement === searchInputRef.current) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setSelectedIndex((i) => Math.min(i + 1, Math.max(0, results.length - 1)));
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          setSelectedIndex((i) => Math.max(i - 1, 0));
        } else if (e.key === 'Enter' && results[selectedIndex]) {
          e.preventDefault();
          copyValue(results[selectedIndex]);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [results, selectedIndex]);

  const copyValue = (fact: Fact) => {
    navigator.clipboard.writeText(fact.value_text);
    setCopiedId(fact.id);
    const preview =
      fact.value_text.length > 60
        ? `${fact.value_text.slice(0, 60)}…`
        : fact.value_text;
    showToast(`Copied "${preview}"`);
    setTimeout(() => setCopiedId((prev) => (prev === fact.id ? null : prev)), 1400);
  };

  const copyText = (text: string, label?: string) => {
    navigator.clipboard.writeText(text);
    const preview = text.length > 60 ? `${text.slice(0, 60)}…` : text;
    showToast(label ? `Copied ${label}` : `Copied "${preview}"`);
  };

  const handleFilterAlias = (alias: string) => {
    setQuery(alias);
    searchInputRef.current?.focus();
  };

  const updateDocActiveCount = (docId: string, activeCount: number) => {
    setDocs((prev) =>
      prev.map((d) => (d.id === docId ? { ...d, fact_count: activeCount } : d))
    );
  };

  const handleSingleSave = async (
    input: ImportFactInput,
    supersedeId: string | null,
    explicitDocId: string | null
  ) => {
    let targetDocId = explicitDocId;
    let workingDocs = docs;

    if (!targetDocId) {
      const createdDoc = await createDoc(client, input.entity, null, workingDocs);
      if (!workingDocs.some((d) => d.id === createdDoc.id)) {
        workingDocs = [...workingDocs, createdDoc];
        setDocs(workingDocs);
      }
      targetDocId = createdDoc.id;
    }

    // In-place Edit mode
    if (editingFact) {
      const prevDocId = editingFact.doc_id ?? null;
      const updated = await updateFactById(
        client,
        {
          ...editingFact,
          doc_id: targetDocId,
          entity: input.entity,
          attribute: input.attribute,
          value_text: input.value_text,
          value_num: input.value_num ?? null,
          unit: input.unit ?? null,
          category: input.category || 'General',
          aliases: input.aliases || [],
          context_note: input.context_note ?? null,
          source_ref: input.source_ref || 'Manual entry',
          effective_date: input.effective_date ?? null,
        },
        prevDocId
      );

      if (prevDocId) {
        updateDocActiveCount(prevDocId, getLocalShardActiveCount(prevDocId));
      }
      updateDocActiveCount(targetDocId, getLocalShardActiveCount(targetDocId));

      const nextSelected = selectedDocIds.includes(targetDocId)
        ? selectedDocIds
        : [...selectedDocIds, targetDocId];
      if (nextSelected.length !== selectedDocIds.length) {
        setSelectedDocIds(nextSelected);
        saveSelectedDocIds(nextSelected);
        await loadFactsForSelection(client, nextSelected);
      } else {
        setFacts((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
      }

      setEditingFact(null);
      showToast('Fact updated');
      return;
    }

    const created = await insertFactAndOptionallySupersede(
      client,
      {
        doc_id: targetDocId,
        entity: input.entity,
        attribute: input.attribute,
        value_text: input.value_text,
        value_num: input.value_num ?? null,
        unit: input.unit ?? null,
        category: input.category || 'General',
        aliases: input.aliases || [],
        context_note: input.context_note ?? null,
        source_ref: input.source_ref || 'Manual entry',
        effective_date: input.effective_date ?? null,
        status: 'active',
        superseded_by: null,
      },
      supersedeId
    );

    updateDocActiveCount(targetDocId, getLocalShardActiveCount(targetDocId));

    const nextSelected = selectedDocIds.includes(targetDocId)
      ? selectedDocIds
      : [...selectedDocIds, targetDocId];
    if (nextSelected.length !== selectedDocIds.length) {
      setSelectedDocIds(nextSelected);
      saveSelectedDocIds(nextSelected);
      await loadFactsForSelection(client, nextSelected);
    } else {
      setFacts((prev) => {
        const updated = prev.map((f) =>
          f.id === supersedeId
            ? { ...f, status: 'superseded' as const, superseded_by: created.id }
            : f
        );
        return [created, ...updated];
      });
    }

    showToast(supersedeId ? 'Saved revision & archived old fact' : 'Fact saved');
  };

  const getTimelineKey = (f: Fact) =>
    f.chain_id
      ? `chain:${f.chain_id}`
      : `ea:${f.entity.toLowerCase()}||${f.attribute.toLowerCase()}`;

  const revisionsByKey = useMemo(() => {
    const map = new Map<string, Fact[]>();
    for (const f of facts) {
      const key = getTimelineKey(f);
      const list = map.get(key) ?? [];
      list.push(f);
      map.set(key, list);
    }
    return map;
  }, [facts]);

  const relatedByGroupId = useMemo(() => {
    const map = new Map<string, Fact[]>();
    for (const f of facts) {
      if (!f.related_group_id) continue;
      const list = map.get(f.related_group_id) ?? [];
      list.push(f);
      map.set(f.related_group_id, list);
    }
    return map;
  }, [facts]);

  const applyBatchUpdatesToState = async (updatedFacts: Fact[]) => {
    await batchUpdateFactLinks(client, updatedFacts);
    const byId = new Map(updatedFacts.map((f) => [f.id, f]));
    setFacts((prev) => prev.map((f) => byId.get(f.id) ?? f));
    const touchedDocs = new Set(updatedFacts.map((f) => f.doc_id).filter(Boolean) as string[]);
    for (const docId of touchedDocs) {
      updateDocActiveCount(docId, getLocalShardActiveCount(docId));
    }
  };

  /**
   * Stamps a shared `chain_id` on all selected facts, sorts oldest -> newest
   * by `effective_date` (fallback `updated_at`), keeps newest Active, and marks
   * older ones Superseded automatically.
   */
  const handleLinkAsTimeline = async (factIds: string[]) => {
    const selected = facts.filter((f) => factIds.includes(f.id));
    if (selected.length < 2) return;

    const existingChainId = selected.find((f) => f.chain_id)?.chain_id;
    const chainId = existingChainId || crypto.randomUUID();

    const ordered = [...selected].sort((a, b) => {
      const da = a.effective_date ? new Date(a.effective_date).getTime() : 0;
      const db = b.effective_date ? new Date(b.effective_date).getTime() : 0;
      if (da !== db) return da - db;
      return new Date(a.updated_at).getTime() - new Date(b.updated_at).getTime();
    });

    const updated: Fact[] = ordered.map((f, idx) => {
      const isLatest = idx === ordered.length - 1;
      return {
        ...f,
        chain_id: chainId,
        status: isLatest ? 'active' : 'superseded',
        superseded_by: isLatest ? null : ordered[idx + 1].id,
      };
    });

    await applyBatchUpdatesToState(updated);
    showToast(`Linked ${updated.length} facts as timeline (newest kept active)`);
  };

  /**
   * Stamps a shared `related_group_id` on all selected facts while keeping them active.
   */
  const handleLinkAsRelated = async (factIds: string[]) => {
    const selected = facts.filter((f) => factIds.includes(f.id));
    if (selected.length < 2) return;

    const existingGroupId = selected.find((f) => f.related_group_id)?.related_group_id;
    const groupId = existingGroupId || crypto.randomUUID();

    const updated: Fact[] = selected.map((f) => ({
      ...f,
      related_group_id: groupId,
    }));

    await applyBatchUpdatesToState(updated);
    showToast(`Linked ${updated.length} related facts`);
  };

  const handleMarkSuperseded = async (factId: string, replacedById: string | null) => {
    const target = facts.find((f) => f.id === factId);
    if (!target) return;

    if (replacedById) {
      const replacement = facts.find((f) => f.id === replacedById);
      if (replacement) {
        const chainId = replacement.chain_id || target.chain_id || crypto.randomUUID();
        await applyBatchUpdatesToState([
          { ...target, chain_id: chainId, status: 'superseded', superseded_by: replacement.id },
          { ...replacement, chain_id: chainId, status: 'active' },
        ]);
        showToast('Marked superseded & linked to replacement');
        return;
      }
    }

    await applyBatchUpdatesToState([
      { ...target, status: 'superseded', superseded_by: replacedById },
    ]);
    showToast('Marked as superseded');
  };

  const handleRestoreActive = async (factId: string) => {
    const target = facts.find((f) => f.id === factId);
    if (!target) return;
    await applyBatchUpdatesToState([{ ...target, status: 'active', superseded_by: null }]);
    showToast('Restored fact to active');
  };

  const handleAcronymsChanged = (changedCodes: string[], fullCustomMap: Record<string, string>) => {
    if (client && Object.keys(fullCustomMap).length > 0) {
      void syncAcronymsToSupabase(client, fullCustomMap);
    }
    const impacted = invalidateEmbeddingsForAcronyms(changedCodes, facts);
    showToast(
      `Acronyms updated${impacted > 0 ? ` (${impacted} fact${impacted === 1 ? '' : 's'} queued to re-embed)` : ''}`
    );
  };

  const handleBulkImport = async (
    items: BulkImportItem[],
    target: BulkImportTarget
  ) => {
    let changedAcronymCodes: string[] = [];
    if (target.acronymsToSave && Object.keys(target.acronymsToSave).length > 0) {
      changedAcronymCodes = upsertCustomAcronyms(target.acronymsToSave);
      if (client) {
        void syncAcronymsToSupabase(client, target.acronymsToSave);
      }
    }

    let workingFolders = [...folders];
    let workingDocs = [...docs];
    let destinationFolderId = target.folderId;

    if (target.newFolderName) {
      const existingFolder = workingFolders.find(
        (f) => f.name.toLowerCase() === target.newFolderName!.toLowerCase()
      );
      if (existingFolder) {
        destinationFolderId = existingFolder.id;
      } else {
        const createdFolder = await createFolder(client, target.newFolderName, workingFolders);
        workingFolders = [...workingFolders, createdFolder];
        destinationFolderId = createdFolder.id;
      }
    }

    const touchedDocIds = new Set<string>();
    const newlyCreatedFacts: Fact[] = [];
    const supersededMap = new Map<string, string>();
    const createdIdByBatchIndex = new Map<number, string>();

    let singleTargetDocId = target.docId || null;
    if (target.docMode === 'single-doc' && !singleTargetDocId) {
      const docName = target.newDocName || items[0]?.fact.entity || 'Imported Doc';
      const d = await createDoc(client, docName, destinationFolderId, workingDocs);
      if (!workingDocs.some((x) => x.id === d.id)) workingDocs.push(d);
      singleTargetDocId = d.id;
    }

    for (let batchIdx = 0; batchIdx < items.length; batchIdx++) {
      const { fact, supersedeId, supersedeBatchIndex } = items[batchIdx];
      let docId = singleTargetDocId;
      if (!docId) {
        const docName = (fact.entity || 'General').trim() || 'General';
        const d = await createDoc(client, docName, destinationFolderId, workingDocs);
        if (!workingDocs.some((x) => x.id === d.id)) workingDocs.push(d);
        docId = d.id;
      }

      const resolvedSupersedeId =
        supersedeBatchIndex !== null
          ? createdIdByBatchIndex.get(supersedeBatchIndex) ?? supersedeId
          : supersedeId;

      const created = await insertFactAndOptionallySupersede(
        client,
        {
          doc_id: docId,
          entity: fact.entity,
          attribute: fact.attribute,
          value_text: fact.value_text,
          value_num: fact.value_num ?? null,
          unit: fact.unit ?? null,
          category: fact.category || 'General',
          aliases: fact.aliases || [],
          context_note: fact.context_note ?? null,
          source_ref: fact.source_ref || 'Gemini Import',
          effective_date: fact.effective_date ?? null,
          status: 'active',
          superseded_by: null,
        },
        resolvedSupersedeId
      );

      createdIdByBatchIndex.set(batchIdx, created.id);
      touchedDocIds.add(docId);

      // Update earlier in-batch revision in our local array so status stays accurate immediately
      if (resolvedSupersedeId) {
        const priorIdx = newlyCreatedFacts.findIndex((x) => x.id === resolvedSupersedeId);
        if (priorIdx !== -1) {
          newlyCreatedFacts[priorIdx] = {
            ...newlyCreatedFacts[priorIdx],
            status: 'superseded',
            superseded_by: created.id,
          };
        } else {
          supersededMap.set(resolvedSupersedeId, created.id);
        }
      }

      newlyCreatedFacts.push(created);
    }

    // Recompute active counts for touched docs
    const updatedDocs = workingDocs.map((d) =>
      touchedDocIds.has(d.id)
        ? { ...d, fact_count: getLocalShardActiveCount(d.id) }
        : d
    );

    setFolders(workingFolders.sort((a, b) => a.name.localeCompare(b.name)));
    setDocs(updatedDocs);

    // Automatically select all newly imported docs so they are loaded into RAM
    const nextSelected = Array.from(new Set([...selectedDocIds, ...touchedDocIds]));
    setSelectedDocIds(nextSelected);
    saveSelectedDocIds(nextSelected);

    if (nextSelected.length !== selectedDocIds.length) {
      await loadFactsForSelection(client, nextSelected);
    } else {
      setFacts((prev) => [
        ...newlyCreatedFacts,
        ...prev.map((f) => {
          const newId = supersededMap.get(f.id);
          return newId ? { ...f, status: 'superseded' as const, superseded_by: newId } : f;
        }),
      ]);
    }

    // Selectively invalidate only existing facts containing updated acronyms
    const invalidatedCount =
      changedAcronymCodes.length > 0
        ? invalidateEmbeddingsForAcronyms(changedAcronymCodes, facts)
        : 0;

    showToast(
      `Imported ${items.length} fact${items.length === 1 ? '' : 's'} into ${touchedDocIds.size} doc${touchedDocIds.size === 1 ? '' : 's'}${
        changedAcronymCodes.length > 0
          ? ` · ${changedAcronymCodes.length} acronym${changedAcronymCodes.length === 1 ? '' : 's'} saved${
              invalidatedCount > 0 ? ` (${invalidatedCount} queued to re-embed)` : ''
            }`
          : ''
      }`
    );
  };

  const handleDelete = async (id: string) => {
    const target = facts.find((f) => f.id === id);
    if (!target) return;
    await deleteFactById(client, target);
    deleteFactEmbeddings([id]);
    setFacts((prev) => prev.filter((f) => f.id !== id));
    if (target.doc_id) {
      updateDocActiveCount(target.doc_id, getLocalShardActiveCount(target.doc_id));
    }
    showToast('Fact deleted');
  };

  const handleSaveConfig = async (newCfg: SupabaseConfig) => {
    saveConfig(newCfg);
    setConfig(newCfg);
    await loadLibrary(newCfg);
    showToast(newCfg.url ? 'Synced with Supabase' : 'Switched to local mode');
  };

  const activeCount = facts.filter((f) => f.status === 'active').length;
  const supersededCount = facts.length - activeCount;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 transition-colors dark:bg-slate-950 dark:text-slate-100">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur-md dark:border-slate-800/80 dark:bg-slate-950/90">
        <div className="flex items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setSidebarOpen((o) => !o)}
              title={sidebarOpen ? 'Hide folders & docs' : 'Show folders & docs'}
              aria-label={sidebarOpen ? 'Hide folders & docs' : 'Show folders & docs'}
              className={`rounded-xl border p-1.5 transition ${
                sidebarOpen
                  ? 'border-indigo-200 bg-indigo-50 text-indigo-600 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-300'
                  : 'border-slate-200 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white'
              }`}
            >
              <PanelLeft className="h-4 w-4" />
            </button>
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 ring-1 ring-indigo-200 dark:bg-indigo-600/20 dark:text-indigo-400 dark:ring-indigo-500/30">
              <Zap className="h-4 w-4" />
            </div>
            <div>
              <h1 className="text-sm font-semibold tracking-tight text-slate-900 dark:text-white">
                Fact Store
              </h1>
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                <span
                  className={`inline-block h-1.5 w-1.5 rounded-full ${
                    source === 'supabase'
                      ? 'bg-emerald-500 dark:bg-emerald-400'
                      : 'bg-amber-500 dark:bg-amber-400'
                  }`}
                />
                <span>{source === 'supabase' ? 'Supabase' : 'Local Mode'}</span>
                <span>·</span>
                <span>
                  {selectedDocIds.length}/{docs.length} docs
                </span>
                <span className="hidden sm:inline">·</span>
                <span className="hidden sm:inline">{activeCount} in RAM</span>
                <span className="hidden md:inline">·</span>
                <span
                  className="hidden font-mono text-indigo-600 md:inline dark:text-indigo-300"
                  title="Estimated Fact Store data + index in RAM"
                >
                  {formatBytes(memoryStats.totalEstimatedBytes)}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setImportOpen(true)}
              className="flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
            >
              <Upload className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Bulk JSON</span>
            </button>
            <button
              onClick={() => {
                setEditingFact(null);
                setRevisingFact(null);
                setFormOpen(true);
              }}
              className="flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Plus className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Add</span>
            </button>
            <button
              onClick={() => setAppearanceOpen((o) => !o)}
              title="Appearance (mode, gray tone, color, font size)"
              aria-label="Appearance settings"
              className={`rounded-xl border p-1.5 transition ${
                appearanceOpen
                  ? 'border-indigo-200 bg-indigo-50 text-indigo-600 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-300'
                  : 'border-slate-200 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white'
              }`}
            >
              <Palette className="h-4 w-4" />
            </button>
            <button
              onClick={() => void loadLibrary()}
              title="Refresh library & selected docs"
              className="rounded-xl border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <RefreshCw className={`h-4 w-4 ${syncing || loadingDocs ? 'animate-spin' : ''}`} />
            </button>
            <button
              onClick={() => setSettingsOpen(true)}
              title="Supabase Settings"
              className="rounded-xl border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <Settings className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      <div className="flex min-h-[calc(100vh-57px)]">
        <FolderSidebar
          open={sidebarOpen}
          onCloseMobile={() => setSidebarOpen(false)}
          folders={folders}
          docs={docs}
          selectedDocIds={selectedDocIds}
          loadedActiveCount={activeCount}
          loadingDocs={loadingDocs}
          memoryStats={memoryStats}
          onToggleDoc={handleToggleDoc}
          onToggleFolderDocs={handleToggleFolderDocs}
          onSelectAllDocs={handleSelectAllDocs}
          onClearAllDocs={handleClearAllDocs}
          onCreateFolder={handleCreateFolder}
          onDeleteFolder={handleDeleteFolder}
          onMoveDoc={handleMoveDoc}
          onDeleteDoc={handleDeleteDoc}
        />

        <main className="min-w-0 flex-1 px-4 py-6">
          <div className="mx-auto max-w-4xl">
            {syncError && (
              <div className="mb-4 flex items-center justify-between rounded-xl border border-rose-300 bg-rose-50 px-4 py-2.5 text-xs text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200">
                <span>Supabase sync error (showing local cache): {syncError}</span>
                <button onClick={() => setSettingsOpen(true)} className="underline">
                  Check Settings
                </button>
              </div>
            )}

            {/* Single-Row Spotlight Search + Inline Filters */}
            <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
              <div className="relative min-w-0 flex-1 basis-full sm:basis-auto">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  ref={searchInputRef}
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Instant lookup... try 'BLW area', 'panto height', 'arbitration'"
                  className="w-full rounded-2xl border border-slate-200 bg-white py-2.5 pl-10 pr-16 text-sm text-slate-900 placeholder-slate-400 shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-800 dark:bg-slate-900/90 dark:text-white dark:placeholder-slate-500 dark:shadow-lg dark:shadow-black/20"
                />
                <div className="absolute right-2.5 top-1/2 flex -translate-y-1/2 items-center gap-1">
                  {query && (
                    <button
                      type="button"
                      onClick={() => {
                        setQuery('');
                        searchInputRef.current?.focus();
                      }}
                      title="Clear search"
                      aria-label="Clear search"
                      className="flex h-6 w-6 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                  <kbd className="pointer-events-none hidden rounded-md border border-slate-200 bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-500 md:inline-block dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                    /
                  </kbd>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                <div className="relative flex items-center">
                  <Filter className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400" />
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    aria-label="Filter by category"
                    className={`cursor-pointer rounded-xl border py-2.5 pl-8 pr-3 text-xs font-medium shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 ${
                      category !== 'All'
                        ? 'border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-500/40 dark:bg-indigo-500/15 dark:text-indigo-200'
                        : 'border-slate-200 bg-white text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                    }`}
                  >
                    {CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat === 'All' ? 'All categories' : cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div
                  role="group"
                  aria-label="Search mode"
                  title={`Search mode (Semantic uses bge-small-en-v1.5, min ${Math.round(searchSettings.semanticThreshold * 100)}% match)`}
                  className="flex h-[38px] items-center rounded-xl border border-slate-200 bg-white p-0.5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
                >
                  {(
                    [
                      { id: 'keyword', label: 'Keyword', short: 'KW' },
                      { id: 'hybrid', label: 'Hybrid', short: 'Hyb' },
                      { id: 'semantic', label: 'Semantic', short: 'Sem' },
                    ] as Array<{ id: 'keyword' | 'hybrid' | 'semantic'; label: string; short: string }>
                  ).map((mode) => {
                    const active = searchMode === mode.id;
                    return (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => setSearchMode(mode.id)}
                        className={`flex h-full items-center gap-1 rounded-[9px] px-2 text-[11px] font-medium transition ${
                          active
                            ? mode.id === 'keyword'
                              ? 'bg-indigo-600 text-white shadow-sm'
                              : 'bg-emerald-600 text-white shadow-sm'
                            : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                        }`}
                      >
                        {mode.id !== 'keyword' && <Sparkles className="h-3 w-3" />}
                        <span className="hidden lg:inline">{mode.label}</span>
                        <span className="lg:hidden">{mode.short}</span>
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() => setShowHistory((h) => !h)}
                  title={`Show superseded history (${supersededCount})`}
                  aria-label="Toggle history"
                  className={`flex h-[38px] items-center gap-1 rounded-xl border px-2.5 text-xs font-medium shadow-sm transition ${
                    showHistory
                      ? 'border-amber-300 bg-amber-50 text-amber-700 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-300'
                      : 'border-slate-200 bg-white text-slate-500 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  <History className="h-3.5 w-3.5" />
                  {supersededCount > 0 && (
                    <span className="font-mono text-[10px]">{supersededCount}</span>
                  )}
                </button>
              </div>
            </div>

            {/* Semantic Model Download / Indexing Status */}
            {(semanticEnabled || semanticProgress.status === 'error') &&
              semanticProgress.message &&
              semanticProgress.status !== 'ready' && (
                <div
                  className={`mt-3 rounded-xl border px-3 py-2 text-xs ${
                    semanticProgress.status === 'error'
                      ? 'border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200'
                      : 'border-emerald-200 bg-emerald-50/70 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate">{semanticProgress.message}</span>
                    {typeof semanticProgress.progress === 'number' &&
                      semanticProgress.status !== 'error' && (
                        <span className="shrink-0 font-mono text-[11px]">
                          {semanticProgress.progress}%
                        </span>
                      )}
                  </div>
                  {typeof semanticProgress.progress === 'number' &&
                    semanticProgress.status !== 'error' && (
                      <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-emerald-200/70 dark:bg-emerald-900/60">
                        <div
                          className="h-full rounded-full bg-emerald-500 transition-all"
                          style={{ width: `${semanticProgress.progress}%` }}
                        />
                      </div>
                    )}
                </div>
              )}

            {/* Results List */}
            <div className="fact-content-scale fact-list-gap mt-5">
              {selectedDocIds.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white/60 py-14 text-center dark:border-slate-800 dark:bg-transparent">
                  <Database className="mx-auto mb-2 h-8 w-8 text-slate-400 dark:text-slate-600" />
                  <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                    No docs loaded in RAM
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Select one or more docs or folders from the sidebar to load them for instant search.
                  </p>
                  {docs.length > 0 && (
                    <button
                      type="button"
                      onClick={handleSelectAllDocs}
                      className="mt-3 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
                    >
                      Load all {docs.length} docs
                    </button>
                  )}
                </div>
              ) : results.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white/60 py-14 text-center dark:border-slate-800 dark:bg-transparent">
                  <Database className="mx-auto mb-2 h-8 w-8 text-slate-400 dark:text-slate-600" />
                  <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                    No matching facts
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Try another alias, load more docs from the sidebar, or upload JSON via Bulk JSON.
                  </p>
                </div>
              ) : (
                results.map((fact, idx) => (
                  <FactCard
                    key={fact.id}
                    fact={fact}
                    isSelected={idx === selectedIndex}
                    isCopiedAll={copiedId === fact.id}
                    highlightQuery={searchMode === 'semantic' ? undefined : query}
                    highlightTerms={searchMode === 'semantic' ? undefined : termsById.get(fact.id)}
                    semanticScore={semanticEnabled ? semanticScores.get(fact.id) : undefined}
                    revisionCount={revisionsByKey.get(getTimelineKey(fact))?.length ?? 1}
                    relatedCount={
                      fact.related_group_id
                        ? relatedByGroupId.get(fact.related_group_id)?.length ?? 1
                        : 1
                    }
                    onMouseEnter={() => setSelectedIndex(idx)}
                    onCopyAll={copyValue}
                    onCopyText={copyText}
                    onFilterAlias={handleFilterAlias}
                    onOpenTimeline={(f) => setTimelineFact(f)}
                    onOpenRelated={(f) => setRelatedFact(f)}
                    onOpenLink={(f) => setLinkingFact(f)}
                    onEdit={(f) => {
                      setRevisingFact(null);
                      setEditingFact(f);
                      setFormOpen(true);
                    }}
                    onRevise={(f) => {
                      setEditingFact(null);
                      setRevisingFact(f);
                      setFormOpen(true);
                    }}
                    onDelete={handleDelete}
                  />
                ))
              )}
            </div>
          </div>
        </main>
      </div>

      <BulkImportModal
        open={importOpen}
        existingFacts={facts}
        folders={folders}
        docs={docs}
        onClose={() => setImportOpen(false)}
        onImport={handleBulkImport}
      />
      <AppearancePopover
        open={appearanceOpen}
        onClose={() => setAppearanceOpen(false)}
        settings={appearance}
        onChange={setAppearance}
      />
      <FactFormModal
        open={formOpen}
        editingFact={editingFact}
        revisingFact={revisingFact}
        docs={docs}
        onClose={() => {
          setFormOpen(false);
          setEditingFact(null);
          setRevisingFact(null);
        }}
        onSubmit={handleSingleSave}
      />
      <FactTimelineModal
        open={Boolean(timelineFact)}
        mode="timeline"
        onClose={() => setTimelineFact(null)}
        entity={timelineFact?.entity || ''}
        title={timelineFact?.attribute || ''}
        revisions={
          timelineFact
            ? revisionsByKey.get(getTimelineKey(timelineFact)) || [timelineFact]
            : []
        }
        onCopyText={copyText}
      />
      <FactTimelineModal
        open={Boolean(relatedFact)}
        mode="related"
        onClose={() => setRelatedFact(null)}
        entity={relatedFact?.entity || ''}
        title={relatedFact?.attribute || ''}
        revisions={
          relatedFact && relatedFact.related_group_id
            ? relatedByGroupId.get(relatedFact.related_group_id) || [relatedFact]
            : relatedFact
            ? [relatedFact]
            : []
        }
        onCopyText={copyText}
      />
      <LinkFactsModal
        open={Boolean(linkingFact)}
        anchorFact={linkingFact}
        allFacts={facts}
        onClose={() => setLinkingFact(null)}
        onLinkAsTimeline={handleLinkAsTimeline}
        onLinkAsRelated={handleLinkAsRelated}
        onMarkSuperseded={handleMarkSuperseded}
        onRestoreActive={handleRestoreActive}
      />
      <SettingsModal
        open={settingsOpen}
        config={config}
        facts={facts}
        source={source}
        searchSettings={searchSettings}
        onChangeSearchSettings={setSearchSettings}
        onAcronymsChanged={handleAcronymsChanged}
        onClose={() => setSettingsOpen(false)}
        onSaveConfig={handleSaveConfig}
      />

      {toast && (
        <div className="fixed bottom-5 right-5 z-50 rounded-xl border border-indigo-200 bg-white px-4 py-2.5 text-xs font-medium text-slate-900 shadow-xl dark:border-indigo-500/40 dark:bg-slate-900 dark:text-white">
          {toast}
        </div>
      )}
    </div>
  );
}

export default App;
