export type FactStatus = 'active' | 'superseded';

export interface SupersedesHint {
  entity?: string;
  attribute?: string;
  old_value?: string | null;
  note?: string | null;
}

export interface Folder {
  id: string;
  name: string;
  created_at: string;
}

export interface Doc {
  id: string;
  name: string;
  folder_id: string | null;
  fact_count?: number;
  created_at: string;
}

export interface Fact {
  id: string;
  doc_id?: string | null;
  chain_id?: string | null;
  related_group_id?: string | null;
  entity: string;
  attribute: string;
  value_text: string;
  value_num: number | null;
  unit: string | null;
  category: string;
  aliases: string[];
  context_note: string | null;
  source_ref: string;
  effective_date: string | null;
  status: FactStatus;
  superseded_by: string | null;
  updated_at: string;
}

export interface ImportFactInput {
  entity: string;
  attribute: string;
  value_text: string;
  value_num?: number | null;
  unit?: string | null;
  category?: string;
  aliases?: string[];
  context_note?: string | null;
  source_ref?: string;
  effective_date?: string | null;
  supersedes_hint?: SupersedesHint | null;
}

export interface SupabaseConfig {
  url: string;
  anonKey: string;
}
