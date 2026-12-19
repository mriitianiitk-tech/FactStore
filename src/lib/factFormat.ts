import { CATEGORIES } from '../data/sampleFacts';
import { ImportFactInput } from '../types';

export interface ValueTier {
  index: number;
  label: string | null;
  value: string;
  isNil: boolean;
}

export type ParsedValue =
  | { kind: 'json'; data: unknown }
  | { kind: 'tiered'; tiers: ValueTier[] }
  | { kind: 'simple'; text: string };

export interface AttributeParts {
  badge: string | null;
  title: string;
}

export interface ContextSection {
  label: string | null;
  body: string;
  items: string[];
}

export interface SanitizeResult {
  fact: ImportFactInput;
  warnings: string[];
  changes: {
    currency: boolean;
    attribute: boolean;
    overflowSplit: boolean;
    categoryCoerced: boolean;
    rankNormalized: boolean;
  };
}

export const VALUE_TEXT_SOFT_CAP = 180;
export const INLINE_VALUE_MAX_CHARS = 45;

const VALID_CATEGORIES = new Set(CATEGORIES.filter((c) => c !== 'All'));

const KNOWN_TIER_LABEL_RE =
  /^(PHOD\/CHOD\/HOD|PHOD\/CHOD|PHOD\/HOD|DRM\/ADRM\/SAG|DRM\/ADRM\/CWM(?:\s*\(in\s+SAG\))?|DRM\s*\/\s*CWM(?:\s*\(in\s+SAG\))?|CAO\s*\(C\)(?:\s+in\s+HAG)?|CAO\/CN|CAO\/C|SG\/JAG\/SS(?:\s*\((?:IC|independent\s+charge)\))?|JAG\/SG|SG\/JAG|PED\/\s*ED(?:\s*\(Coordinating\))?|CWM\s*\(in\s+SAG\)|Other\s+Officers|PCME|PCCM|PCMM|PCST|PCEE|PCE|PCOM|PFA|CMM|Dy\.?\s*CMM|SMM|AMM|ADRM|DRM|AGM|ADG|SAG|HAG|GM|CMD|CEnHM|CSC|JAG|SS|JS)\s*[:\-–—]?\s+/i;

const GENERIC_KEY_LABEL_RE = /^([A-Za-z][A-Za-z0-9/()&.\s-]{1,42}?)\s*:\s+(.+)$/;

const NIL_ONLY_RE = /^(nil(\s+nil)*|none|n\/a|-|--|—)$/i;

/**
 * Collapses repeated whitespace and trims edges.
 */
function collapseWhitespace(str: string): string {
  return str.replace(/\s+/g, ' ').trim();
}

/**
 * Standardizes Indian Railway currency notations:
 * - `Rs 05 lakhs` -> `Rs. 5 lakh`
 * - `Rs. 1 Cr.` / `Rs 2.5 Crores` -> `Rs. 1 Cr` / `Rs. 2.5 Cr`
 * - `Rs. 20,000/-` -> `Rs. 20,000`
 * - `Upto` -> `Up to`
 */
export function normalizeCurrencyText(input: string): string {
  let out = input;

  // Normalize "Rs", "Rs.", "rs" followed by number (stripping leading zero on integer >= 1)
  out = out.replace(/\b[Rr][Ss]\.?\s*(\d+(?:\.\d+)?)\s*(?:\/-)?/g, (_m, numStr: string) => {
    const cleanedNum = numStr.includes('.')
      ? numStr
      : String(Number(numStr));
    return `Rs. ${cleanedNum}`;
  });

  // Also normalize comma-separated Rs amounts like "Rs. 20,000/-" or "Rs 1,00,000/"
  out = out.replace(/\bRs\.\s*(\d{1,3}(?:,\d{2,3})+)\s*\/-?/g, 'Rs. $1');
  out = out.replace(/\b[Rr][Ss]\.?\s*(\d{1,3}(?:,\d{2,3})+)\s*\/-?/g, 'Rs. $1');

  // Remove stray trailing "/-" after numbers in Rs. context
  out = out.replace(/(\bRs\.\s*[\d,.]+)\s*\/-?/g, '$1');

  // Standardize Crore units
  out = out.replace(
    /(\bRs\.\s*[\d,.]+)\s*(?:crores?|crs?\.?)\b\.?/gi,
    '$1 Cr'
  );

  // Standardize Lakh units
  out = out.replace(
    /(\bRs\.\s*[\d,.]+)\s*(?:lakhs?|lacs?\.?)\b\.?/gi,
    '$1 lakh'
  );

  // Normalize "Upto" -> "Up to"
  out = out.replace(/\bUpto\b/g, 'Up to');
  out = out.replace(/\bupto\b/g, 'up to');

  // Clean stray double spaces or trailing period right after Cr / lakh before pipe
  out = out.replace(/\s+\|/g, ' |').replace(/\|\s+/g, '| ');
  return out;
}

/**
 * Strips duplicated sub-codes in `attribute`, e.g.:
 * - `Item 1.1(A) — (A) For purchase...` -> `Item 1.1(A) — For purchase...`
 * - `Item 1(A) — (A) 2. Machinery...` -> `Item 1(A) — 2. Machinery...`
 * - `Item 3(i) — (i) Increase in cost...` -> `Item 3(i) — Increase in cost...`
 * - `Item 37A) — A) Sanction...` -> `Item 37(A) — Sanction...`
 */
export function cleanAttributeText(attribute: string): string {
  const collapsed = collapseWhitespace(attribute);
  const parts = parseAttributeParts(collapsed);
  if (!parts.badge) return collapsed;

  let badge = parts.badge.trim();
  let title = parts.title.trim();

  // Fix malformed badge like "Item 37A)" -> "Item 37(A)"
  badge = badge.replace(/^(Item\s+\d+)([A-Z])\)$/i, '$1($2)');

  // Extract trailing parenthesized sub-code from badge, e.g. "(A)", "(i)", "(iii)", "(B)"
  const subMatch = badge.match(/\(([^)]+)\)\s*$/);
  if (subMatch) {
    const subCode = subMatch[1].trim();
    const esc = subCode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // Remove leading "(subCode)", "subCode)", or "(subCode)."
    const dupRe = new RegExp(`^(?:\\(\\s*${esc}\\s*\\)|${esc}\\))\\.?\\s*`, 'i');
    title = title.replace(dupRe, '').trim();
  }

  return `${badge} — ${title}`;
}

/**
 * Normalizes pipe-delimited rank ladders to clean `Rank: Limit | Rank: Limit` syntax.
 */
export function normalizeRankLadder(valueText: string): string {
  if (!valueText.includes('|')) {
    return valueText.trim();
  }

  const parts = valueText
    .split('|')
    .map((p) => collapseWhitespace(p))
    .filter(Boolean);

  const normalized = parts.map((part) => {
    // Already "Label: value"
    const colonMatch = part.match(GENERIC_KEY_LABEL_RE);
    if (colonMatch) {
      return `${colonMatch[1].trim()}: ${colonMatch[2].trim()}`;
    }

    // Known rank prefix without colon
    const prefixMatch = part.match(KNOWN_TIER_LABEL_RE);
    if (prefixMatch && prefixMatch[0].length < part.length) {
      const label = prefixMatch[1].trim();
      const val = part.slice(prefixMatch[0].length).trim();
      return `${label}: ${val}`;
    }

    return part;
  });

  return normalized.join(' | ');
}

/**
 * Safely splits overflowing non-JSON `value_text` (> 180 chars) by moving trailing
 * procedural notes/authorities or overflow clauses into `context_note`.
 */
function splitOverflowValue(
  valueText: string,
  contextNote: string | null
): { valueText: string; contextNote: string | null; didSplit: boolean } {
  const trimmed = valueText.trim();
  if (trimmed.length <= VALUE_TEXT_SOFT_CAP) {
    return { valueText: trimmed, contextNote, didSplit: false };
  }

  // Never split embedded JSON
  if (
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']'))
  ) {
    return { valueText: trimmed, contextNote, didSplit: false };
  }

  // For pipe-delimited rank ladders, only split if an explicit "Note:" / "Authority:"
  // spills out inside value_text; otherwise keep all ranks intact so no tier is lost.
  const embeddedNoteRe = /\s+(?:Authority|Note|Notes)\s*:\s*(.+)$/i;
  const noteMatch = trimmed.match(embeddedNoteRe);
  if (noteMatch && noteMatch.index !== undefined && noteMatch.index > 20) {
    const head = trimmed.slice(0, noteMatch.index).trim();
    const tail = noteMatch[0].trim();
    const mergedNote = contextNote ? `${contextNote} | ${tail}` : tail;
    return { valueText: head, contextNote: mergedNote, didSplit: true };
  }

  // Non-tiered prose > 180 chars: split at sentence/numbered boundary nearest <= 180 chars
  if (!trimmed.includes('|')) {
    const slice = trimmed.slice(0, VALUE_TEXT_SOFT_CAP);
    const boundary = Math.max(
      slice.lastIndexOf('. '),
      slice.lastIndexOf('; '),
      slice.lastIndexOf(' | ')
    );
    const cutAt = boundary >= 60 ? boundary + 1 : slice.lastIndexOf(' ');
    if (cutAt >= 60) {
      const head = trimmed.slice(0, cutAt).trim();
      const tail = trimmed.slice(cutAt).trim();
      const mergedNote = contextNote ? `Continued: ${tail} | ${contextNote}` : `Continued: ${tail}`;
      return { valueText: `${head}…`, contextNote: mergedNote, didSplit: true };
    }
  }

  return { valueText: trimmed, contextNote, didSplit: false };
}

/**
 * Safely parses `value_text` into one of:
 *  - `json`: valid nested JSON object or array
 *  - `tiered`: pipe-delimited (`|`) multi-level breakdown
 *  - `simple`: plain single value
 */
export function parseStructuredValue(valueText: string): ParsedValue {
  const trimmed = (valueText || '').trim();

  // Detect embedded JSON object or array
  if (
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']'))
  ) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed !== null && typeof parsed === 'object') {
        return { kind: 'json', data: parsed };
      }
    } catch {
      // Not valid JSON — fall through to tiered/simple parsing
    }
  }

  // Detect pipe-delimited multi-level values
  if (trimmed.includes('|')) {
    const rawParts = trimmed
      .split('|')
      .map((part) => part.trim())
      .filter(Boolean);

    if (rawParts.length >= 2) {
      const tiers: ValueTier[] = rawParts.map((part, idx) => {
        const isNil = NIL_ONLY_RE.test(part);

        const colonMatch = part.match(GENERIC_KEY_LABEL_RE);
        if (colonMatch) {
          const val = colonMatch[2].trim();
          return {
            index: idx,
            label: colonMatch[1].trim(),
            value: val,
            isNil: NIL_ONLY_RE.test(val),
          };
        }

        const prefixMatch = part.match(KNOWN_TIER_LABEL_RE);
        if (prefixMatch && prefixMatch[0].length < part.length) {
          const label = prefixMatch[1].trim();
          const val = part.slice(prefixMatch[0].length).trim();
          return {
            index: idx,
            label,
            value: val,
            isNil: NIL_ONLY_RE.test(val),
          };
        }

        return {
          index: idx,
          label: null,
          value: part,
          isNil,
        };
      });

      return { kind: 'tiered', tiers };
    }
  }

  return { kind: 'simple', text: trimmed };
}

/**
 * Splits hierarchical attributes like "Item 1(A) — Machinery & Plant..."
 * into a concise badge and readable title.
 */
export function parseAttributeParts(attribute: string): AttributeParts {
  const trimmed = (attribute || '').trim();
  const dashMatch = trimmed.match(
    /^((?:Item|Section|Rule|Para|Clause|Part)\s+[^—–]{1,28}?)\s*[—–]\s*(.+)$/i
  );
  if (dashMatch) {
    return {
      badge: dashMatch[1].trim(),
      title: dashMatch[2].trim(),
    };
  }
  return { badge: null, title: trimmed };
}

/**
 * Splits numbered inline prose ("1. First point 2. Second point") into list items
 * when there are at least 2 sequential numbered points.
 */
function splitNumberedItems(text: string): string[] {
  const trimmed = text.trim();
  const parts = trimmed
    .split(/(?=(?:^|\s)\d+\.\s+)/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length >= 2 && /^\d+\.\s+/.test(parts[0]) && /^\d+\.\s+/.test(parts[1])) {
    return parts.map((p) => p.replace(/^\d+\.\s+/, '').trim());
  }
  return [];
}

/**
 * Parses pipe-delimited `context_note` strings into labeled sections with optional
 * bulleted items for numbered clauses.
 */
export function parseContextSections(note: string | null): ContextSection[] {
  if (!note || !note.trim()) return [];

  const rawSections = note
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean);

  return rawSections.map((section) => {
    const colonMatch = section.match(GENERIC_KEY_LABEL_RE);
    if (colonMatch) {
      const label = colonMatch[1].trim();
      const body = colonMatch[2].trim();
      return {
        label,
        body,
        items: splitNumberedItems(body),
      };
    }
    return {
      label: null,
      body: section,
      items: splitNumberedItems(section),
    };
  });
}

/**
 * Returns true when a fact should use the expanded stacked layout instead of the
 * compact single-row Spotlight layout.
 */
export function isMultiLevelFact(fact: {
  value_text: string;
  attribute: string;
  context_note: string | null;
}): boolean {
  const parsedVal = parseStructuredValue(fact.value_text);
  if (parsedVal.kind !== 'simple') return true;
  if (fact.value_text.length > INLINE_VALUE_MAX_CHARS) return true;
  if (fact.attribute.length > 72) return true;
  if (fact.context_note && (fact.context_note.includes('|') || fact.context_note.length > 120)) {
    return true;
  }
  return false;
}

/**
 * Deduplicates and trims an aliases array case-insensitively.
 */
function normalizeAliases(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of raw) {
    const cleaned = collapseWhitespace(String(entry ?? ''));
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(cleaned);
    }
  }
  return out;
}

/**
 * Normalizes raw JSON items pasted into BulkImportModal so nested objects/arrays
 * in `value_text` (or `value`) and `context_note` are safely preserved as strings
 * without failing import validation.
 */
export function normalizeImportedItem(raw: unknown): ImportFactInput | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  const entity = typeof obj.entity === 'string' ? obj.entity.trim() : '';
  const attribute = typeof obj.attribute === 'string' ? obj.attribute.trim() : '';
  if (!entity || !attribute) return null;

  const rawValue = obj.value_text !== undefined ? obj.value_text : obj.value;
  let valueText = '';
  if (typeof rawValue === 'string') {
    valueText = rawValue.trim();
  } else if (rawValue !== null && rawValue !== undefined) {
    valueText = typeof rawValue === 'object' ? JSON.stringify(rawValue, null, 2) : String(rawValue);
  }
  if (!valueText) return null;

  let contextNote: string | null = null;
  if (typeof obj.context_note === 'string') {
    contextNote = obj.context_note.trim() || null;
  } else if (obj.context_note !== null && obj.context_note !== undefined) {
    contextNote = JSON.stringify(obj.context_note);
  }

  const valueNum =
    typeof obj.value_num === 'number' && Number.isFinite(obj.value_num)
      ? obj.value_num
      : null;

  return {
    entity,
    attribute,
    value_text: valueText,
    value_num: valueNum,
    unit: typeof obj.unit === 'string' ? obj.unit : null,
    category: typeof obj.category === 'string' && obj.category.trim() ? obj.category.trim() : 'General',
    aliases: normalizeAliases(obj.aliases),
    context_note: contextNote,
    source_ref: typeof obj.source_ref === 'string' ? obj.source_ref : 'Gemini Import',
    effective_date: typeof obj.effective_date === 'string' ? obj.effective_date : null,
    supersedes_hint:
      obj.supersedes_hint && typeof obj.supersedes_hint === 'object'
        ? (obj.supersedes_hint as ImportFactInput['supersedes_hint'])
        : null,
  };
}

/**
 * Layer 2 Import Sanitizer & Schema Gate:
 * Applies whitespace, currency, duplicate sub-code, rank-ladder, category coercion,
 * and >180 char overflow protection. Returns the sanitized fact plus human-readable warnings.
 */
export function sanitizeImportedFact(item: ImportFactInput): SanitizeResult {
  const warnings: string[] = [];
  const changes = {
    currency: false,
    attribute: false,
    overflowSplit: false,
    categoryCoerced: false,
    rankNormalized: false,
  };

  const entity = collapseWhitespace(item.entity);
  const rawAttr = collapseWhitespace(item.attribute);
  const cleanedAttr = cleanAttributeText(rawAttr);
  if (cleanedAttr !== rawAttr) {
    changes.attribute = true;
    warnings.push('Stripped duplicate sub-code in attribute');
  }

  const rawCategory = (item.category || '').trim();
  const category = VALID_CATEGORIES.has(rawCategory) ? rawCategory : 'General';
  if (rawCategory && rawCategory !== category) {
    changes.categoryCoerced = true;
    warnings.push(`Unknown category "${rawCategory}" coerced to "General"`);
  }

  const rawVal = collapseWhitespace(item.value_text);
  const isJsonVal =
    (rawVal.startsWith('{') && rawVal.endsWith('}')) ||
    (rawVal.startsWith('[') && rawVal.endsWith(']'));

  let val = isJsonVal ? item.value_text.trim() : rawVal;
  let note = item.context_note ? collapseWhitespace(item.context_note) : null;

  if (!isJsonVal) {
    const rankNorm = normalizeRankLadder(val);
    if (rankNorm !== val) {
      changes.rankNormalized = true;
      val = rankNorm;
    }

    const currNorm = normalizeCurrencyText(val);
    if (currNorm !== val) {
      changes.currency = true;
      val = currNorm;
    }

    const splitRes = splitOverflowValue(val, note);
    if (splitRes.didSplit) {
      changes.overflowSplit = true;
      val = splitRes.valueText;
      note = splitRes.contextNote;
      warnings.push(`Moved overflow/notes out of value_text (> ${VALUE_TEXT_SOFT_CAP} chars)`);
    } else if (val.length > VALUE_TEXT_SOFT_CAP) {
      warnings.push(`value_text is ${val.length} chars (over ${VALUE_TEXT_SOFT_CAP} cap; kept intact to avoid dropping rank tiers)`);
    }
  }

  if (note) {
    const noteCurr = normalizeCurrencyText(note);
    if (noteCurr !== note) {
      changes.currency = true;
      note = noteCurr;
    }
  }

  return {
    fact: {
      ...item,
      entity,
      attribute: cleanedAttr,
      value_text: val,
      category,
      aliases: normalizeAliases(item.aliases),
      context_note: note,
      source_ref: collapseWhitespace(item.source_ref || 'Gemini Import'),
    },
    warnings,
    changes,
  };
}
