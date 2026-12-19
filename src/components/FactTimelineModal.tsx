import React from 'react';
import { Clock, Link2, X } from 'lucide-react';
import { Fact } from '../types';
import { FactValueDisplay } from './FactValueDisplay';

interface FactTimelineModalProps {
  open: boolean;
  onClose: () => void;
  mode?: 'timeline' | 'related';
  title: string;
  entity: string;
  revisions: Fact[];
  onCopyText: (text: string, label?: string) => void;
}

export const FactTimelineModal: React.FC<FactTimelineModalProps> = ({
  open,
  onClose,
  mode = 'timeline',
  title,
  entity,
  revisions,
  onCopyText,
}) => {
  if (!open) return null;

  // Sort newest -> oldest for top-down reading (active at top)
  const ordered = [...revisions].sort((a, b) => {
    if (a.status !== b.status) return a.status === 'active' ? -1 : 1;
    const da = a.effective_date ? new Date(a.effective_date).getTime() : 0;
    const db = b.effective_date ? new Date(b.effective_date).getTime() : 0;
    if (da !== db) return db - da;
    return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime();
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm dark:bg-black/70">
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-semibold text-indigo-700 dark:text-indigo-300">
              {mode === 'related' ? (
                <Link2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <Clock className="h-4 w-4 shrink-0" />
              )}
              <span className="truncate">{mode === 'related' ? 'Related Facts' : entity}</span>
              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                {ordered.length} {mode === 'related' ? 'linked' : 'revisions'}
              </span>
            </div>
            <h2 className="mt-1 break-words text-sm font-semibold text-slate-900 dark:text-white">
              {title}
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

        <div className="flex-1 overflow-y-auto p-5">
          <div className="relative ml-2 space-y-5 border-l-2 border-slate-200 pl-6 dark:border-slate-800">
            {ordered.map((rev) => {
              const isCurrent = rev.status === 'active';
              return (
                <div key={rev.id} className="relative">
                  <span
                    className={`absolute -left-[31px] top-1.5 h-3.5 w-3.5 rounded-full border-2 ${
                      isCurrent
                        ? 'border-emerald-600 bg-emerald-500 ring-4 ring-emerald-500/20'
                        : 'border-slate-400 bg-slate-200 dark:border-slate-600 dark:bg-slate-800'
                    }`}
                  />
                  <div
                    className={`rounded-xl border p-3.5 ${
                      isCurrent
                        ? 'border-emerald-200 bg-emerald-50/40 dark:border-emerald-500/30 dark:bg-emerald-500/[0.05]'
                        : 'border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-950/60'
                    }`}
                  >
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                          {rev.effective_date || 'Date unspecified'}
                        </span>
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                            isCurrent
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                              : 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                          }`}
                        >
                          {isCurrent ? 'Current' : 'Superseded'}
                        </span>
                      </div>
                      <span className="text-[10px] text-slate-500">
                        {rev.source_ref}
                      </span>
                    </div>

                    <FactValueDisplay
                      valueText={rev.value_text}
                      isSuperseded={!isCurrent}
                      onCopyText={onCopyText}
                    />

                    {rev.context_note && (
                      <p className="mt-2 break-words text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                        {rev.context_note}
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
