-- pgTAP RLS, Security, Spatial & Concurrency Tests for NagarNudge
-- Run with: supabase test db (requires local Supabase CLI + Docker or Postgres with pgTAP)

begin;
select plan(12);

-- 1. Verify RLS is enabled on every exposed table
select ok((select relrowsecurity from pg_class where oid = 'public.issues'::regclass), 'RLS enabled on issues');
select ok((select relrowsecurity from pg_class where oid = 'public.events'::regclass), 'RLS enabled on events');
select ok((select relrowsecurity from pg_class where oid = 'public.report_drafts'::regclass), 'RLS enabled on report_drafts');
select ok((select relrowsecurity from pg_class where oid = 'public.issue_owners'::regclass), 'RLS enabled on issue_owners');
select ok((select relrowsecurity from pg_class where oid = 'public.agent_runs'::regclass), 'RLS enabled on agent_runs');
select ok((select relrowsecurity from pg_class where oid = 'public.rate_limit_windows'::regclass), 'RLS enabled on rate_limit_windows');

-- 2. Verify anonymous role cannot write directly to issues or events
set local role anon;
select throws_ok(
  $$insert into public.issues (public_code, category, severity, title, description, complaint_en, lat, lng, department_id, sla_due_at)
    values ('NN-HACK', 'pothole', 'low', 'hack', 'hack description', 'hack complaint text long enough', 12.97, 77.59, '11111111-1111-4111-8111-111111111101', now())$$,
  '42501',
  null,
  'anon cannot insert directly into issues'
);

select throws_ok(
  $$insert into public.events (issue_id, actor_type, actor_label, event_type, message)
    values ('22222222-2222-4222-8222-222222220001', 'citizen', 'Hacker', 'report_filed', 'spoofed event')$$,
  '42501',
  null,
  'anon cannot insert directly into events'
);

select is_empty(
  $$select * from public.issue_owners$$,
  'anon cannot read issue_owners'
);

select is_empty(
  $$select * from public.agent_runs$$,
  'anon cannot read agent_runs'
);

reset role;

-- 3. Verify events table is append-only even for privileged role
select throws_ok(
  $$update public.events set message = 'tampered' where idempotency_key = 'seed:101:filed'$$,
  null,
  'events table is append-only',
  'events cannot be updated'
);

-- 4. Verify find_nearby_issues returns seeded pothole within 50m
select ok(
  exists (
    select 1 from public.find_nearby_issues(12.97841, 77.64081, 50, 'pothole', 3)
    where public_code = 'NN-000101'
  ),
  'find_nearby_issues finds NN-000101 within 50m'
);

select * from finish();
rollback;
