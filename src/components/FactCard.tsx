import React, { useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  GitBranch,
  Link2,
  Pencil,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { Fact } from '../types';
import {
  isMultiLevelFact,
  parseAttributeParts,
  parseContextSections,
} from '../lib/factFormat';
import { hasHighlightMatch, highlightText } from '../lib/highlight';
import { FactValueDisplay } from './FactValueDisplay';

interface FactCardProps {
  fact: Fact;
  isSelected: boolean;
  isCopiedAll: boolean;
  highlightQuery?: string;
  highlightTerms?: string[];
  semanticScore?: number;
  revisionCount?: number;
  relatedCount?: number;
  onMouseEnter: () => void;
  onCopyAll: (fact: Fact) => void;
  onCopyText: (text: string, label?: string) => void;
  onFilterAlias: (alias: string) => void;
  onOpenTimeline?: (fact: Fact) => void;
  onOpenRelated?: (fact: Fact) => void;
  onOpenLink?: (fact: Fact) => void;
  onEdit: (fact: Fact) => void;
  onRevise: (fact: Fact) => void;
  onDelete: (id: string) => void;
}

export const FactCard: React.FC<FactCardProps> = ({
  fact,
  isSelected,
  isCopiedAll,
  highlightQuery,
  highlightTerms,
  semanticScore,
  revisionCount = 1,
  relatedCount = 1,
  onMouseEnter,
  onCopyAll,
  onCopyText,
  onFilterAlias,
  onOpenTimeline,
  onOpenRelated,
  onOpenLink,
  onEdit,
  onRevise,
  onDelete,
}) => {
  const isSuperseded = fact.status === 'superseded';
  const expandedLayout = isMultiLevelFact(fact);
  const { badge: itemBadge, title: attrTitle } = parseAttributeParts(fact.attribute);
  const contextSections = parseContextSections(fact.context_note);
  const hasLongContext =
    contextSections.length > 1 || (fact.context_note?.length ?? 0) > 160;

  const noteMatchesSearch = Boolean(
    highlightQuery &&
      highlightQuery.trim() &&
      hasHighlightMatch(fact.context_note, highlightQuery, highlightTerms)
  );

  // Manual toggle override resets whenever the search query changes
  const [manualContextOpen, setManualContextOpen] = useState<boolean | null>(null);
  useEffect(() => {
    setManualContextOpen(null);
  }, [highlightQuery]);

  const showContext =
    manualContextOpen !== null
      ? manualContextOpen
      : noteMatchesSearch || !hasLongContext;

  const [showAllAliases, setShowAllAliases] = useState(false);

  const aliases = fact.aliases || [];
  const visibleAliases = showAllAliases ? aliases : aliases.slice(0, 4);
  const hiddenAliasCount = Math.max(0, aliases.length - visibleAliases.length);

  const cardClass = isSuperseded
    ? 'border-amber-300/60 bg-amber-50/30 opacity-60 hover:opacity-85 dark:border-amber-500/20 dark:bg-slate-900/40 dark:opacity-55 dark:hover:opacity-80'
    : isSelected
    ? 'border-indigo-400 bg-white shadow-md shadow-indigo-500/10 dark:border-indigo-500/50 dark:bg-slate-900 dark:shadow-indigo-950/30'
    : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800/80 dark:bg-slate-900/70 dark:hover:border-slate-700';

  const renderActions = (includeCopyAll: boolean) => (
    <div className="flex shrink-0 items-center gap-1.5">
      {includeCopyAll && (
        <button
          type="button"
          onClick={() => onCopyAll(fact)}
          title="Copy full value"
          className="flex items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-1.5 text-[11px] font-medium text-slate-600 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 dark:border-slate-800 dark:text-slate-300 dark:hover:border-indigo-500/40 dark:hover:bg-indigo-500/10 dark:hover:text-indigo-200"
        >
          {isCopiedAll ? (
            <Check className="h-3.5 w-3.5 text-emerald-500 dark:text-emerald-400" />
          ) : (
            <Copy className="h-3.5 w-3.5" />
          )}
          <span className="hidden sm:inline">{isCopiedAll ? 'Copied' : 'Copy all'}</span>
        </button>
      )}
      {onOpenLink && (
        <button
          type="button"
          onClick={() => onOpenLink(fact)}
          title="Link as timeline, link as related, or mark superseded"
          className="rounded-xl border border-slate-200 p-2 text-slate-500 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 dark:border-slate-800 dark:text-slate-400 dark:hover:border-indigo-500/40 dark:hover:bg-indigo-500/10 dark:hover:text-indigo-300"
        >
          <Link2 className="h-3.5 w-3.5" />
        </button>
      )}
      <button
        type="button"
        onClick={() => onEdit(fact)}
        title="Edit fact in place"
        className="rounded-xl border border-slate-200 p-2 text-slate-500 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 dark:border-slate-800 dark:text-slate-400 dark:hover:border-indigo-500/40 dark:hover:bg-indigo-500/10 dark:hover:text-indigo-300"
      >
        <Pencil className="h-3.5 w-3.5" />
      </button>
      {!isSuperseded && (
        <button
          type="button"
          onClick={() => onRevise(fact)}
          title="Revise & supersede this fact"
          className="rounded-xl border border-slate-200 p-2 text-slate-500 hover:border-amber-300 hover:bg-amber-50 hover:text-amber-700 dark:border-slate-800 dark:text-slate-400 dark:hover:border-amber-500/40 dark:hover:bg-amber-500/10 dark:hover:text-amber-300"
        >
          <GitBranch className="h-3.5 w-3.5" />
        </button>
      )}
      <button
        type="button"
        onClick={() => onDelete(fact.id)}
        title="Delete fact"
        className="rounded-xl border border-slate-200 p-2 text-slate-400 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-800 dark:text-slate-500 dark:hover:border-rose-500/40 dark:hover:bg-rose-500/10 dark:hover:text-rose-300"
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>
    </div>
  );

  const renderTimelineBadge = () => (
    <>
      {revisionCount > 1 && onOpenTimeline && (
        <button
          type="button"
          onClick={() => onOpenTimeline(fact)}
          title={`View chronological timeline (${revisionCount} revisions)`}
          className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-200 transition hover:bg-indigo-100 dark:bg-indigo-500/15 dark:text-indigo-200 dark:ring-indigo-500/30 dark:hover:bg-indigo-500/25"
        >
          <Clock className="h-2.5 w-2.5" />
          History ({revisionCount})
        </button>
      )}
      {relatedCount > 1 && onOpenRelated && (
        <button
          type="button"
          onClick={() => onOpenRelated(fact)}
          title={`View related active facts (${relatedCount})`}
          className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200 transition hover:bg-emerald-100 dark:bg-emerald-500/15 dark:text-emerald-200 dark:ring-emerald-500/30 dark:hover:bg-emerald-500/25"
        >
          <Link2 className="h-2.5 w-2.5" />
          Related ({relatedCount})
        </button>
      )}
    </>
  );

  const renderHeaderBadges = () => (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="text-xs font-semibold text-indigo-700 dark:text-indigo-300">
        {highlightText(fact.entity, highlightQuery, highlightTerms)}
      </span>
      {itemBadge && (
        <>
          <span className="text-slate-400 dark:text-slate-600">/</span>
          <span className="rounded-md bg-indigo-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-200 dark:ring-indigo-500/25">
            {highlightText(itemBadge, highlightQuery, highlightTerms)}
          </span>
        </>
      )}
      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-400">
        {fact.category}
      </span>
      {fact.unit && (
        <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 dark:bg-slate-800/80 dark:text-slate-400">
          {fact.unit}
        </span>
      )}
      {typeof semanticScore === 'number' && semanticScore >= 0.25 && (
        <span
          title="Semantic similarity score"
          className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-500/25"
        >
          <Sparkles className="h-2.5 w-2.5" />
          {Math.round(semanticScore * 100)}%
        </span>
      )}
      {renderTimelineBadge()}
      {isSuperseded && (
        <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
          Superseded
        </span>
      )}
    </div>
  );

  const renderContextSections = () => {
    if (contextSections.length === 0) return null;

    if (hasLongContext) {
      return (
        <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-800/80 dark:bg-slate-950/50">
          <button
            type="button"
            onClick={() => setManualContextOpen(!showContext)}
            className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[11px] font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
          >
            <div className="flex min-w-0 items-center gap-1.5">
              {showContext ? (
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-slate-500" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-slate-500" />
              )}
              <span className="truncate">
                Details:{' '}
                {contextSections
                  .map((s) => s.label || 'Note')
                  .join(' · ')}
              </span>
              {noteMatchesSearch && (
                <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-amber-800 dark:bg-amber-400/20 dark:text-amber-200">
                  match
                </span>
              )}
            </div>
            <span className="shrink-0 text-[10px] text-slate-500">
              {showContext ? 'Hide' : 'Expand'}
            </span>
          </button>

          {showContext && (
            <div className="space-y-2.5 border-t border-slate-200 px-3 py-2.5 text-xs dark:border-slate-800/70">
              {contextSections.map((sec, idx) => (
                <div key={idx}>
                  {sec.label && (
                    <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      {sec.label}
                    </div>
                  )}
                  {sec.items.length > 0 ? (
                    <ol className="list-decimal space-y-1 pl-4 text-slate-700 dark:text-slate-300">
                      {sec.items.map((item, i) => (
                        <li key={i} className="leading-relaxed">
                          {highlightText(item, highlightQuery, highlightTerms)}
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p className="leading-relaxed text-slate-700 dark:text-slate-300">
                      {highlightText(sec.body, highlightQuery, highlightTerms)}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      );
    }

    return (
      <p className="mt-1.5 break-words text-xs leading-relaxed text-slate-600 line-clamp-2 dark:text-slate-400">
        {highlightText(fact.context_note || '', highlightQuery, highlightTerms)}
      </p>
    );
  };

  const renderFooterMeta = () => (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="break-words">
          Source: {highlightText(fact.source_ref, highlightQuery, highlightTerms)}
        </span>
        {fact.effective_date && (
          <span className="whitespace-nowrap">Effective: {fact.effective_date}</span>
        )}
      </div>

      {aliases.length > 0 && (
        <div className="flex flex-wrap items-center gap-1">
          {visibleAliases.map((alias) => (
            <button
              key={alias}
              type="button"
              onClick={() => onFilterAlias(alias)}
              title={`Search for "${alias}"`}
              className="rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] text-slate-600 transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400 dark:hover:border-indigo-500/40 dark:hover:text-indigo-200"
            >
              {highlightText(alias, highlightQuery, highlightTerms)}
            </button>
          ))}
          {hiddenAliasCount > 0 && (
            <button
              type="button"
              onClick={() => setShowAllAliases(true)}
              className="rounded-md px-1.5 py-0.5 text-[10px] text-slate-500 hover:text-slate-800 dark:hover:text-slate-300"
            >
              +{hiddenAliasCount} more
            </button>
          )}
          {showAllAliases && aliases.length > 4 && (
            <button
              type="button"
              onClick={() => setShowAllAliases(false)}
              className="rounded-md px-1.5 py-0.5 text-[10px] text-slate-500 hover:text-slate-800 dark:hover:text-slate-300"
            >
              less
            </button>
          )}
        </div>
      )}
    </div>
  );

  // Expanded stacked layout for multi-level / tiered / JSON / long facts
  if (expandedLayout) {
    return (
      <div
        onMouseEnter={onMouseEnter}
        className={`group fact-card-pad rounded-2xl border transition ${cardClass}`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            {renderHeaderBadges()}
            <h3 className="mt-1.5 break-words text-sm font-semibold leading-snug text-slate-900 dark:text-white">
              {highlightText(attrTitle, highlightQuery, highlightTerms)}
            </h3>
          </div>
          {renderActions(true)}
        </div>

        <div className="mt-3">
          <FactValueDisplay
            valueText={fact.value_text}
            isSuperseded={isSuperseded}
            highlightQuery={highlightQuery}
            highlightTerms={highlightTerms}
            onCopyText={onCopyText}
          />
        </div>

        {renderContextSections()}
        {renderFooterMeta()}
      </div>
    );
  }

  // Compact single-row Spotlight layout for short scalar facts
  return (
    <div
      onMouseEnter={onMouseEnter}
      className={`group fact-card-pad rounded-2xl border transition ${cardClass}`}
    >
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-indigo-700 dark:text-indigo-300">
              {highlightText(fact.entity, highlightQuery, highlightTerms)}
            </span>
            <span className="text-slate-400 dark:text-slate-600">/</span>
            {itemBadge && (
              <span className="rounded-md bg-indigo-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-200">
                {highlightText(itemBadge, highlightQuery, highlightTerms)}
              </span>
            )}
            <span className="text-sm font-semibold text-slate-900 dark:text-white">
              {highlightText(attrTitle, highlightQuery, highlightTerms)}
            </span>
            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-400">
              {fact.category}
            </span>
            {renderTimelineBadge()}
            {isSuperseded && (
              <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
                Superseded
              </span>
            )}
          </div>

          {renderContextSections()}
          {renderFooterMeta()}
        </div>

        <div className="flex items-center gap-2 self-end sm:self-center">
          <FactValueDisplay
            valueText={fact.value_text}
            isSuperseded={isSuperseded}
            highlightQuery={highlightQuery}
            highlightTerms={highlightTerms}
            onCopyText={onCopyText}
          />
          {renderActions(false)}
        </div>
      </div>
    </div>
  );
};
