-- NagarNudge Initial Schema, PostGIS, Views, RPCs, RLS, and Storage Policies
-- Run in order against a Supabase Postgres database.

-- 1. Extensions
create schema if not exists extensions;
create extension if not exists postgis with schema extensions;
create extension if not exists pgcrypto with schema extensions;

-- 2. Enums
do $$ begin
  create type public.issue_category as enum (
    'pothole',
    'garbage',
    'streetlight',
    'water_leak',
    'drainage',
    'illegal_dumping',
    'other'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.issue_severity as enum (
    'low',
    'medium',
    'high',
    'critical'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.issue_status as enum (
    'filed',
    'acknowledged',
    'in_progress',
    'escalated',
    'resolved_claimed',
    'verified',
    'reopened',
    'rejected'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.complaint_language as enum ('en', 'kn');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.actor_type as enum ('agent', 'citizen', 'authority', 'system');
exception when duplicate_object then null; end $$;

-- 3. Public code sequence
create sequence if not exists public.issue_public_code_seq start 1001;

-- 4. Tables
create table if not exists public.departments (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  city_slug text not null default 'bengaluru-demo',
  description text,
  sla_hours integer not null check (sla_hours > 0 and sla_hours <= 8760),
  escalation_chain jsonb not null check (jsonb_typeof(escalation_chain) = 'array'),
  is_demo boolean not null default true,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.department_routes (
  id uuid primary key default gen_random_uuid(),
  city_slug text not null,
  category public.issue_category not null,
  ward_code text,
  department_id uuid not null references public.departments(id) on delete restrict,
  priority integer not null default 100 check (priority >= 0),
  created_at timestamptz not null default now()
);

-- Enforce unique city/category/ward (treating null ward as distinct sentinel)
create unique index if not exists idx_department_routes_unique_route
  on public.department_routes (city_slug, category, coalesce(ward_code, ''));

create table if not exists public.report_drafts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  draft_photo_path text,
  draft_thumb_path text,
  image_checksum text,
  image_mime_type text,
  image_byte_size integer check (image_byte_size is null or (image_byte_size > 0 and image_byte_size <= 5242880)),
  image_width integer check (image_width is null or (image_width >= 32 and image_width <= 4096)),
  image_height integer check (image_height is null or (image_height >= 32 and image_height <= 4096)),
  lat double precision not null check (lat >= -90 and lat <= 90),
  lng double precision not null check (lng >= -180 and lng <= 180),
  address_label text check (address_label is null or char_length(address_label) <= 180),
  ward_code text check (ward_code is null or char_length(ward_code) <= 40),
  user_note text check (user_note is null or char_length(user_note) <= 500),
  locale public.complaint_language not null default 'en',
  analysis_json jsonb,
  analysis_model text,
  analysis_status text not null default 'pending'
    check (analysis_status in ('pending', 'complete', 'manual_required', 'rejected', 'expired')),
  consumed_issue_id uuid,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours')
);

create table if not exists public.issues (
  id uuid primary key default gen_random_uuid(),
  public_code text not null unique,
  submission_id uuid unique,
  draft_id uuid unique,
  city_slug text not null default 'bengaluru-demo',
  category public.issue_category not null,
  severity public.issue_severity not null,
  status public.issue_status not null default 'filed',
  previous_status public.issue_status,
  title text not null check (char_length(title) between 1 and 100),
  description text not null check (char_length(description) between 1 and 1000),
  complaint_en text not null check (char_length(complaint_en) between 1 and 4000),
  complaint_kn text check (complaint_kn is null or char_length(complaint_kn) <= 4500),
  complaint_language public.complaint_language not null default 'en',
  lat double precision not null check (lat >= -90 and lat <= 90),
  lng double precision not null check (lng >= -180 and lng <= 180),
  location extensions.geography(Point, 4326) generated always as (
    extensions.st_setsrid(extensions.st_makepoint(lng, lat), 4326)::extensions.geography
  ) stored,
  address_label text check (address_label is null or char_length(address_label) <= 180),
  ward_code text check (ward_code is null or char_length(ward_code) <= 40),
  department_id uuid not null references public.departments(id) on delete restrict,
  sla_due_at timestamptz not null,
  next_action_at timestamptz,
  escalation_level smallint not null default 0 check (escalation_level between 0 and 3),
  support_count integer not null default 1 check (support_count >= 0),
  is_sample boolean not null default false,
  is_demo_time boolean not null default true,
  last_authority_action_at timestamptz,
  agent_lock_token uuid,
  agent_lock_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  resolved_claimed_at timestamptz,
  verified_at timestamptz
);

create table if not exists public.issue_owners (
  issue_id uuid primary key references public.issues(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.issue_media (
  id uuid primary key default gen_random_uuid(),
  issue_id uuid not null references public.issues(id) on delete cascade,
  kind text not null check (kind in ('before', 'after')),
  storage_path text not null,
  thumbnail_path text not null,
  mime_type text not null check (mime_type in ('image/jpeg', 'image/png', 'image/webp')),
  byte_size integer not null check (byte_size > 0 and byte_size <= 5242880),
  width integer not null check (width >= 32 and width <= 4096),
  height integer not null check (height >= 32 and height <= 4096),
  uploaded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.supports (
  issue_id uuid not null references public.issues(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (issue_id, user_id)
);

create table if not exists public.events (
  id bigint generated always as identity primary key,
  issue_id uuid not null references public.issues(id) on delete cascade,
  actor_type public.actor_type not null,
  actor_label text not null check (char_length(actor_label) between 1 and 120),
  event_type text not null check (char_length(event_type) between 1 and 64),
  message text not null check (char_length(message) between 1 and 500),
  reason text check (reason is null or char_length(reason) <= 500),
  metadata jsonb not null default '{}'::jsonb,
  idempotency_key text,
  is_public boolean not null default true,
  created_at timestamptz not null default now()
);

create unique index if not exists idx_events_idempotency_key
  on public.events (idempotency_key)
  where idempotency_key is not null;

-- Prevent updates and deletes on append-only events table
create or replace function public.prevent_event_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'events table is append-only';
end;
$$;

drop trigger if exists trg_events_append_only on public.events;
create trigger trg_events_append_only
  before update or delete on public.events
  for each row execute function public.prevent_event_mutation();

create table if not exists public.agent_runs (
  id uuid primary key default gen_random_uuid(),
  trigger_type text not null check (trigger_type in ('cron', 'manual')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  processed_count integer not null default 0,
  success_count integer not null default 0,
  skipped_count integer not null default 0,
  failure_count integer not null default 0,
  status text not null check (status in ('running', 'success', 'partial', 'failed')),
  summary text not null default ''
);

create table if not exists public.rate_limit_windows (
  key_hash text not null,
  route_key text not null,
  window_start timestamptz not null,
  request_count integer not null default 0 check (request_count >= 0),
  primary key (key_hash, route_key, window_start)
);

-- 5. Indexes
create index if not exists idx_issues_location_gist on public.issues using gist (location);
create index if not exists idx_issues_due on public.issues (status, next_action_at);
create index if not exists idx_issues_city_cat_created on public.issues (city_slug, category, created_at desc);
create index if not exists idx_issues_dept_status_sla on public.issues (department_id, status, sla_due_at);
create index if not exists idx_events_issue_created on public.events (issue_id, created_at asc);
create index if not exists idx_issue_owners_user on public.issue_owners (user_id, issue_id);
create index if not exists idx_supports_issue on public.supports (issue_id);
create index if not exists idx_dept_routes_lookup on public.department_routes (city_slug, category, ward_code, priority);
create index if not exists idx_report_drafts_owner_exp on public.report_drafts (owner_id, expires_at);
create index if not exists idx_rate_limit_window_start on public.rate_limit_windows (window_start);
create index if not exists idx_issue_media_issue on public.issue_media (issue_id, created_at asc);

-- 6. Public-safe views (security_invoker ensures RLS applies)
create or replace view public.public_issues_view
with (security_invoker = true) as
select
  i.id,
  i.public_code,
  i.city_slug,
  i.category,
  i.severity,
  i.status,
  i.previous_status,
  i.title,
  i.description,
  i.complaint_en,
  i.complaint_kn,
  i.complaint_language,
  i.lat,
  i.lng,
  i.address_label,
  i.ward_code,
  i.department_id,
  d.name as department_name,
  d.is_demo as department_is_demo,
  d.escalation_chain,
  i.sla_due_at,
  i.next_action_at,
  i.escalation_level,
  i.support_count,
  i.is_sample,
  i.is_demo_time,
  i.created_at,
  i.updated_at,
  i.resolved_claimed_at,
  i.verified_at
from public.issues i
join public.departments d on d.id = i.department_id;

create or replace view public.public_events_view
with (security_invoker = true) as
select
  e.id,
  e.issue_id,
  e.actor_type,
  e.actor_label,
  e.event_type,
  e.message,
  e.reason,
  e.metadata,
  e.created_at
from public.events e
where e.is_public = true;

-- 7. RPCs (strict search_path and minimum privileges)
create or replace function public.next_public_code()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  seq_val bigint;
begin
  select nextval('public.issue_public_code_seq') into seq_val;
  return 'NN-' || lpad(seq_val::text, 6, '0');
end;
$$;
revoke all on function public.next_public_code() from public, anon, authenticated;
grant execute on function public.next_public_code() to service_role;

create or replace function public.find_nearby_issues(
  p_lat double precision,
  p_lng double precision,
  p_radius_meters integer,
  p_category public.issue_category,
  p_limit integer default 3
)
returns table (
  id uuid,
  public_code text,
  category public.issue_category,
  status public.issue_status,
  severity public.issue_severity,
  title text,
  distance_meters double precision,
  support_count integer,
  thumbnail_path text
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    i.id,
    i.public_code,
    i.category,
    i.status,
    i.severity,
    i.title,
    extensions.st_distance(
      i.location,
      extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography
    ) as distance_meters,
    i.support_count,
    (
      select m.thumbnail_path
      from public.issue_media m
      where m.issue_id = i.id and m.kind = 'before'
      order by m.created_at asc
      limit 1
    ) as thumbnail_path
  from public.issues i
  where i.category = p_category
    and i.status not in ('verified', 'rejected')
    and extensions.st_dwithin(
      i.location,
      extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography,
      greatest(1, least(p_radius_meters, 500))
    )
  order by distance_meters asc, i.created_at desc
  limit greatest(1, least(p_limit, 10));
$$;
revoke all on function public.find_nearby_issues(double precision, double precision, integer, public.issue_category, integer) from public, anon, authenticated;
grant execute on function public.find_nearby_issues(double precision, double precision, integer, public.issue_category, integer) to service_role;

create or replace function public.claim_due_issues(
  p_limit integer default 10,
  p_lock_ttl_seconds integer default 120,
  p_lock_token uuid default gen_random_uuid()
)
returns table (
  id uuid,
  public_code text,
  category public.issue_category,
  severity public.issue_severity,
  status public.issue_status,
  previous_status public.issue_status,
  title text,
  lat double precision,
  lng double precision,
  department_id uuid,
  sla_due_at timestamptz,
  next_action_at timestamptz,
  escalation_level smallint,
  support_count integer,
  is_demo_time boolean,
  last_authority_action_at timestamptz,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  return query
  with candidates as (
    select i.id
    from public.issues i
    where i.status in ('filed', 'acknowledged', 'in_progress', 'escalated', 'reopened')
      and i.next_action_at is not null
      and i.next_action_at <= now()
      and (i.agent_lock_until is null or i.agent_lock_until < now())
    order by i.next_action_at asc,
      case i.severity
        when 'critical' then 1
        when 'high' then 2
        when 'medium' then 3
        else 4
      end asc,
      i.created_at asc
    limit greatest(1, least(p_limit, 10))
    for update skip locked
  )
  update public.issues i
  set
    agent_lock_token = p_lock_token,
    agent_lock_until = now() + make_interval(secs => greatest(15, least(p_lock_ttl_seconds, 600)))
  from candidates c
  where i.id = c.id
  returning
    i.id,
    i.public_code,
    i.category,
    i.severity,
    i.status,
    i.previous_status,
    i.title,
    i.lat,
    i.lng,
    i.department_id,
    i.sla_due_at,
    i.next_action_at,
    i.escalation_level,
    i.support_count,
    i.is_demo_time,
    i.last_authority_action_at,
    i.created_at;
end;
$$;
revoke all on function public.claim_due_issues(integer, integer, uuid) from public, anon, authenticated;
grant execute on function public.claim_due_issues(integer, integer, uuid) to service_role;

create or replace function public.consume_rate_limit(
  p_key_hash text,
  p_route_key text,
  p_window_seconds integer,
  p_limit integer
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_bucket timestamptz;
  v_count integer;
begin
  v_bucket := to_timestamp(
    floor(extract(epoch from now()) / greatest(1, p_window_seconds)) * greatest(1, p_window_seconds)
  );
  insert into public.rate_limit_windows (key_hash, route_key, window_start, request_count)
  values (p_key_hash, p_route_key, v_bucket, 1)
  on conflict (key_hash, route_key, window_start)
  do update set request_count = public.rate_limit_windows.request_count + 1
  returning request_count into v_count;

  return v_count <= p_limit;
end;
$$;
revoke all on function public.consume_rate_limit(text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_rate_limit(text, text, integer, integer) to service_role;

-- 8. Row Level Security (RLS)
alter table public.departments enable row level security;
alter table public.department_routes enable row level security;
alter table public.report_drafts enable row level security;
alter table public.issues enable row level security;
alter table public.issue_owners enable row level security;
alter table public.issue_media enable row level security;
alter table public.supports enable row level security;
alter table public.events enable row level security;
alter table public.agent_runs enable row level security;
alter table public.rate_limit_windows enable row level security;

-- Public read policies (read-only)
drop policy if exists departments_public_read on public.departments;
create policy departments_public_read on public.departments
  for select using (is_active = true);

drop policy if exists department_routes_public_read on public.department_routes;
create policy department_routes_public_read on public.department_routes
  for select using (true);

drop policy if exists issues_public_read on public.issues;
create policy issues_public_read on public.issues
  for select using (true);

drop policy if exists issue_media_public_read on public.issue_media;
create policy issue_media_public_read on public.issue_media
  for select using (true);

drop policy if exists events_public_read on public.events;
create policy events_public_read on public.events
  for select using (is_public = true);

-- Drafts: owner read only; mutations handled by server/admin client
drop policy if exists report_drafts_owner_select on public.report_drafts;
create policy report_drafts_owner_select on public.report_drafts
  for select using (auth.uid() = owner_id);

-- Ownership: owner may read only their own mapping
drop policy if exists issue_owners_owner_select on public.issue_owners;
create policy issue_owners_owner_select on public.issue_owners
  for select using (auth.uid() = user_id);

-- Supports: user may read only their own support rows
drop policy if exists supports_owner_select on public.supports;
create policy supports_owner_select on public.supports
  for select using (auth.uid() = user_id);

-- agent_runs and rate_limit_windows have no anon/authenticated policies (service_role only).

-- 9. Realtime publication
do $$ begin
  alter publication supabase_realtime add table public.events;
exception when duplicate_object then null; end $$;

do $$ begin
  alter publication supabase_realtime add table public.issues;
exception when duplicate_object then null; end $$;

-- 10. Storage buckets & policies
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'report-drafts',
  'report-drafts',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update set
  public = false,
  file_size_limit = 5242880,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'issue-media',
  'issue-media',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update set
  public = true,
  file_size_limit = 5242880,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

-- Citizens can upload/read/delete ONLY inside their own UID folder of report-drafts
drop policy if exists drafts_owner_insert on storage.objects;
create policy drafts_owner_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'report-drafts'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists drafts_owner_select on storage.objects;
create policy drafts_owner_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'report-drafts'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists drafts_owner_delete on storage.objects;
create policy drafts_owner_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'report-drafts'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- Note: issue-media allows no direct client insert/update/delete; server/admin client writes confirmed media.
-- Public objects in issue-media are served via bucket public=true CDN URL without granting listing.
