-- Agent persona (v3 characters). SKETCH — do not apply to production until
-- reviewed. Preview testing stores the host default in the browser so this
-- migration can stay unapplied.
--
-- Touches meeting tables only. Does not touch restaurant or billing tables.

alter table public.meetings add column if not exists agent_persona jsonb;
comment on column public.meetings.agent_persona is
  'Optional {preset,name,tone} for this meeting''s AI agent. NULL = host default.';

create table if not exists public.host_agent_prefs (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  preset     text not null default 'q'        check (preset in ('q','moss','blink','orbit','puff')),
  name       text not null default 'Quantlys' check (char_length(name) between 1 and 24),
  tone       text not null default 'neutral'  check (tone in ('neutral','friendly','direct')),
  voice      boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table public.host_agent_prefs enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'host_agent_prefs' and policyname = 'own agent prefs select') then
    create policy "own agent prefs select" on public.host_agent_prefs for select to authenticated
      using (auth.uid() = user_id);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'host_agent_prefs' and policyname = 'own agent prefs upsert') then
    create policy "own agent prefs upsert" on public.host_agent_prefs for insert to authenticated
      with check (auth.uid() = user_id);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'host_agent_prefs' and policyname = 'own agent prefs update') then
    create policy "own agent prefs update" on public.host_agent_prefs for update to authenticated
      using (auth.uid() = user_id) with check (auth.uid() = user_id);
  end if;
end $$;
