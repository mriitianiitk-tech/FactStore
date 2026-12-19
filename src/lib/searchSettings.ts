export type KeywordStrictness = 'exact' | 'balanced' | 'broad';

export interface SearchSettings {
  keywordMode: KeywordStrictness;
  /** Minimum cosine similarity score (0.20..0.85) for semantic search results. */
  semanticThreshold: number;
}

const SEARCH_SETTINGS_KEY = 'fact_store_search_settings_v1';

export const DEFAULT_SEARCH_SETTINGS: SearchSettings = {
  keywordMode: 'balanced',
  semanticThreshold: 0.58,
};

export function loadSearchSettings(): SearchSettings {
  try {
    const raw = localStorage.getItem(SEARCH_SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SearchSettings>;
      const mode: KeywordStrictness =
        parsed.keywordMode === 'exact' ||
        parsed.keywordMode === 'balanced' ||
        parsed.keywordMode === 'broad'
          ? parsed.keywordMode
          : DEFAULT_SEARCH_SETTINGS.keywordMode;
      const thr =
        typeof parsed.semanticThreshold === 'number' && Number.isFinite(parsed.semanticThreshold)
          ? Math.max(0.35, Math.min(0.9, parsed.semanticThreshold))
          : DEFAULT_SEARCH_SETTINGS.semanticThreshold;
      return { keywordMode: mode, semanticThreshold: thr };
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_SEARCH_SETTINGS;
}

export function saveSearchSettings(settings: SearchSettings): void {
  try {
    localStorage.setItem(SEARCH_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}
