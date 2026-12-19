import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  Check,
  Clock,
  Link2,
  RotateCcw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { Fact } from '../types';
import { findTopSimilarFacts } from '../lib/semantic';

interface LinkFactsModalProps {
  open: boolean;
  anchorFact: Fact | null;
  allFacts: Fact[];
  onClose: () => void;
  onLinkAsTimeline: (factIds: string[]) => Promise<void>;
  onLinkAsRelated: (factIds: string[]) => Promise<void>;
  onMarkSuperseded: (factId: string, replacedById: string | null) => Promise<void>;
  onRestoreActive: (factId: string) => Promise<void>;
}

export const LinkFactsModal: React.FC<LinkFactsModalProps> = ({
  open,
  anchorFact,
  allFacts,
  onClose,
  onLinkAsTimeline,
  onLinkAsRelated,
  onMarkSuperseded,
  onRestoreActive,
}) => {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [filterQuery, setFilterQuery] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open && anchorFact) {
      setSelectedIds([]);
      setFilterQuery('');
    }
  }, [open, anchorFact]);

  const topSimilar = useMemo(() => {
    if (!anchorFact) return [];
    return findTopSimilarFacts(anchorFact, allFacts, 5);
  }, [anchorFact, allFacts]);

  const filteredCandidates = useMemo(() => {
    if (!anchorFact) return [];
    const q = filterQuery.trim().toLowerCase();
    if (!q) return [];
    return allFacts
      .filter((f) => f.id !== anchorFact.id)
      .filter((f) => {
        const hay = `${f.entity} ${f.attribute} ${f.value_text} ${(f.aliases || []).join(' ')} ${f.effective_date || ''}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 12);
  }, [anchorFact, allFacts, filterQuery]);

  if (!open || !anchorFact) return null;

  const toggleId = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const selectedCount = selectedIds.length;
  const totalSelectedIds = [anchorFact.id, ...selectedIds];
  const singleReplacementId = selectedIds.length === 1 ? selectedIds[0] : null;
  const usingSemantic = topSimilar[0]?.method === 'semantic';

  const runAction = async (fn: () => Promise<void>) => {
    setSaving(true);
    try {
      await fn();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const renderCandidateRow = (fact: Fact, badgeText?: string) => {
    const checked = selectedIds.includes(fact.id);
    const alreadyInChain =
      anchorFact.chain_id && fact.chain_id === anchorFact.chain_id;
    const alreadyRelated =
      anchorFact.related_group_id &&
      fact.related_group_id === anchorFact.related_group_id;

    return (
      <button
        key={fact.id}
        type="button"
        onClick={() => toggleId(fact.id)}
        className={`flex w-full items-start gap-2.5 rounded-xl border p-2.5 text-left text-xs transition ${
          checked
            ? 'border-indigo-500 bg-indigo-50/80 dark:border-indigo-500/60 dark:bg-indigo-500/15'
            : 'border-slate-200 bg-slate-50/60 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950/60 dark:hover:border-slate-700'
        }`}
      >
        <span
          className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
            checked
              ? 'border-indigo-600 bg-indigo-600 text-white'
              : 'border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-900'
          }`}
        >
          {checked && <Check className="h-3 w-3 stroke-[2.5]" />}
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-indigo-700 dark:text-indigo-300">
              {fact.entity}
            </span>
            {fact.effective_date && (
              <span className="font-mono text-[10px] text-slate-500">
                {fact.effective_date}
              </span>
            )}
            {fact.status === 'superseded' && (
              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
                Superseded
              </span>
            )}
            {alreadyInChain && (
              <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[9px] font-semibold text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-200">
                In timeline
              </span>
            )}
            {alreadyRelated && (
              <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-200">
                Related
              </span>
            )}
            {badgeText && (
              <span className="ml-auto rounded bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                {badgeText}
              </span>
            )}
          </div>
          <p className="mt-0.5 truncate font-medium text-slate-800 dark:text-slate-200">
            {fact.attribute}
          </p>
          <p className="mt-0.5 truncate font-mono text-[11px] text-slate-500">
            {fact.value_text}
          </p>
        </div>
      </button>
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm dark:bg-black/70">
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Link2 className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Link Facts / Supersede
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* Anchor Fact */}
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-3 text-xs dark:border-indigo-500/30 dark:bg-indigo-500/10">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded bg-indigo-600 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-white">
                Selected
              </span>
              <span className="font-semibold text-indigo-700 dark:text-indigo-300">
                {anchorFact.entity}
              </span>
              {anchorFact.effective_date && (
                <span className="font-mono text-[10px] text-slate-500">
                  {anchorFact.effective_date}
                </span>
              )}
              {anchorFact.status === 'superseded' && (
                <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
                  Superseded
                </span>
              )}
            </div>
            <p className="mt-1 font-semibold text-slate-900 dark:text-white">
              {anchorFact.attribute}
            </p>
            <p className="mt-0.5 truncate font-mono text-[11px] text-slate-600 dark:text-slate-300">
              {anchorFact.value_text}
            </p>
          </div>

          {/* Search more facts */}
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={filterQuery}
              onChange={(e) => setFilterQuery(e.target.value)}
              placeholder="Search any other loaded fact to link..."
              className="w-full rounded-xl border border-slate-300 bg-slate-50 py-2 pl-9 pr-3 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          {filterQuery.trim() ? (
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Search Results ({filteredCandidates.length})
              </div>
              {filteredCandidates.length === 0 ? (
                <p className="py-4 text-center text-xs text-slate-500">
                  No matching facts in loaded docs.
                </p>
              ) : (
                filteredCandidates.map((f) => renderCandidateRow(f))
              )}
            </div>
          ) : (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <span className="flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5 text-emerald-500" />
                  Top {topSimilar.length} Most Similar
                </span>
                <span className="font-normal normal-case text-slate-400">
                  {usingSemantic ? 'via bge-small-en-v1.5' : 'via instant word match'}
                </span>
              </div>
              {topSimilar.length === 0 ? (
                <p className="py-4 text-center text-xs text-slate-500">
                  Load more facts to see linking suggestions.
                </p>
              ) : (
                topSimilar.map(({ fact, score }) =>
                  renderCandidateRow(
                    fact,
                    score > 0 ? `${Math.round(score * 100)}%` : undefined
                  )
                )
              )}
            </div>
          )}
        </div>

        {/* Action Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div>
            {anchorFact.status === 'active' ? (
              <button
                type="button"
                disabled={saving}
                onClick={() =>
                  void runAction(() =>
                    onMarkSuperseded(anchorFact.id, singleReplacementId)
                  )
                }
                className="flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800 hover:bg-amber-100 disabled:opacity-40 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300 dark:hover:bg-amber-500/20"
              >
                <Archive className="h-3.5 w-3.5" />
                <span>
                  {singleReplacementId ? 'Supersede by selected' : 'Mark Superseded'}
                </span>
              </button>
            ) : (
              <button
                type="button"
                disabled={saving}
                onClick={() => void runAction(() => onRestoreActive(anchorFact.id))}
                className="flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800 hover:bg-emerald-100 disabled:opacity-40 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Restore Active</span>
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={saving || selectedCount === 0}
              onClick={() =>
                void runAction(() => onLinkAsRelated(totalSelectedIds))
              }
              className="flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Link2 className="h-3.5 w-3.5" />
              <span>Link as Related ({selectedCount + 1})</span>
            </button>
            <button
              type="button"
              disabled={saving || selectedCount === 0}
              onClick={() =>
                void runAction(() => onLinkAsTimeline(totalSelectedIds))
              }
              className="flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-40"
            >
              <Clock className="h-3.5 w-3.5" />
              <span>Link as Timeline ({selectedCount + 1})</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
