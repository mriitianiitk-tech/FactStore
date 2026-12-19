-- Fact Store Schema for Supabase (PostgreSQL + pg_trgm)
-- Recommended Region: Mumbai (ap-south-1)
-- No pgvector needed: fits 500,000+ facts on the 500 MB Free Tier.

create extension if not exists pg_trgm;

-- Immutable wrapper for array_to_string so it can be used in generated columns
create or replace function public.immutable_array_to_string(arr text[], sep text)
returns text
language sql
immutable
as $$
  select coalesce(array_to_string(arr, sep), '');
$$;

create table if not exists public.facts (
  id uuid primary key default gen_random_uuid(),
  entity text not null,
  attribute text not null,
  value_text text not null,
  value_num double precision,
  unit text,
  category text not null default 'General',
  aliases text[] not null default '{}',
  context_note text,
  source_ref text not null default 'Manual entry',
  effective_date date,
  status text not null default 'active' check (status in ('active', 'superseded')),
  superseded_by uuid references public.facts(id) on delete set null,
  search_blob text generated always as (
    coalesce(entity, '') || ' ' ||
    coalesce(attribute, '') || ' ' ||
    coalesce(value_text, '') || ' ' ||
    coalesce(category, '') || ' ' ||
    public.immutable_array_to_string(aliases, ' ') || ' ' ||
    coalesce(context_note, '') || ' ' ||
    coalesce(source_ref, '')
  ) stored,
  updated_at timestamptz not null default now()
);

-- Fast trigram index on active facts for sub-20ms fuzzy search
create index if not exists idx_facts_search_trgm
  on public.facts using gin (search_blob gin_trgm_ops)
  where status = 'active';

create index if not exists idx_facts_entity_attr_active
  on public.facts (lower(entity), lower(attribute))
  where status = 'active';

create index if not exists idx_facts_category_active
  on public.facts (category)
  where status = 'active';

create index if not exists idx_facts_superseded_by
  on public.facts (superseded_by)
  where superseded_by is not null;

-- Auto-update updated_at
create or replace function public.set_facts_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_facts_updated_at on public.facts;
create trigger trg_facts_updated_at
  before update on public.facts
  for each row execute function public.set_facts_updated_at();

-- Fuzzy search RPC using pg_trgm word_similarity + ilike
create or replace function public.search_facts(
  q text,
  limit_n int default 20,
  include_history boolean default false
)
returns table (
  id uuid,
  entity text,
  attribute text,
  value_text text,
  value_num double precision,
  unit text,
  category text,
  aliases text[],
  context_note text,
  source_ref text,
  effective_date date,
  status text,
  superseded_by uuid,
  updated_at timestamptz,
  score real
)
language sql
stable
as $$
  select
    f.id, f.entity, f.attribute, f.value_text, f.value_num, f.unit,
    f.category, f.aliases, f.context_note, f.source_ref, f.effective_date,
    f.status, f.superseded_by, f.updated_at,
    greatest(
      word_similarity(q, f.search_blob),
      case when f.search_blob ilike '%' || q || '%' then 0.9 else 0 end
    )::real as score
  from public.facts f
  where (include_history or f.status = 'active')
    and (
      q is null or trim(q) = ''
      or f.search_blob % q
      or f.search_blob ilike '%' || q || '%'
    )
  order by
    case when f.status = 'active' then 0 else 1 end,
    score desc,
    f.updated_at desc
  limit limit_n;
$$;

-- Row Level Security (single-user personal vault setup)
-- For personal use with anon key on a private Netlify URL, this enables full CRUD.
-- If you later add Supabase Auth, replace `using (true)` with `using (auth.role() = 'authenticated')`.
alter table public.facts enable row level security;

drop policy if exists "Allow personal fact store access" on public.facts;
create policy "Allow personal fact store access"
  on public.facts
  for all
  using (true)
  with check (true);

-- ============================================================================
-- Folders & Docs (Lazy-Load Organization)
-- Allows loading only selected Docs/Folders into browser RAM for 0 ms search.
-- ============================================================================

create table if not exists public.folders (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists public.docs (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  folder_id uuid references public.folders(id) on delete set null,
  created_at timestamptz not null default now()
);

create unique index if not exists idx_docs_name_folder
  on public.docs (lower(name), coalesce(folder_id, '00000000-0000-0000-0000-000000000000'::uuid));

alter table public.facts
  add column if not exists doc_id uuid references public.docs(id) on delete set null;

alter table public.facts
  add column if not exists chain_id uuid;

alter table public.facts
  add column if not exists related_group_id uuid;

create index if not exists idx_facts_doc_active
  on public.facts (doc_id)
  where status = 'active';

create index if not exists idx_facts_chain_id
  on public.facts (chain_id)
  where chain_id is not null;

create index if not exists idx_facts_related_group_id
  on public.facts (related_group_id)
  where related_group_id is not null;

-- Lightweight metadata RPC: returns docs with active fact counts without fetching facts
create or replace function public.get_docs_with_counts()
returns table (
  id uuid,
  name text,
  folder_id uuid,
  created_at timestamptz,
  fact_count bigint
)
language sql
stable
as $$
  select
    d.id,
    d.name,
    d.folder_id,
    d.created_at,
    count(f.id) filter (where f.status = 'active') as fact_count
  from public.docs d
  left join public.facts f on f.doc_id = d.id
  group by d.id, d.name, d.folder_id, d.created_at
  order by lower(d.name);
$$;

alter table public.folders enable row level security;
drop policy if exists "Allow personal folders access" on public.folders;
create policy "Allow personal folders access"
  on public.folders
  for all
  using (true)
  with check (true);

alter table public.docs enable row level security;
drop policy if exists "Allow personal docs access" on public.docs;
create policy "Allow personal docs access"
  on public.docs
  for all
  using (true)
  with check (true);

-- Dynamic Railway Acronyms (merged on top of base seed for semantic search)
create table if not exists public.acronyms (
  code text primary key,
  expansion text not null,
  updated_at timestamptz not null default now()
);

alter table public.acronyms enable row level security;
drop policy if exists "Allow personal acronyms access" on public.acronyms;
create policy "Allow personal acronyms access"
  on public.acronyms
  for all
  using (true)
  with check (true);
