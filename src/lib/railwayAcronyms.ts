/**
 * Base Railway acronym seed map used inside semantic embedding text and queries
 * (never shown in UI) so general English models like `bge-small-en-v1.5`
 * understand domain terms such as DRM, IOL, PCMD, CMP, HVS, and PH-53.
 *
 * Dynamic acronyms imported via Bulk JSON or auto-mined from facts are stored
 * separately in localStorage (`fact_store_acronyms_v1`) and merged on top of
 * this seed so imported definitions can add or override entries without touching code.
 */
export const RAILWAY_ACRONYMS: Record<string, string> = {
  PCMD: 'Principal Chief Medical Director',
  CMS: 'Chief Medical Superintendent',
  CMO: 'Chief Medical Officer',
  MD: 'Medical Director',
  CMP: 'Contract Medical Practitioner',
  HVS: 'Honorary Visiting Specialist',
  DRM: 'Divisional Railway Manager',
  ADRM: 'Additional Divisional Railway Manager',
  CWM: 'Chief Workshop Manager',
  GM: 'General Manager',
  AGM: 'Additional General Manager',
  PHOD: 'Principal Head of Department',
  CHOD: 'Chief Head of Department',
  HOD: 'Head of Department',
  PCMM: 'Principal Chief Materials Manager',
  CMM: 'Chief Materials Manager',
  SMM: 'Senior Materials Manager',
  AMM: 'Assistant Materials Manager',
  PCME: 'Principal Chief Mechanical Engineer',
  PCE: 'Principal Chief Engineer',
  PFA: 'Principal Financial Adviser',
  CAO: 'Chief Administrative Officer',
  SAG: 'Senior Administrative Grade',
  JAG: 'Junior Administrative Grade',
  SG: 'Selection Grade',
  SS: 'Senior Scale',
  LSW: 'Lump Sum Works',
  LSG: 'Lump Sum Grant',
  OOT: 'Out of Turn Works',
  PAC: 'Proprietary Article Certificate',
  AAC: 'Annual Anticipated Consumption',
  EAC: 'Estimated Annual Consumption',
  IOL: 'Intraocular Lens eye lens cataract surgery',
  AMC: 'Annual Maintenance Contract',
  'M&P': 'Machinery and Plant',
  'T&P': 'Tools and Plant',
  RSP: 'Rolling Stock Programme',
  LAW: 'Lump Sum Approved Works',
  LD: 'Liquidated Damages penalty',
  EMD: 'Earnest Money Deposit',
  PG: 'Performance Guarantee',
  SD: 'Security Deposit',
  DOC: 'Date of Completion',
  EOT: 'Extension of Time',
  OTE: 'Open Tender Enquiry',
  LTE: 'Limited Tender Enquiry',
  STE: 'Single Tender Enquiry',
  GEM: 'Government e-Marketplace',
  RDSO: 'Research Designs and Standards Organisation',
  GCC: 'General Conditions of Contract',
  RRSK: 'Rashtriya Rail Sanraksha Kosh safety fund',
  DRF: 'Depreciation Reserve Fund',
  DF: 'Development Fund',
  OLWR: 'Open Line Works Revenue',
  'PH-16': 'Plan Head 16 Traffic Facilities',
  'PH-17': 'Plan Head 17 Computerisation IT',
  'PH-18': 'Plan Head 18 Railway Research',
  'PH-31': 'Plan Head 31 Track Renewals',
  'PH-32': 'Plan Head 32 Bridge Works',
  'PH-33': 'Plan Head 33 Signalling and Telecom',
  'PH-41': 'Plan Head 41 Machinery and Plant',
  'PH-42': 'Plan Head 42 Workshops',
  'PH-51': 'Plan Head 51 Staff Quarters',
  'PH-52': 'Plan Head 52 Amenities for Staff',
  'PH-53': 'Plan Head 53 Passenger Amenities',
  'PH-64': 'Plan Head 64 Other Specified Works',
  'PH-65': 'Plan Head 65 Training and HRD',
};

const CUSTOM_ACRONYMS_KEY = 'fact_store_acronyms_v1';

const CODE_QUERY_RE =
  /^(?:item\s*\d+|ph[-\s]?\d{2}|[a-g][-\s]\d+(?:\.\d+)?(?:\([a-z0-9]+\))?|msop\s*[a-g][-\s]\d+)/i;

const MINE_ACRONYM_RE =
  /\b([A-Z][a-zA-Z/-]+(?:\s+(?:of|for|and|in|on|to|[A-Z][a-zA-Z/-]+)){1,6})\s*\(([A-Z][A-Z0-9&/-]{1,6})\)/g;

const IGNORED_MINED_CODES = new Set(['ITEM', 'RS', 'NO', 'DT', 'PARA', 'PDF', 'INR', 'PH', 'ZH', 'IC']);

export function loadCustomAcronyms(): Record<string, string> {
  try {
    const raw = localStorage.getItem(CUSTOM_ACRONYMS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'string' && k.trim() && v.trim()) {
        clean[k.trim().toUpperCase()] = v.trim();
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function saveCustomAcronyms(map: Record<string, string>): void {
  try {
    localStorage.setItem(CUSTOM_ACRONYMS_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

/**
 * Returns the runtime merged acronym dictionary (base seed + dynamic overrides).
 */
export function getMergedAcronyms(): Record<string, string> {
  return {
    ...RAILWAY_ACRONYMS,
    ...loadCustomAcronyms(),
  };
}

/**
 * Upserts new or updated acronym definitions into localStorage and returns
 * the list of uppercase codes that actually changed (for selective re-embedding).
 */
export function upsertCustomAcronyms(entries: Record<string, string>): string[] {
  const existingCustom = loadCustomAcronyms();
  const prevMerged = { ...RAILWAY_ACRONYMS, ...existingCustom };
  const changed: string[] = [];

  for (const [rawKey, rawVal] of Object.entries(entries)) {
    const key = rawKey.trim().toUpperCase();
    const val = rawVal.trim();
    if (!key || !val) continue;
    if (prevMerged[key] !== val) {
      changed.push(key);
    }
    existingCustom[key] = val;
  }

  if (changed.length > 0) {
    saveCustomAcronyms(existingCustom);
  }
  return changed;
}

/**
 * Auto-mines `Full Term (ACRONYM)` pairs from plain text (e.g. attribute/context_note),
 * returning only pairs that are new or different from the current merged map.
 */
export function mineAcronymsFromText(
  text: string,
  currentMerged: Record<string, string> = getMergedAcronyms()
): Record<string, string> {
  const found: Record<string, string> = {};
  if (!text) return found;

  MINE_ACRONYM_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = MINE_ACRONYM_RE.exec(text)) !== null) {
    const fullTerm = match[1].replace(/\s+/g, ' ').trim();
    const code = match[2].trim().toUpperCase();

    if (IGNORED_MINED_CODES.has(code)) continue;
    if (code.length < 2 || fullTerm.length <= code.length + 2) continue;
    // Skip if already present with the same definition
    if (currentMerged[code] && currentMerged[code].toLowerCase() === fullTerm.toLowerCase()) {
      continue;
    }
    // Skip if already defined in base seed unless explicitly imported via JSON `acronyms` block
    if (currentMerged[code]) continue;

    found[code] = fullTerm;
  }
  return found;
}

/**
 * Returns true for short queries (< 4 chars) or Railway code lookups like
 * `PH-53`, `Item 39`, `B-47`, `A-1(A)`, `E-12` so hybrid search routes them keyword-first.
 */
export function isCodeLikeQuery(query: string): boolean {
  const trimmed = query.trim();
  if (!trimmed) return false;
  if (trimmed.length < 4) return true;
  if (CODE_QUERY_RE.test(trimmed)) return true;
  // Single compact uppercase code token like "PCMD", "IOL", "EMD", "LSW", "CMP", "HVS"
  if (/^[A-Z0-9&()/-]{2,6}$/.test(trimmed)) return true;
  return false;
}

/**
 * Appends expanded meanings of any recognized Railway acronyms found in `text`.
 */
export function expandRailwayAcronyms(
  text: string,
  acronyms: Record<string, string> = getMergedAcronyms()
): string {
  if (!text) return text;

  const found: string[] = [];
  const seen = new Set<string>();

  // Match plan head codes like "PH 53" or "PH-53"
  const phMatches = text.matchAll(/\bPH[-\s]?(\d{2})\b/gi);
  for (const m of phMatches) {
    const key = `PH-${m[1]}`;
    const expansion = acronyms[key];
    if (expansion && !seen.has(key)) {
      seen.add(key);
      found.push(expansion);
    }
  }

  // Match word/acronym tokens including M&P and T&P
  const tokens = text.match(/\b[A-Za-z][A-Za-z&]{1,6}\b/g) || [];
  for (const rawTok of tokens) {
    const key = rawTok.toUpperCase();
    const expansion = acronyms[key];
    if (expansion && !seen.has(key)) {
      seen.add(key);
      found.push(expansion);
    }
  }

  if (found.length === 0) return text;
  return `${text}. ${found.join('. ')}`;
}
