import React, { useMemo, useRef, useState } from 'react';
import {
  X,
  Upload,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  FileJson,
  Trash2,
  Sparkles,
} from 'lucide-react';
import { Doc, Fact, Folder, ImportFactInput } from '../types';
import {
  normalizeImportedItem,
  parseAttributeParts,
  parseStructuredValue,
  sanitizeImportedFact,
  VALUE_TEXT_SOFT_CAP,
} from '../lib/factFormat';
import { getMergedAcronyms, mineAcronymsFromText } from '../lib/railwayAcronyms';
import { FactValueDisplay } from './FactValueDisplay';

export interface BulkImportTarget {
  folderId: string | null;
  newFolderName?: string;
  docMode: 'auto-by-entity' | 'single-doc';
  docId?: string | null;
  newDocName?: string;
  acronymsToSave?: Record<string, string>;
}

export interface BulkImportItem {
  fact: ImportFactInput;
  supersedeId: string | null;
  supersedeBatchIndex: number | null;
}

interface Props {
  open: boolean;
  existingFacts: Fact[];
  folders: Folder[];
  docs: Doc[];
  onClose: () => void;
  onImport: (items: BulkImportItem[], target: BulkImportTarget) => Promise<void>;
}

const PREVIEW_LIMIT = 25;

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const BulkImportModal: React.FC<Props> = ({
  open,
  existingFacts,
  folders,
  docs,
  onClose,
  onImport,
}) => {
  const [rawJson, setRawJson] = useState('');
  const [uploadedFile, setUploadedFile] = useState<{ name: string; size: number } | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [showAllPreview, setShowAllPreview] = useState(false);
  const [autoSanitize, setAutoSanitize] = useState(true);
  const [includeAcronyms, setIncludeAcronyms] = useState(true);
  const [targetFolderId, setTargetFolderId] = useState<string>('');
  const [newFolderName, setNewFolderName] = useState('');
  const [docMode, setDocMode] = useState<'auto-by-entity' | 'single-doc'>('auto-by-entity');
  const [targetDocId, setTargetDocId] = useState<string>('');
  const [newDocName, setNewDocName] = useState('');
  const [parseError, setParseError] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [supersedeOverrides, setSupersedeOverrides] = useState<Record<number, boolean>>({});
  const fileInputRef = useRef<HTMLInputElement>(null);

  const { parsed, detectedAcronyms, explicitAcronymCount, error } = useMemo(() => {
    if (!rawJson.trim()) {
      return {
        parsed: [] as ImportFactInput[],
        detectedAcronyms: {} as Record<string, string>,
        explicitAcronymCount: 0,
        error: null as string | null,
      };
    }
    try {
      const cleaned = rawJson.trim().replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
      const data = JSON.parse(cleaned) as unknown;

      let rawItems: unknown[];
      const explicitAcronyms: Record<string, string> = {};

      if (Array.isArray(data)) {
        rawItems = data;
      } else if (data && typeof data === 'object') {
        const obj = data as Record<string, unknown>;
        if (obj.acronyms && typeof obj.acronyms === 'object' && !Array.isArray(obj.acronyms)) {
          for (const [k, v] of Object.entries(obj.acronyms as Record<string, unknown>)) {
            if (typeof v === 'string' && k.trim() && v.trim()) {
              explicitAcronyms[k.trim().toUpperCase()] = v.trim();
            }
          }
        }
        rawItems = Array.isArray(obj.facts) ? obj.facts : [data];
      } else {
        rawItems = [];
      }

      const items = rawItems
        .map((item) => normalizeImportedItem(item))
        .filter((item): item is ImportFactInput => item !== null);

      // Auto-mine `Full Term (ACRONYM)` pairs from attribute + context_note
      const mergedBase = { ...getMergedAcronyms(), ...explicitAcronyms };
      const mined: Record<string, string> = {};
      for (const item of items) {
        const foundAttr = mineAcronymsFromText(item.attribute, mergedBase);
        const foundNote = mineAcronymsFromText(item.context_note || '', { ...mergedBase, ...foundAttr });
        Object.assign(mined, foundAttr, foundNote);
        Object.assign(mergedBase, foundAttr, foundNote);
      }

      return {
        parsed: items,
        detectedAcronyms: { ...mined, ...explicitAcronyms },
        explicitAcronymCount: Object.keys(explicitAcronyms).length,
        error: null,
      };
    } catch (e) {
      return {
        parsed: [] as ImportFactInput[],
        detectedAcronyms: {} as Record<string, string>,
        explicitAcronymCount: 0,
        error: e instanceof Error ? e.message : 'Invalid JSON',
      };
    }
  }, [rawJson]);

  const { rows, sanitizeSummary } = useMemo(() => {
    const activeFacts = existingFacts.filter((f) => f.status === 'active');
    const summary = {
      currency: 0,
      attribute: 0,
      rankNormalized: 0,
      overflowSplit: 0,
      categoryCoerced: 0,
      stillLong: 0,
    };

    const lastBatchIndexByKey = new Map<string, number>();

    const mapped = parsed.map((rawItem, idx) => {
      const sanitized = autoSanitize ? sanitizeImportedFact(rawItem) : null;
      const item = sanitized ? sanitized.fact : rawItem;
      const warnings = sanitized ? sanitized.warnings : [];

      if (sanitized) {
        if (sanitized.changes.currency) summary.currency += 1;
        if (sanitized.changes.attribute) summary.attribute += 1;
        if (sanitized.changes.rankNormalized) summary.rankNormalized += 1;
        if (sanitized.changes.overflowSplit) summary.overflowSplit += 1;
        if (sanitized.changes.categoryCoerced) summary.categoryCoerced += 1;
      }
      if (item.value_text.length > VALUE_TEXT_SOFT_CAP && parseStructuredValue(item.value_text).kind !== 'json') {
        summary.stillLong += 1;
      }

      const targetKey = `${(item.supersedes_hint?.entity || item.entity).toLowerCase()}||${(item.supersedes_hint?.attribute || item.attribute).toLowerCase()}`;
      const ownKey = `${item.entity.toLowerCase()}||${item.attribute.toLowerCase()}`;

      // Prefer chaining onto an earlier row in the SAME batch (supports 2010 -> 2016 -> 2024 imports)
      const prevBatchIdx = lastBatchIndexByKey.get(targetKey);
      const supersedeBatchIndex =
        typeof prevBatchIdx === 'number' ? prevBatchIdx : null;

      const match =
        supersedeBatchIndex === null
          ? activeFacts.find(
              (f) =>
                `${f.entity.toLowerCase()}||${f.attribute.toLowerCase()}` === targetKey
            ) || null
          : null;

      const shouldSupersede =
        supersedeOverrides[idx] ?? Boolean(match || supersedeBatchIndex !== null);

      lastBatchIndexByKey.set(ownKey, idx);
      return {
        item,
        warnings,
        match,
        supersedeBatchIndex,
        shouldSupersede,
      };
    });

    return { rows: mapped, sanitizeSummary: summary };
  }, [parsed, existingFacts, supersedeOverrides, autoSanitize]);

  if (!open) return null;

  const displayError = importError || parseError || error;
  const visibleRows = showAllPreview ? rows : rows.slice(0, PREVIEW_LIMIT);
  const hiddenCount = Math.max(0, rows.length - visibleRows.length);

  const readJsonFile = async (file: File) => {
    setParseError(null);
    setImportError(null);
    if (!file.name.toLowerCase().endsWith('.json') && file.type && !file.type.includes('json')) {
      setParseError('Please upload a .json file.');
      return;
    }
    try {
      const text = await file.text();
      setRawJson(text);
      setUploadedFile({ name: file.name, size: file.size });
      setSupersedeOverrides({});
      setShowAllPreview(false);
    } catch (e) {
      setParseError(e instanceof Error ? e.message : 'Could not read file.');
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void readJsonFile(file);
    }
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void readJsonFile(file);
    }
  };

  const clearInput = () => {
    setRawJson('');
    setUploadedFile(null);
    setParseError(null);
    setImportError(null);
    setSupersedeOverrides({});
    setShowAllPreview(false);
  };

  const handleConfirm = async () => {
    if (rows.length === 0) return;
    setImporting(true);
    setImportError(null);
    try {
      await onImport(
        rows.map((r) => ({
          fact: r.item,
          supersedeId: r.shouldSupersede && r.match ? r.match.id : null,
          supersedeBatchIndex:
            r.shouldSupersede && r.supersedeBatchIndex !== null
              ? r.supersedeBatchIndex
              : null,
        })),
        {
          folderId: targetFolderId === '__new__' ? null : targetFolderId || null,
          newFolderName: targetFolderId === '__new__' ? newFolderName.trim() : undefined,
          docMode,
          docId: docMode === 'single-doc' && targetDocId !== '__new__' ? targetDocId || null : null,
          newDocName:
            docMode === 'single-doc' && targetDocId === '__new__' ? newDocName.trim() : undefined,
          acronymsToSave:
            includeAcronyms && Object.keys(detectedAcronyms).length > 0
              ? detectedAcronyms
              : undefined,
        }
      );
      clearInput();
      setNewFolderName('');
      setNewDocName('');
      onClose();
    } catch (e) {
      setImportError(e instanceof Error ? e.message : 'Import failed');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm dark:bg-black/70">
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <Upload className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Bulk JSON Import
            </h2>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Upload a <span className="font-mono text-indigo-600 dark:text-indigo-300">.json</span> file or paste the JSON array generated by your{' '}
            <span className="font-mono text-indigo-600 dark:text-indigo-300">fact-store-extractor</span> skill.
            Matching active facts are auto-detected so you can supersede them while preserving history.
          </p>

          {/* Destination Folder & Doc */}
          <div className="grid grid-cols-1 gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs sm:grid-cols-2 dark:border-slate-800 dark:bg-slate-950/50">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                Destination Folder
              </label>
              <select
                value={targetFolderId}
                onChange={(e) => setTargetFolderId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                <option value="">Unfiled</option>
                {folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
                <option value="__new__">+ Create new folder...</option>
              </select>
              {targetFolderId === '__new__' && (
                <input
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  placeholder="New folder name (e.g., MSOP 2018)"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              )}
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                Doc Grouping
              </label>
              <select
                value={docMode === 'auto-by-entity' ? '__auto__' : targetDocId || '__new__'}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === '__auto__') {
                    setDocMode('auto-by-entity');
                    setTargetDocId('');
                  } else {
                    setDocMode('single-doc');
                    setTargetDocId(val);
                  }
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                <option value="__auto__">Auto-group by entity (recommended)</option>
                {docs.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
                <option value="__new__">+ Single new doc...</option>
              </select>
              {docMode === 'single-doc' && targetDocId === '__new__' && (
                <input
                  value={newDocName}
                  onChange={(e) => setNewDocName(e.target.value)}
                  placeholder="New doc name (or uses filename)"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              )}
            </div>
          </div>

          {/* File Upload / Drag & Drop Zone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-5 text-center transition ${
              isDragging
                ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-500/10'
                : 'border-slate-300 bg-slate-50 hover:border-indigo-400 dark:border-slate-700 dark:bg-slate-950/60 dark:hover:border-indigo-500/60'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleFileChange}
              className="hidden"
            />
            {uploadedFile ? (
              <div className="flex w-full flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 text-slate-800 dark:text-slate-200">
                  <FileJson className="h-5 w-5 shrink-0 text-indigo-600 dark:text-indigo-400" />
                  <span className="font-medium">{uploadedFile.name}</span>
                  <span className="text-slate-500">({formatFileSize(uploadedFile.size)})</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    Replace file
                  </button>
                  <button
                    type="button"
                    onClick={clearInput}
                    title="Clear uploaded file"
                    className="rounded-lg p-1 text-slate-500 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/10 dark:hover:text-rose-300"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ) : (
              <>
                <FileJson className="mb-1.5 h-6 w-6 text-indigo-600 dark:text-indigo-400" />
                <p className="text-xs font-medium text-slate-700 dark:text-slate-200">
                  Drag &amp; drop a <span className="font-mono">.json</span> file here, or{' '}
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="font-semibold text-indigo-600 underline hover:text-indigo-500 dark:text-indigo-400"
                  >
                    browse your computer
                  </button>
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Supports flat, multi-level pipe-delimited, and nested JSON arrays
                </p>
              </>
            )}
          </div>

          <div className="flex items-center gap-3 text-[11px] uppercase tracking-wider text-slate-400 dark:text-slate-500">
            <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
            <span>or paste JSON directly</span>
            <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
          </div>

          <textarea
            value={uploadedFile ? (rawJson.length > 4000 ? `${rawJson.slice(0, 4000)}\n... (${rawJson.length.toLocaleString()} characters total — loaded from ${uploadedFile.name})` : rawJson) : rawJson}
            readOnly={Boolean(uploadedFile && rawJson.length > 4000)}
            onChange={(e) => {
              setUploadedFile(null);
              setParseError(null);
              setImportError(null);
              setRawJson(e.target.value);
            }}
            rows={6}
            placeholder='[{"entity": "WAP-7 / WAG-9", "attribute": "Wheel Diameter (New)", "value_text": "1,092 mm", ...}]'
            className="w-full rounded-xl border border-slate-300 bg-slate-50 p-3 font-mono text-xs text-slate-900 placeholder-slate-400 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder-slate-600"
          />

          {displayError && (
            <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>JSON parse error: {displayError}</span>
            </div>
          )}

          {Object.keys(detectedAcronyms).length > 0 && (
            <div className="space-y-1.5 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs dark:border-emerald-500/25 dark:bg-emerald-500/10">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex cursor-pointer items-center gap-2 font-medium text-emerald-900 dark:text-emerald-200">
                  <input
                    type="checkbox"
                    checked={includeAcronyms}
                    onChange={(e) => setIncludeAcronyms(e.target.checked)}
                    className="rounded border-emerald-400 bg-white text-emerald-600 dark:bg-slate-900"
                  />
                  <span>
                    Detected {Object.keys(detectedAcronyms).length} acronym
                    {Object.keys(detectedAcronyms).length === 1 ? '' : 's'}
                    {explicitAcronymCount > 0 ? ` (${explicitAcronymCount} from JSON)` : ' (auto-mined)'}
                  </span>
                </label>
              </div>
              {includeAcronyms && (
                <div className="flex flex-wrap gap-1.5 pt-0.5 text-[10px]">
                  {Object.entries(detectedAcronyms).map(([code, full]) => (
                    <span
                      key={code}
                      className="rounded-md bg-white px-1.5 py-0.5 text-slate-700 ring-1 ring-inset ring-emerald-200 dark:bg-slate-900/80 dark:text-slate-200 dark:ring-emerald-500/30"
                    >
                      <strong className="font-mono text-emerald-700 dark:text-emerald-300">{code}</strong>
                      {' → '}
                      {full}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {rows.length > 0 && (
            <div className="space-y-2.5">
              {/* Layer 2 Sanitizer Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50/70 px-3 py-2 text-xs dark:border-indigo-500/25 dark:bg-indigo-500/10">
                <label className="flex cursor-pointer items-center gap-2 font-medium text-indigo-900 dark:text-indigo-200">
                  <input
                    type="checkbox"
                    checked={autoSanitize}
                    onChange={(e) => setAutoSanitize(e.target.checked)}
                    className="rounded border-indigo-400 bg-white text-indigo-600 dark:bg-slate-900"
                  />
                  <Sparkles className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-300" />
                  <span>Auto-sanitize before import</span>
                </label>

                {autoSanitize && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                    {sanitizeSummary.currency > 0 && (
                      <span className="rounded bg-white px-1.5 py-0.5 font-medium text-slate-700 ring-1 ring-inset ring-slate-200 dark:bg-slate-900/70 dark:text-slate-300 dark:ring-slate-700">
                        {sanitizeSummary.currency} currency cleaned
                      </span>
                    )}
                    {sanitizeSummary.rankNormalized > 0 && (
                      <span className="rounded bg-white px-1.5 py-0.5 font-medium text-slate-700 ring-1 ring-inset ring-slate-200 dark:bg-slate-900/70 dark:text-slate-300 dark:ring-slate-700">
                        {sanitizeSummary.rankNormalized} rank ladders normalized
                      </span>
                    )}
                    {sanitizeSummary.attribute > 0 && (
                      <span className="rounded bg-white px-1.5 py-0.5 font-medium text-slate-700 ring-1 ring-inset ring-slate-200 dark:bg-slate-900/70 dark:text-slate-300 dark:ring-slate-700">
                        {sanitizeSummary.attribute} sub-codes deduped
                      </span>
                    )}
                    {sanitizeSummary.overflowSplit > 0 && (
                      <span className="rounded bg-amber-100 px-1.5 py-0.5 font-medium text-amber-800 dark:bg-amber-500/20 dark:text-amber-200">
                        {sanitizeSummary.overflowSplit} overflow split to notes
                      </span>
                    )}
                    {sanitizeSummary.categoryCoerced > 0 && (
                      <span className="rounded bg-amber-100 px-1.5 py-0.5 font-medium text-amber-800 dark:bg-amber-500/20 dark:text-amber-200">
                        {sanitizeSummary.categoryCoerced} category → General
                      </span>
                    )}
                    {sanitizeSummary.stillLong > 0 && (
                      <span className="rounded bg-slate-200 px-1.5 py-0.5 font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        {sanitizeSummary.stillLong} &gt;{VALUE_TEXT_SOFT_CAP} chars
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
                <span>
                  Preview ({rows.length} fact{rows.length === 1 ? '' : 's'} ready)
                </span>
                <span>
                  {
                    rows.filter(
                      (r) => r.shouldSupersede && (r.match || r.supersedeBatchIndex !== null)
                    ).length
                  }{' '}
                  will supersede / chain
                </span>
              </div>
              <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
                {visibleRows.map(
                  ({ item, warnings, match, supersedeBatchIndex, shouldSupersede }, idx) => {
                  const { badge, title } = parseAttributeParts(item.attribute);
                  const parsedVal = parseStructuredValue(item.value_text);
                  const isStructured = parsedVal.kind !== 'simple' || item.value_text.length > 45;

                  return (
                    <div
                      key={idx}
                      className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-950/70"
                    >
                      <div className={isStructured ? 'space-y-2' : 'flex flex-wrap items-center justify-between gap-2'}>
                        <div className="min-w-0 flex-1">
                          <span className="font-semibold text-indigo-700 dark:text-indigo-300">{item.entity}</span>
                          <span className="mx-1.5 text-slate-400 dark:text-slate-500">/</span>
                          {badge && (
                            <span className="mr-1.5 rounded bg-indigo-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-200">
                              {badge}
                            </span>
                          )}
                          <span className="text-slate-800 dark:text-slate-200">{title}</span>
                          {parsedVal.kind === 'tiered' && (
                            <span className="ml-2 rounded bg-slate-200 px-1.5 py-0.5 text-[10px] text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                              {parsedVal.tiers.length} levels
                            </span>
                          )}
                          {parsedVal.kind === 'json' && (
                            <span className="ml-2 rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] text-indigo-700 dark:bg-slate-800 dark:text-indigo-300">
                              JSON
                            </span>
                          )}
                        </div>
                        <FactValueDisplay
                          valueText={item.value_text}
                          compact
                          onCopyText={(t) => navigator.clipboard.writeText(t)}
                        />
                      </div>
                      {warnings.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1.5 text-[10px] text-amber-700 dark:text-amber-300">
                          {warnings.map((w, wi) => (
                            <span
                              key={wi}
                              className="rounded bg-amber-100/80 px-1.5 py-0.5 dark:bg-amber-500/15"
                            >
                              {w}
                            </span>
                          ))}
                        </div>
                      )}
                      {supersedeBatchIndex !== null && (
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-indigo-800 dark:border-indigo-500/30 dark:bg-indigo-500/10 dark:text-indigo-200">
                          <div className="flex items-center gap-1.5">
                            <span>Chains after row #{supersedeBatchIndex + 1}</span>
                            <ArrowRight className="h-3 w-3 shrink-0" />
                            <span className="font-mono font-semibold">
                              {item.effective_date || 'latest'}
                            </span>
                          </div>
                          <label className="flex cursor-pointer items-center gap-1.5 text-[11px]">
                            <input
                              type="checkbox"
                              checked={shouldSupersede}
                              onChange={(e) =>
                                setSupersedeOverrides((prev) => ({
                                  ...prev,
                                  [idx]: e.target.checked,
                                }))
                              }
                              className="rounded border-indigo-400 bg-white text-indigo-600 dark:bg-slate-900"
                            />
                            <span>Link as revision chain</span>
                          </label>
                        </div>
                      )}
                      {match && (
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                          <div className="flex items-center gap-1.5">
                            <span>Existing active:</span>
                            <span className="max-w-[180px] truncate font-mono line-through opacity-75">{match.value_text}</span>
                            <ArrowRight className="h-3 w-3 shrink-0" />
                            <span className="max-w-[180px] truncate font-mono font-semibold">{item.value_text}</span>
                          </div>
                          <label className="flex cursor-pointer items-center gap-1.5 text-[11px]">
                            <input
                              type="checkbox"
                              checked={shouldSupersede}
                              onChange={(e) =>
                                setSupersedeOverrides((prev) => ({ ...prev, [idx]: e.target.checked }))
                              }
                              className="rounded border-amber-400 bg-white text-amber-500 dark:bg-slate-900"
                            />
                            <span>Mark old as superseded</span>
                          </label>
                        </div>
                      )}
                    </div>
                  );
                })}
                {hiddenCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowAllPreview(true)}
                    className="w-full rounded-xl border border-slate-200 bg-white py-2 text-xs font-medium text-indigo-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950/60 dark:text-indigo-300 dark:hover:bg-slate-800/60"
                  >
                    Show all {rows.length} facts (+{hiddenCount} more)
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <button
            onClick={onClose}
            className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            onClick={handleConfirm}
            disabled={rows.length === 0 || importing}
            className="flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-40"
          >
            <CheckCircle2 className="h-4 w-4" />
            <span>{importing ? 'Importing...' : `Import ${rows.length} Fact${rows.length === 1 ? '' : 's'}`}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
