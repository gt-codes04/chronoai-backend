-- ChronoAI: events table with Row Level Security.
-- Run in Supabase: Dashboard > SQL Editor > paste > Run (or `supabase db push`).

create extension if not exists pgcrypto;

create table if not exists public.events (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references auth.users (id) on delete cascade,
  title            text not null check (char_length(title) between 1 and 200),
  description      text not null default '' check (char_length(description) <= 2000),
  location         text check (char_length(location) <= 300),
  start_time       timestamptz not null,
  end_time         timestamptz not null,
  all_day          boolean not null default false,
  timezone         text not null default 'UTC',
  category         text not null default 'personal' check (category in ('work', 'personal', 'health', 'social')),
  color            text check (color ~ '^#[0-9a-fA-F]{6}$'),
  recurrence_rule  text check (char_length(recurrence_rule) <= 500),
  reminder_minutes integer[] not null default '{}',
  attendees        text[] not null default '{}',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint events_end_after_start check (end_time > start_time)
);

-- Most queries are "this user's events in a date range".
create index if not exists events_user_start_idx on public.events (user_id, start_time);
create index if not exists events_user_end_idx on public.events (user_id, end_time);

-- Keep updated_at current on every update.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists events_set_updated_at on public.events;
create trigger events_set_updated_at
  before update on public.events
  for each row execute function public.set_updated_at();

-- Row Level Security: a user can only ever see and change their own events,
-- even if the API had a bug. The backend calls Supabase with the user's JWT.
alter table public.events enable row level security;

drop policy if exists "events_select_own" on public.events;
create policy "events_select_own" on public.events
  for select using (auth.uid() = user_id);

drop policy if exists "events_insert_own" on public.events;
create policy "events_insert_own" on public.events
  for insert with check (auth.uid() = user_id);

drop policy if exists "events_update_own" on public.events;
create policy "events_update_own" on public.events
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "events_delete_own" on public.events;
create policy "events_delete_own" on public.events
  for delete using (auth.uid() = user_id);
