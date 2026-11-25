-- SAPAR shared reports and events (AGENTS.md §11). Applied with: supabase db push
-- Raw reports are private. Only the server (service role) writes. Public reads see sanitized, non-demo events.

create table public.reports (
  id            uuid primary key,
  session_id    uuid        not null,
  poi_id        text        not null check (char_length(poi_id) between 1 and 128),
  body          text        not null check (char_length(body) between 1 and 1000),
  created_at    timestamptz not null,
  received_at   timestamptz not null default now(),
  demo          boolean     not null default false,
  payload_hash  text        not null check (payload_hash ~ '^[a-f0-9]{64}$')
);
create index reports_poi_id_idx on public.reports (poi_id);
create index reports_created_at_idx on public.reports (created_at);

create table public.events (
  id            uuid primary key,
  report_id     uuid references public.reports (id) on delete cascade,
  poi_id        text,
  edge_id       text,
  type          text        not null check (type in ('closure','crowd','parking','toilet','price','weather','waste','other')),
  severity      text        not null check (severity in ('info','warning','critical')),
  status        text        not null check (status in ('unverified','confirmed','expired')),
  confidence    numeric(3,2) not null check (confidence between 0 and 1),
  source        text        not null check (source in ('official','provider','community','demo')),
  description   text        not null check (char_length(description) between 1 and 500),
  observed_at   timestamptz not null,
  expires_at    timestamptz not null,
  wait_minutes  integer check (wait_minutes >= 0),
  price_kzt     integer check (price_kzt >= 0),
  demo          boolean     not null default false,
  created_at    timestamptz not null default now(),
  constraint events_target check (poi_id is not null or edge_id is not null),
  constraint events_expiry check (expires_at > observed_at)
);
create index events_poi_id_idx on public.events (poi_id);
create index events_expires_at_idx on public.events (expires_at);
create index events_created_at_idx on public.events (created_at);

alter table public.reports enable row level security;
alter table public.events enable row level security;

-- No policies on reports: anon/authenticated cannot read or write raw reports.
-- Events: public read of live, non-demo events only. No public writes.
create policy events_public_read on public.events
  for select to anon, authenticated
  using (demo = false and status <> 'expired' and expires_at > now());

-- Atomic report + events insert. Returns 'conflict' if the report id (or an event id) already exists.
create function public.submit_report(p_report jsonb, p_events jsonb)
returns text
language plpgsql
security invoker
set search_path = public
as $$
begin
  insert into public.reports (id, session_id, poi_id, body, created_at, demo, payload_hash)
  values (
    (p_report->>'id')::uuid,
    (p_report->>'session_id')::uuid,
    p_report->>'poi_id',
    p_report->>'body',
    (p_report->>'created_at')::timestamptz,
    coalesce((p_report->>'demo')::boolean, false),
    p_report->>'payload_hash'
  );

  insert into public.events (
    id, report_id, poi_id, edge_id, type, severity, status, confidence, source,
    description, observed_at, expires_at, wait_minutes, price_kzt, demo
  )
  select
    (e->>'id')::uuid,
    (p_report->>'id')::uuid,
    e->>'poi_id',
    e->>'edge_id',
    e->>'type',
    e->>'severity',
    e->>'status',
    (e->>'confidence')::numeric,
    e->>'source',
    e->>'description',
    (e->>'observed_at')::timestamptz,
    (e->>'expires_at')::timestamptz,
    (e->>'wait_minutes')::integer,
    (e->>'price_kzt')::integer,
    coalesce((p_report->>'demo')::boolean, false)
  from jsonb_array_elements(coalesce(p_events, '[]'::jsonb)) as e;

  return 'inserted';
exception
  when unique_violation then
    return 'conflict';
end;
$$;

revoke all on function public.submit_report(jsonb, jsonb) from public, anon, authenticated;
