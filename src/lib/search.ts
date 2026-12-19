import MiniSearch from 'minisearch';
import { Fact } from '../types';
import { KeywordStrictness } from './searchSettings';

export interface FactSearchResult {
  facts: Fact[];
  termsById: Map<string, string[]>;
}

export interface FactSearchEngine {
  search: (
    query: string,
    category: string,
    showHistory: boolean,
    keywordMode?: KeywordStrictness
  ) => Fact[];
  searchWithMeta: (
    query: string,
    category: string,
    showHistory: boolean,
    keywordMode?: KeywordStrictness
  ) => FactSearchResult;
}

export function createSearchEngine(facts: Fact[]): FactSearchEngine {
  const miniSearch = new MiniSearch<Fact & { aliasesText: string }>({
    fields: ['entity', 'attribute', 'aliasesText', 'value_text', 'category', 'context_note', 'source_ref'],
    storeFields: ['id'],
    searchOptions: {
      boost: { entity: 3, attribute: 2.5, aliasesText: 3, value_text: 2 },
      fuzzy: 0.15,
      prefix: true,
    },
  });

  const indexed = facts.map((f) => ({
    ...f,
    aliasesText: (f.aliases || []).join(' '),
  }));
  miniSearch.addAll(indexed);

  const byId = new Map(facts.map((f) => [f.id, f]));

  const searchWithMeta = (
    query: string,
    category: string,
    showHistory: boolean,
    keywordMode: KeywordStrictness = 'balanced'
  ): FactSearchResult => {
    const trimmed = query.trim();
    const termsById = new Map<string, string[]>();
    let pool: Fact[];

    if (!trimmed) {
      pool = [...facts].sort((a, b) => {
        if (a.status !== b.status) return a.status === 'active' ? -1 : 1;
        return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime();
      });
    } else {
      const searchOpts =
        keywordMode === 'exact'
          ? { fuzzy: false as const, combineWith: 'AND' as const, prefix: true }
          : keywordMode === 'broad'
          ? { fuzzy: 0.25, combineWith: 'OR' as const, prefix: true }
          : { fuzzy: 0.15, combineWith: 'AND' as const, prefix: true };

      const hits = miniSearch.search(trimmed, searchOpts);
      const hitIds = new Set<string>();
      pool = [];
      for (const hit of hits) {
        const item = byId.get(hit.id);
        if (item) {
          pool.push(item);
          hitIds.add(item.id);
          if (Array.isArray(hit.terms) && hit.terms.length > 0) {
            termsById.set(item.id, hit.terms);
          }
        }
      }

      // Exact phrase fallback for numeric/code queries (e.g., "4255", "1092", "PH-41")
      const qLower = trimmed.toLowerCase();
      for (const f of facts) {
        if (hitIds.has(f.id)) continue;
        const haystack = `${f.entity} ${f.attribute} ${f.value_text} ${f.value_num ?? ''} ${(f.aliases || []).join(' ')} ${f.context_note || ''} ${f.source_ref}`.toLowerCase();
        if (haystack.includes(qLower)) {
          pool.push(f);
        }
      }
    }

    const filtered = pool.filter((f) => {
      if (!showHistory && f.status !== 'active') return false;
      if (category !== 'All' && f.category !== category) return false;
      return true;
    });

    return { facts: filtered, termsById };
  };

  return {
    searchWithMeta,
    search(
      query: string,
      category: string,
      showHistory: boolean,
      keywordMode: KeywordStrictness = 'balanced'
    ): Fact[] {
      return searchWithMeta(query, category, showHistory, keywordMode).facts;
    },
  };
}
