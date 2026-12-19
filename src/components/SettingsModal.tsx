import React, { useState } from 'react';
import { X, Database, Download, Check, Copy, SlidersHorizontal, BookA, Plus, Trash2 } from 'lucide-react';
import { Fact, SupabaseConfig } from '../types';
import { KeywordStrictness, SearchSettings } from '../lib/searchSettings';
import {
  loadCustomAcronyms,
  RAILWAY_ACRONYMS,
  saveCustomAcronyms,
  upsertCustomAcronyms,
} from '../lib/railwayAcronyms';

interface Props {
  open: boolean;
  config: SupabaseConfig;
  facts: Fact[];
  source: 'supabase' | 'local';
  searchSettings: SearchSettings;
  onChangeSearchSettings: (next: SearchSettings) => void;
  onAcronymsChanged: (changedCodes: string[], fullCustomMap: Record<string, string>) => void;
  onClose: () => void;
  onSaveConfig: (cfg: SupabaseConfig) => Promise<void>;
}

const KEYWORD_MODE_HELP: Record<KeywordStrictness, string> = {
  exact: 'Requires all words with exact/prefix match — fewest near-matches.',
  balanced: 'Requires all words with light typo tolerance (recommended).',
  broad: 'Matches any word with higher fuzzy tolerance.',
};

export const SettingsModal: React.FC<Props> = ({
  open,
  config,
  facts,
  source,
  searchSettings,
  onChangeSearchSettings,
  onAcronymsChanged,
  onClose,
  onSaveConfig,
}) => {
  const [url, setUrl] = useState(config.url);
  const [anonKey, setAnonKey] = useState(config.anonKey);
  const [saving, setSaving] = useState(false);
  const [copiedEnv, setCopiedEnv] = useState(false);

  const [customAcronyms, setCustomAcronyms] = useState<Record<string, string>>(() =>
    loadCustomAcronyms()
  );
  const [newCode, setNewCode] = useState('');
  const [newExpansion, setNewExpansion] = useState('');

  if (!open) return null;

  const handleAddAcronym = (e: React.FormEvent) => {
    e.preventDefault();
    const code = newCode.trim().toUpperCase();
    const expansion = newExpansion.trim();
    if (!code || !expansion) return;
    const changed = upsertCustomAcronyms({ [code]: expansion });
    const next = loadCustomAcronyms();
    setCustomAcronyms(next);
    setNewCode('');
    setNewExpansion('');
    onAcronymsChanged(changed.length > 0 ? changed : [code], next);
  };

  const handleDeleteAcronym = (code: string) => {
    const next = { ...customAcronyms };
    delete next[code];
    saveCustomAcronyms(next);
    setCustomAcronyms(next);
    onAcronymsChanged([code], next);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSaveConfig({ url: url.trim(), anonKey: anonKey.trim() });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleExport = () => {
    const blob = new Blob([JSON.stringify(facts, null, 2)], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `fact-store-backup-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  const copyEnvSnippet = () => {
    navigator.clipboard.writeText(`VITE_SUPABASE_URL=${url}\nVITE_SUPABASE_ANON_KEY=${anonKey}`);
    setCopiedEnv(true);
    setTimeout(() => setCopiedEnv(false), 1800);
  };

  const modeBtnClass = (active: boolean) =>
    `flex-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
      active
        ? 'bg-indigo-600 text-white shadow-sm'
        : 'text-slate-600 hover:bg-slate-200/70 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200'
    }`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm dark:bg-black/70">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Database className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Settings &amp; Backup
            </h2>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="max-h-[80vh] space-y-5 overflow-y-auto p-5 text-xs">
          {/* Search Matching Thresholds */}
          <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
              <SlidersHorizontal className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              <span>Search Match Threshold</span>
            </div>

            <div>
              <label className="mb-1.5 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                Keyword Strictness
              </label>
              <div className="flex gap-1 rounded-xl bg-slate-200/70 p-1 dark:bg-slate-900">
                {(
                  [
                    { id: 'exact', label: 'Exact' },
                    { id: 'balanced', label: 'Balanced' },
                    { id: 'broad', label: 'Broad' },
                  ] as Array<{ id: KeywordStrictness; label: string }>
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() =>
                      onChangeSearchSettings({ ...searchSettings, keywordMode: m.id })
                    }
                    className={modeBtnClass(searchSettings.keywordMode === m.id)}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
              <p className="mt-1 text-[11px] text-slate-500">
                {KEYWORD_MODE_HELP[searchSettings.keywordMode]}
              </p>
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between text-[11px]">
                <label className="font-medium text-slate-600 dark:text-slate-400">
                  Semantic Min Match %
                </label>
                <span className="font-mono font-semibold text-indigo-700 dark:text-indigo-300">
                  {Math.round(searchSettings.semanticThreshold * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={35}
                max={90}
                step={1}
                value={Math.round(searchSettings.semanticThreshold * 100)}
                onChange={(e) =>
                  onChangeSearchSettings({
                    ...searchSettings,
                    semanticThreshold: Number(e.target.value) / 100,
                  })
                }
                aria-label="Semantic minimum match percentage"
                className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-slate-300 accent-indigo-600 dark:bg-slate-700 dark:accent-indigo-500"
              />
              <div className="mt-0.5 flex justify-between text-[10px] text-slate-500">
                <span>35% (More results)</span>
                <span>58% BGE rec.</span>
                <span>90% (Strict)</span>
              </div>
            </div>
          </div>

          {/* Manual Railway Acronyms Manager */}
          <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
                <BookA className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                <span>Railway Acronyms</span>
              </div>
              <span className="font-mono text-[10px] text-slate-500">
                {Object.keys(RAILWAY_ACRONYMS).length} base ·{' '}
                {Object.keys(customAcronyms).length} custom
              </span>
            </div>

            <form onSubmit={handleAddAcronym} className="flex flex-wrap gap-1.5 sm:flex-nowrap">
              <input
                value={newCode}
                onChange={(e) => setNewCode(e.target.value)}
                placeholder="CODE (e.g. RELHS)"
                className="w-28 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs uppercase text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
              <input
                value={newExpansion}
                onChange={(e) => setNewExpansion(e.target.value)}
                placeholder="Full term (e.g. Retired Employees Health Scheme)"
                className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
              <button
                type="submit"
                disabled={!newCode.trim() || !newExpansion.trim()}
                className="flex shrink-0 items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add</span>
              </button>
            </form>

            {Object.keys(customAcronyms).length > 0 && (
              <div className="max-h-36 space-y-1 overflow-y-auto pr-1">
                {Object.entries(customAcronyms)
                  .sort(([a], [b]) => a.localeCompare(b))
                  .map(([code, expansion]) => (
                    <div
                      key={code}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] dark:border-slate-800 dark:bg-slate-900"
                    >
                      <div className="min-w-0 truncate">
                        <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-300">
                          {code}
                        </span>
                        <span className="mx-1.5 text-slate-400">→</span>
                        <span className="text-slate-700 dark:text-slate-300">{expansion}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteAcronym(code)}
                        title={`Remove ${code}`}
                        className="shrink-0 rounded p-0.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/10 dark:hover:text-rose-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
              </div>
            )}
          </div>

          {/* Supabase Connection & Backup */}
          <form onSubmit={handleSave} className="space-y-3.5">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
              Current mode:{' '}
              <span
                className={
                  source === 'supabase'
                    ? 'font-semibold text-emerald-600 dark:text-emerald-400'
                    : 'font-semibold text-amber-600 dark:text-amber-400'
                }
              >
                {source === 'supabase' ? 'Connected to Supabase (0 ms RAM cache)' : 'Local Browser Storage'}
              </span>
            </div>

            <div>
              <label className="mb-1 block text-slate-600 dark:text-slate-400">
                Supabase Project URL
              </label>
              <input
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://xxxxx.supabase.co"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-slate-600 dark:text-slate-400">
                Supabase Anon Public Key
              </label>
              <input
                value={anonKey}
                onChange={(e) => setAnonKey(e.target.value)}
                placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleExport}
                  className="flex items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-2 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Export JSON</span>
                </button>
                <button
                  type="button"
                  onClick={copyEnvSnippet}
                  className="flex items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-2 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  {copiedEnv ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>Copy .env</span>
                </button>
              </div>
              <button
                type="submit"
                disabled={saving}
                className="rounded-xl bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-500 disabled:opacity-40"
              >
                {saving ? 'Syncing...' : 'Save & Sync'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
