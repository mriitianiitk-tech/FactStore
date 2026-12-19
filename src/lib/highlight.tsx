import React from 'react';

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildHighlightRegex(query?: string, extraTerms?: string[]): RegExp | null {
  const candidates = new Set<string>();
  const trimmed = (query || '').trim();

  if (trimmed) {
    if (trimmed.length >= 2) {
      candidates.add(trimmed);
    }
    const tokens = trimmed.split(/\s+/).filter(Boolean);
    for (const token of tokens) {
      if (token.length >= 2 || tokens.length === 1) {
        candidates.add(token);
      }
    }
  }

  if (extraTerms) {
    for (const term of extraTerms) {
      const t = term.trim();
      if (t.length >= 2) {
        candidates.add(t);
      }
    }
  }

  if (candidates.size === 0) return null;

  // Sort longest first so exact phrases match before their individual tokens
  const pattern = Array.from(candidates)
    .sort((a, b) => b.length - a.length)
    .map(escapeRegExp)
    .join('|');

  if (!pattern) return null;
  try {
    return new RegExp(`(${pattern})`, 'gi');
  } catch {
    return null;
  }
}

/**
 * Returns true if `text` contains any match for the active query phrase, tokens,
 * or MiniSearch fuzzy-matched terms.
 */
export function hasHighlightMatch(
  text: string | null | undefined,
  query?: string,
  extraTerms?: string[]
): boolean {
  if (!text) return false;
  const regex = buildHighlightRegex(query, extraTerms);
  if (!regex) return false;
  return regex.test(text);
}

/**
 * Highlights exact search phrases, tokens, and MiniSearch fuzzy-matched terms
 * inside plain text using a crisp `<mark>` style for both light and dark modes.
 */
export function highlightText(
  text: string,
  query?: string,
  extraTerms?: string[]
): React.ReactNode {
  if (!text) return text;
  const regex = buildHighlightRegex(query, extraTerms);
  if (!regex) return text;

  const parts = text.split(regex);
  if (parts.length <= 1) return text;

  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <mark
        key={idx}
        className="rounded-sm bg-amber-200/90 px-0.5 text-slate-900 dark:bg-amber-400/30 dark:text-amber-100"
      >
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}
