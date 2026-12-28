-- Echo Fast Translate — Pure Bolt / Supabase Database Schema
-- Separate lightweight repo for ultra-fast zero-key lyrics translation.

create table if not exists public.translation_cache (
  id uuid primary key default gen_random_uuid(),
  source_text text not null,
  target_lang text not null,
  source_lang text not null default 'auto',
  detected_lang text,
  translated_text text not null,
  created_at timestamptz not null default now()
);

create unique index if not exists idx_translation_cache_lookup
  on public.translation_cache (target_lang, md5(source_text));
