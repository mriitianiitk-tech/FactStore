import React, { useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Cpu,
  FileText,
  Folder as FolderIcon,
  FolderPlus,
  Minus,
  Trash2,
  X,
} from 'lucide-react';
import { Doc, Folder } from '../types';
import { formatBytes, MemoryStats } from '../lib/memory';

interface FolderSidebarProps {
  open: boolean;
  onCloseMobile: () => void;
  folders: Folder[];
  docs: Doc[];
  selectedDocIds: string[];
  loadedActiveCount: number;
  loadingDocs: boolean;
  memoryStats: MemoryStats;
  onToggleDoc: (docId: string) => void;
  onToggleFolderDocs: (docIds: string[], select: boolean) => void;
  onSelectAllDocs: () => void;
  onClearAllDocs: () => void;
  onCreateFolder: (name: string) => Promise<void>;
  onDeleteFolder: (folderId: string) => Promise<void>;
  onMoveDoc: (docId: string, folderId: string | null) => Promise<void>;
  onDeleteDoc: (docId: string) => Promise<void>;
}

const CheckboxIcon: React.FC<{ state: 'all' | 'some' | 'none' }> = ({ state }) => {
  if (state === 'all') {
    return (
      <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded border border-indigo-600 bg-indigo-600 text-white">
        <Check className="h-3 w-3 stroke-[2.5]" />
      </span>
    );
  }
  if (state === 'some') {
    return (
      <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded border border-indigo-500 bg-indigo-50 text-indigo-600 dark:bg-indigo-500/20 dark:text-indigo-300">
        <Minus className="h-3 w-3 stroke-[2.5]" />
      </span>
    );
  }
  return (
    <span className="h-4 w-4 shrink-0 rounded border border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-900" />
  );
};

export const FolderSidebar: React.FC<FolderSidebarProps> = ({
  open,
  onCloseMobile,
  folders,
  docs,
  selectedDocIds,
  loadedActiveCount,
  loadingDocs,
  memoryStats,
  onToggleDoc,
  onToggleFolderDocs,
  onSelectAllDocs,
  onClearAllDocs,
  onCreateFolder,
  onDeleteFolder,
  onMoveDoc,
  onDeleteDoc,
}) => {
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({});
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [savingFolder, setSavingFolder] = useState(false);

  if (!open) return null;

  const selectedSet = new Set(selectedDocIds);
  const unfiledDocs = docs.filter((d) => !d.folder_id);

  const isFolderExpanded = (id: string) => expandedFolders[id] ?? true;

  const handleToggleExpand = (id: string) => {
    setExpandedFolders((prev) => ({ ...prev, [id]: !isFolderExpanded(id) }));
  };

  const handleCreateFolderSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newFolderName.trim();
    if (!trimmed) return;
    setSavingFolder(true);
    try {
      await onCreateFolder(trimmed);
      setNewFolderName('');
      setCreatingFolder(false);
    } finally {
      setSavingFolder(false);
    }
  };

  const renderDocRow = (doc: Doc) => {
    const checked = selectedSet.has(doc.id);
    const count = doc.fact_count ?? 0;

    return (
      <div
        key={doc.id}
        className={`group/doc flex items-center justify-between gap-1.5 rounded-lg px-2 py-1.5 text-xs transition ${
          checked
            ? 'bg-indigo-50/80 text-slate-900 dark:bg-indigo-500/10 dark:text-slate-100'
            : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800/60'
        }`}
      >
        <button
          type="button"
          onClick={() => onToggleDoc(doc.id)}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
          title={checked ? 'Unload from RAM' : 'Load into RAM'}
        >
          <CheckboxIcon state={checked ? 'all' : 'none'} />
          <FileText
            className={`h-3.5 w-3.5 shrink-0 ${
              checked ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-400 dark:text-slate-500'
            }`}
          />
          <span className="truncate font-medium">{doc.name}</span>
        </button>

        <div className="flex shrink-0 items-center gap-1">
          <span className="rounded bg-slate-200/80 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 dark:bg-slate-800 dark:text-slate-400">
            {count}
          </span>
          {folders.length > 0 && (
            <select
              value={doc.folder_id ?? ''}
              onChange={(e) => {
                void onMoveDoc(doc.id, e.target.value || null);
              }}
              onClick={(e) => e.stopPropagation()}
              title="Move doc to folder"
              aria-label={`Move ${doc.name} to folder`}
              className="hidden max-w-[18px] cursor-pointer rounded border-0 bg-transparent text-[10px] text-slate-400 focus:outline-none group-hover/doc:block"
            >
              <option value="">Unfiled</option>
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={() => {
              if (window.confirm(`Delete doc "${doc.name}" and its facts?`)) {
                void onDeleteDoc(doc.id);
              }
            }}
            title="Delete doc"
            className="hidden rounded p-0.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 group-hover/doc:block dark:hover:bg-rose-500/10 dark:hover:text-rose-300"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
      </div>
    );
  };

  const renderFolderGroup = (folder: Folder) => {
    const folderDocs = docs.filter((d) => d.folder_id === folder.id);
    const expanded = isFolderExpanded(folder.id);
    const selectedInFolder = folderDocs.filter((d) => selectedSet.has(d.id)).length;
    const totalCount = folderDocs.reduce((sum, d) => sum + (d.fact_count ?? 0), 0);
    const checkState: 'all' | 'some' | 'none' =
      folderDocs.length === 0 || selectedInFolder === 0
        ? 'none'
        : selectedInFolder === folderDocs.length
        ? 'all'
        : 'some';

    return (
      <div key={folder.id} className="space-y-0.5">
        <div className="group/folder flex items-center justify-between gap-1 rounded-lg px-1.5 py-1.5 hover:bg-slate-100 dark:hover:bg-slate-800/60">
          <div className="flex min-w-0 flex-1 items-center gap-1">
            <button
              type="button"
              onClick={() => handleToggleExpand(folder.id)}
              className="rounded p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            >
              {expanded ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={() =>
                onToggleFolderDocs(
                  folderDocs.map((d) => d.id),
                  checkState !== 'all'
                )
              }
              disabled={folderDocs.length === 0}
              className="flex min-w-0 flex-1 items-center gap-2 text-left text-xs font-semibold text-slate-800 disabled:opacity-50 dark:text-slate-200"
            >
              <CheckboxIcon state={checkState} />
              <FolderIcon className="h-3.5 w-3.5 shrink-0 text-amber-500 dark:text-amber-400" />
              <span className="truncate">{folder.name}</span>
            </button>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <span className="font-mono text-[10px] text-slate-500">{totalCount}</span>
            <button
              type="button"
              onClick={() => {
                if (
                  window.confirm(
                    `Delete folder "${folder.name}"? Docs inside will move to Unfiled.`
                  )
                ) {
                  void onDeleteFolder(folder.id);
                }
              }}
              title="Delete folder"
              className="hidden rounded p-0.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 group-hover/folder:block dark:hover:bg-rose-500/10 dark:hover:text-rose-300"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        </div>

        {expanded && (
          <div className="ml-4 space-y-0.5 border-l border-slate-200 pl-2 dark:border-slate-800">
            {folderDocs.length === 0 ? (
              <p className="px-2 py-1 text-[11px] italic text-slate-400 dark:text-slate-600">
                No docs yet
              </p>
            ) : (
              folderDocs.map(renderDocRow)
            )}
          </div>
        )}
      </div>
    );
  };

  const sidebarContent = (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-slate-200 px-3 py-3 dark:border-slate-800">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
          <Cpu className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
          <span>Memory Scope</span>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          title="Collapse sidebar"
          className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 lg:hidden dark:hover:bg-slate-800 dark:hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Loaded in RAM status */}
      <div className="border-b border-slate-200 px-3 py-2.5 dark:border-slate-800">
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-medium text-slate-700 dark:text-slate-300">
            {selectedDocIds.length} / {docs.length} docs in RAM
          </span>
          <span className="font-mono text-indigo-600 dark:text-indigo-300">
            {loadingDocs ? 'loading…' : `${loadedActiveCount} facts`}
          </span>
        </div>

        {/* RAM Memory Telemetry */}
        <div className="mt-2 space-y-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[10px] dark:border-slate-800 dark:bg-slate-900/70">
          <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
            <span>Loaded data</span>
            <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
              {formatBytes(memoryStats.dataBytes)}
            </span>
          </div>
          {memoryStats.embeddingBytes > 0 && (
            <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
              <span>Embeddings</span>
              <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-300">
                {formatBytes(memoryStats.embeddingBytes)}
              </span>
            </div>
          )}
          {memoryStats.jsHeapUsedBytes !== null && (
            <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
              <span>JS Heap</span>
              <span className="font-mono font-semibold text-indigo-700 dark:text-indigo-300">
                {formatBytes(memoryStats.jsHeapUsedBytes)}
              </span>
            </div>
          )}
        </div>
        <div className="mt-2 flex items-center gap-1.5">
          <button
            type="button"
            onClick={onSelectAllDocs}
            className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            All
          </button>
          <button
            type="button"
            onClick={onClearAllDocs}
            className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            None
          </button>
          <button
            type="button"
            onClick={() => setCreatingFolder((c) => !c)}
            title="New folder"
            className="flex items-center justify-center rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <FolderPlus className="h-3.5 w-3.5" />
          </button>
        </div>

        {creatingFolder && (
          <form onSubmit={handleCreateFolderSubmit} className="mt-2 flex gap-1.5">
            <input
              autoFocus
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="Folder name..."
              className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            <button
              type="submit"
              disabled={savingFolder || !newFolderName.trim()}
              className="rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-500 disabled:opacity-40"
            >
              Add
            </button>
          </form>
        )}
      </div>

      {/* Folder & Doc Tree */}
      <div className="flex-1 space-y-2 overflow-y-auto p-2.5">
        {folders.map(renderFolderGroup)}

        {unfiledDocs.length > 0 && (
          <div className="space-y-0.5">
            <div className="flex items-center justify-between px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              <span>Unfiled</span>
              <span className="font-mono">
                {unfiledDocs.reduce((sum, d) => sum + (d.fact_count ?? 0), 0)}
              </span>
            </div>
            <div className="space-y-0.5">{unfiledDocs.map(renderDocRow)}</div>
          </div>
        )}

        {docs.length === 0 && folders.length === 0 && (
          <p className="px-2 py-6 text-center text-xs text-slate-500">
            No docs yet. Import JSON or add a fact to create your first doc.
          </p>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Sticky Left Rail */}
      <aside className="hidden w-64 shrink-0 border-r border-slate-200 bg-white/80 lg:block dark:border-slate-800/80 dark:bg-slate-950/60">
        <div className="sticky top-[57px] h-[calc(100vh-57px)]">{sidebarContent}</div>
      </aside>

      {/* Mobile Slide-Over Drawer */}
      <div className="fixed inset-0 z-40 flex lg:hidden">
        <div
          className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs dark:bg-black/60"
          onClick={onCloseMobile}
        />
        <aside className="relative z-50 h-full w-72 max-w-[85vw] border-r border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950">
          {sidebarContent}
        </aside>
      </div>
    </>
  );
};
