import React, { useState } from 'react';
import { Check, ChevronDown, ChevronRight, Copy } from 'lucide-react';
import { INLINE_VALUE_MAX_CHARS, parseStructuredValue } from '../lib/factFormat';
import { highlightText } from '../lib/highlight';

interface JsonTreeNodeProps {
  name?: string;
  value: unknown;
  depth?: number;
  highlightQuery?: string;
  highlightTerms?: string[];
  onCopyText: (text: string, label?: string) => void;
}

const JsonTreeNode: React.FC<JsonTreeNodeProps> = ({
  name,
  value,
  depth = 0,
  highlightQuery,
  highlightTerms,
  onCopyText,
}) => {
  const [expanded, setExpanded] = useState(depth < 2);

  if (value === null) {
    return (
      <div className="flex items-baseline gap-1.5 py-0.5 font-mono text-xs">
        {name !== undefined && (
          <span className="text-indigo-700 dark:text-indigo-300">
            {highlightText(name, highlightQuery, highlightTerms)}:
          </span>
        )}
        <span className="italic text-slate-400 dark:text-slate-500">null</span>
      </div>
    );
  }

  if (typeof value !== 'object') {
    const strVal = String(value);
    const colorClass =
      typeof value === 'number'
        ? 'text-emerald-700 dark:text-emerald-300'
        : typeof value === 'boolean'
        ? 'text-amber-700 dark:text-amber-300'
        : 'text-slate-800 dark:text-slate-100';

    return (
      <div className="group/leaf flex items-baseline justify-between gap-2 rounded px-1 py-0.5 font-mono text-xs hover:bg-slate-200/70 dark:hover:bg-slate-800/60">
        <div className="min-w-0 flex-1 break-words">
          {name !== undefined && (
            <span className="mr-1.5 text-indigo-700 dark:text-indigo-300">
              {highlightText(name, highlightQuery, highlightTerms)}:
            </span>
          )}
          <span className={colorClass}>
            {typeof value === 'string'
              ? <>"{highlightText(strVal, highlightQuery, highlightTerms)}"</>
              : highlightText(strVal, highlightQuery, highlightTerms)}
          </span>
        </div>
        <button
          type="button"
          onClick={() => onCopyText(strVal, name)}
          title={`Copy ${name || 'value'}`}
          className="shrink-0 rounded p-0.5 text-slate-400 opacity-0 transition hover:bg-slate-300 hover:text-slate-900 group-hover/leaf:opacity-100 dark:text-slate-500 dark:hover:bg-slate-700 dark:hover:text-white"
        >
          <Copy className="h-3 w-3" />
        </button>
      </div>
    );
  }

  const isArray = Array.isArray(value);
  const entries = isArray
    ? value.map((item, idx) => [String(idx), item] as const)
    : Object.entries(value as Record<string, unknown>);

  const summary = isArray ? `[${entries.length}]` : `{${entries.length}}`;

  return (
    <div className="py-0.5">
      <button
        type="button"
        onClick={() => setExpanded((e) => !e)}
        className="flex w-full items-center gap-1 rounded px-1 py-0.5 text-left font-mono text-xs hover:bg-slate-200/70 dark:hover:bg-slate-800/60"
      >
        {expanded ? (
          <ChevronDown className="h-3 w-3 shrink-0 text-slate-400 dark:text-slate-500" />
        ) : (
          <ChevronRight className="h-3 w-3 shrink-0 text-slate-400 dark:text-slate-500" />
        )}
        {name !== undefined && <span className="text-indigo-700 dark:text-indigo-300">{name}:</span>}
        <span className="text-slate-500">{summary}</span>
      </button>

      {expanded && (
        <div className="ml-3 border-l border-slate-200 pl-2.5 dark:border-slate-800">
          {entries.length === 0 ? (
            <span className="font-mono text-[11px] italic text-slate-400 dark:text-slate-600">empty</span>
          ) : (
            entries.map(([k, v]) => (
              <JsonTreeNode
                key={k}
                name={k}
                value={v}
                depth={depth + 1}
                highlightQuery={highlightQuery}
                highlightTerms={highlightTerms}
                onCopyText={onCopyText}
              />
            ))
          )}
        </div>
      )}
    </div>
  );
};

interface FactValueDisplayProps {
  valueText: string;
  isSuperseded?: boolean;
  onCopyText: (text: string, label?: string) => void;
  compact?: boolean;
  highlightQuery?: string;
  highlightTerms?: string[];
}

export const FactValueDisplay: React.FC<FactValueDisplayProps> = ({
  valueText,
  isSuperseded = false,
  onCopyText,
  compact = false,
  highlightQuery,
  highlightTerms,
}) => {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const parsed = parseStructuredValue(valueText);

  const handleCopy = (key: string, text: string, label?: string) => {
    onCopyText(text, label);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1300);
  };

  if (parsed.kind === 'json') {
    return (
      <div
        className={`rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/90 ${
          compact ? 'max-h-40 overflow-y-auto' : ''
        } ${isSuperseded ? 'opacity-70' : ''}`}
      >
        <div className="mb-1.5 flex items-center justify-between">
          <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
            Structured JSON
          </span>
          <button
            type="button"
            onClick={() => handleCopy('all-json', valueText, 'JSON')}
            className="flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-600 hover:border-slate-300 hover:text-slate-900 dark:border-slate-800 dark:bg-transparent dark:text-slate-400 dark:hover:border-slate-700 dark:hover:text-white"
          >
            {copiedKey === 'all-json' ? (
              <Check className="h-3 w-3 text-emerald-500 dark:text-emerald-400" />
            ) : (
              <Copy className="h-3 w-3" />
            )}
            <span>Copy JSON</span>
          </button>
        </div>
        <JsonTreeNode
          value={parsed.data}
          highlightQuery={highlightQuery}
          highlightTerms={highlightTerms}
          onCopyText={(t, lbl) => handleCopy(lbl || t, t, lbl)}
        />
      </div>
    );
  }

  if (parsed.kind === 'tiered') {
    const gridCols =
      compact || parsed.tiers.length === 2
        ? 'grid-cols-1 sm:grid-cols-2'
        : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3';

    return (
      <div className={`grid gap-2 ${gridCols}`}>
        {parsed.tiers.map((tier) => {
          const tierKey = `tier-${tier.index}`;
          const copyPayload = tier.label ? `${tier.label}: ${tier.value}` : tier.value;

          return (
            <button
              key={tierKey}
              type="button"
              onClick={() => handleCopy(tierKey, copyPayload, tier.label || `Tier ${tier.index + 1}`)}
              title="Click to copy this level"
              className={`group/tier flex flex-col justify-between rounded-xl border p-2.5 text-left transition ${
                isSuperseded
                  ? 'border-slate-200 bg-slate-100/70 text-slate-500 dark:border-slate-800 dark:bg-slate-900/40 dark:text-slate-400'
                  : tier.isNil
                  ? 'border-slate-200 bg-slate-50 text-slate-400 hover:border-slate-300 dark:border-slate-800/70 dark:bg-slate-950/50 dark:text-slate-500 dark:hover:border-slate-700'
                  : 'border-indigo-200 bg-indigo-50/70 text-slate-800 hover:border-indigo-300 hover:bg-indigo-50 dark:border-indigo-500/20 dark:bg-indigo-500/[0.06] dark:text-slate-100 dark:hover:border-indigo-500/40 dark:hover:bg-indigo-500/[0.11]'
              }`}
            >
              <div className="mb-1 flex items-center justify-between gap-2">
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                    tier.isNil
                      ? 'bg-slate-200/80 text-slate-500 dark:bg-slate-800/80 dark:text-slate-500'
                      : 'bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300'
                  }`}
                >
                  {highlightText(tier.label || `Level ${tier.index + 1}`, highlightQuery, highlightTerms)}
                </span>
                {copiedKey === tierKey ? (
                  <Check className="h-3 w-3 shrink-0 text-emerald-500 dark:text-emerald-400" />
                ) : (
                  <Copy className="h-3 w-3 shrink-0 text-slate-400 opacity-0 transition group-hover/tier:opacity-100 dark:text-slate-500" />
                )}
              </div>
              <p className={`text-xs leading-relaxed break-words ${tier.isNil ? 'italic' : 'font-medium'}`}>
                {highlightText(tier.value, highlightQuery, highlightTerms)}
              </p>
            </button>
          );
        })}
      </div>
    );
  }

  // Simple single value — long vs short
  if (parsed.text.length > INLINE_VALUE_MAX_CHARS) {
    return (
      <button
        type="button"
        onClick={() => handleCopy('simple', parsed.text)}
        title="Click to copy value"
        className={`flex w-full items-start justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left text-xs leading-relaxed transition ${
          isSuperseded
            ? 'border-slate-200 bg-slate-100/70 text-slate-500 dark:border-slate-700/70 dark:bg-slate-800/50 dark:text-slate-400'
            : 'border-indigo-200 bg-indigo-50/70 text-indigo-950 hover:bg-indigo-100/70 dark:border-indigo-500/30 dark:bg-indigo-500/10 dark:text-indigo-100 dark:hover:bg-indigo-500/20'
        }`}
      >
        <span className="break-words">{highlightText(parsed.text, highlightQuery, highlightTerms)}</span>
        {copiedKey === 'simple' ? (
          <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500 dark:text-emerald-400" />
        ) : (
          <Copy className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-60" />
        )}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => handleCopy('simple', parsed.text)}
      title="Click to copy value"
      className={`flex shrink-0 items-center gap-2 rounded-xl border px-3.5 py-2 font-mono text-sm font-semibold transition ${
        isSuperseded
          ? 'border-slate-200 bg-slate-100/70 text-slate-500 dark:border-slate-700/70 dark:bg-slate-800/50 dark:text-slate-400'
          : 'border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-200 dark:hover:bg-indigo-500/25'
      }`}
    >
      <span>{highlightText(parsed.text, highlightQuery, highlightTerms)}</span>
      {copiedKey === 'simple' ? (
        <Check className="h-3.5 w-3.5 text-emerald-500 dark:text-emerald-400" />
      ) : (
        <Copy className="h-3.5 w-3.5 opacity-60" />
      )}
    </button>
  );
};
