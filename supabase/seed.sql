-- NagarNudge Demo Seed Data (Bengaluru Demo — NOT an official government integration)
-- All departments have is_demo=true and all sample issues have is_sample=true.

insert into public.departments (id, slug, name, city_slug, description, sla_hours, escalation_chain, is_demo, is_active)
values
  (
    '11111111-1111-4111-8111-111111111101',
    'roads-footpaths',
    'Roads & Footpaths (Demo)',
    'bengaluru-demo',
    'Demo department for potholes, broken pavement, and road surface hazards.',
    48,
    '[{"level":1,"title":"Ward Supervisor (Demo)"},{"level":2,"title":"Zone Engineer (Demo)"},{"level":3,"title":"City Grievance Desk (Demo)"}]'::jsonb,
    true, true
  ),
  (
    '11111111-1111-4111-8111-111111111102',
    'solid-waste',
    'Solid Waste Management (Demo)',
    'bengaluru-demo',
    'Demo department for uncollected garbage and illegal dumping.',
    24,
    '[{"level":1,"title":"Ward Supervisor (Demo)"},{"level":2,"title":"Zone Sanitation Lead (Demo)"},{"level":3,"title":"City Grievance Desk (Demo)"}]'::jsonb,
    true, true
  ),
  (
    '11111111-1111-4111-8111-111111111103',
    'street-lighting',
    'Street Lighting (Demo)',
    'bengaluru-demo',
    'Demo department for non-functional streetlights and dark crossings.',
    36,
    '[{"level":1,"title":"Ward Electrical Lead (Demo)"},{"level":2,"title":"Zone Engineer (Demo)"},{"level":3,"title":"City Grievance Desk (Demo)"}]'::jsonb,
    true, true
  ),
  (
    '11111111-1111-4111-8111-111111111104',
    'water-drainage',
    'Water & Drainage (Demo)',
    'bengaluru-demo',
    'Demo department for water pipe leaks, overflowing drains, and waterlogging.',
    24,
    '[{"level":1,"title":"Ward Supervisor (Demo)"},{"level":2,"title":"Zone Hydraulics Engineer (Demo)"},{"level":3,"title":"City Grievance Desk (Demo)"}]'::jsonb,
    true, true
  ),
  (
    '11111111-1111-4111-8111-111111111105',
    'general-civic',
    'General Civic Desk (Demo)',
    'bengaluru-demo',
    'Configured fallback desk for categories without a specific route.',
    72,
    '[{"level":1,"title":"Ward Supervisor (Demo)"},{"level":2,"title":"Zone Coordinator (Demo)"},{"level":3,"title":"City Grievance Desk (Demo)"}]'::jsonb,
    true, true
  )
on conflict (slug) do nothing;

insert into public.department_routes (city_slug, category, ward_code, department_id, priority)
values
  ('bengaluru-demo', 'pothole', null, '11111111-1111-4111-8111-111111111101', 100),
  ('bengaluru-demo', 'garbage', null, '11111111-1111-4111-8111-111111111102', 100),
  ('bengaluru-demo', 'illegal_dumping', null, '11111111-1111-4111-8111-111111111102', 100),
  ('bengaluru-demo', 'streetlight', null, '11111111-1111-4111-8111-111111111103', 100),
  ('bengaluru-demo', 'water_leak', null, '11111111-1111-4111-8111-111111111104', 100),
  ('bengaluru-demo', 'drainage', null, '11111111-1111-4111-8111-111111111104', 100),
  ('bengaluru-demo', 'other', null, '11111111-1111-4111-8111-111111111105', 100),
  -- Example ward-specific route override
  ('bengaluru-demo', 'pothole', 'WARD-80', '11111111-1111-4111-8111-111111111101', 50)
on conflict do nothing;

-- 12 sample issues demonstrating the full NagarNudge lifecycle
insert into public.issues (
  id, public_code, city_slug, category, severity, status, previous_status,
  title, description, complaint_en, complaint_kn, complaint_language,
  lat, lng, address_label, ward_code, department_id,
  sla_due_at, next_action_at, escalation_level, support_count,
  is_sample, is_demo_time, created_at, updated_at, resolved_claimed_at, verified_at
) values
  (
    '22222222-2222-4222-8222-222222220001', 'NN-000101', 'bengaluru-demo',
    'pothole', 'high', 'filed', null,
    'Deep pothole near bus stop approach',
    'Wide pothole spanning roughly one meter near the curbside lane slows two-wheelers.',
    'To: Roads & Footpaths (Demo)\nPlease inspect the deep pothole near Indiranagar 100 Feet Road bus stop approach (12.97840, 77.64080). This is a sample report stored inside NagarNudge.',
    null, 'en',
    12.9784, 77.6408, 'Indiranagar 100 Feet Road (Sample)', 'WARD-80',
    '11111111-1111-4111-8111-111111111101',
    now() + interval '4 hours', now() + interval '4 hours', 0, 4,
    true, true, now() - interval '2 hours', now() - interval '2 hours', null, null
  ),
  (
    '22222222-2222-4222-8222-222222220002', 'NN-000102', 'bengaluru-demo',
    'garbage', 'medium', 'acknowledged', null,
    'Overflowing waste pile at corner junction',
    'Mixed waste bags accumulating beside the collection point for two days.',
    'To: Solid Waste Management (Demo)\nUncollected garbage pile reported near Koramangala 4th Block junction (12.93520, 77.62450). Sample entry in NagarNudge.',
    null, 'en',
    12.9352, 77.6245, 'Koramangala 4th Block Corner (Sample)', null,
    '11111111-1111-4111-8111-111111111102',
    now() + interval '10 hours', now() + interval '10 hours', 0, 7,
    true, true, now() - interval '8 hours', now() - interval '5 hours', null, null
  ),
  (
    '22222222-2222-4222-8222-222222220003', 'NN-000103', 'bengaluru-demo',
    'pothole', 'critical', 'in_progress', null,
    'Collapsed road patch on curve',
    'Sharp asphalt cavity on a busy turning lane creating immediate hazard for cyclists.',
    'To: Roads & Footpaths (Demo)\nOverdue road surface collapse reported near MG Road metro exit (12.97560, 77.60660). Sample entry in NagarNudge.',
    null, 'en',
    12.9756, 77.6066, 'MG Road Metro Curve (Sample)', null,
    '11111111-1111-4111-8111-111111111101',
    now() - interval '12 hours', now() - interval '1 minute', 0, 14,
    true, true, now() - interval '28 hours', now() - interval '14 hours', null, null
  ),
  (
    '22222222-2222-4222-8222-222222220004', 'NN-000104', 'bengaluru-demo',
    'streetlight', 'high', 'escalated', 'filed',
    'Dark stretch with three unlit poles',
    'Pedestrian footpath remains unlit after sunset across three consecutive lamp posts.',
    'To: Street Lighting (Demo)\nThree consecutive streetlights appear non-functional near Jayanagar 4th Block park edge (12.92500, 77.59380). Sample entry.',
    null, 'en',
    12.9250, 77.5938, 'Jayanagar 4th Block Park Edge (Sample)', null,
    '11111111-1111-4111-8111-111111111103',
    now() - interval '30 hours', now() - interval '1 minute', 1, 9,
    true, true, now() - interval '48 hours', now() - interval '12 hours', null, null
  ),
  (
    '22222222-2222-4222-8222-222222220005', 'NN-000105', 'bengaluru-demo',
    'water_leak', 'high', 'escalated', 'acknowledged',
    'Continuous clean water pipe seepage',
    'Steady water flow escaping from roadside valve cover onto the carriageway.',
    'To: Water & Drainage (Demo)\nContinuous water leak near Malleshwaram 8th Cross (13.00310, 77.56430). Sample entry.',
    null, 'en',
    13.0031, 77.5643, 'Malleshwaram 8th Cross (Sample)', null,
    '11111111-1111-4111-8111-111111111104',
    now() - interval '48 hours', now() - interval '1 minute', 2, 18,
    true, true, now() - interval '72 hours', now() - interval '8 hours', null, null
  ),
  (
    '22222222-2222-4222-8222-222222220006', 'NN-000106', 'bengaluru-demo',
    'drainage', 'medium', 'resolved_claimed', null,
    'Blocked stormwater grate holding water',
    'Grate clogged with silt and leaves causing standing water after light rain.',
    'To: Water & Drainage (Demo)\nBlocked stormwater grate reported near HSR Layout Sector 2 (12.91160, 77.64740). Sample entry.',
    null, 'en',
    12.9116, 77.6474, 'HSR Layout Sector 2 (Sample)', null,
    '11111111-1111-4111-8111-111111111104',
    now() - interval '10 hours', null, 0, 6,
    true, true, now() - interval '36 hours', now() - interval '1 hour', now() - interval '1 hour', null
  ),
  (
    '22222222-2222-4222-8222-222222220007', 'NN-000107', 'bengaluru-demo',
    'pothole', 'high', 'reopened', null,
    'Patched crater broke open again',
    'Loose gravel patch claimed resolved, but surface depression and debris remain.',
    'To: Roads & Footpaths (Demo)\nPreviously patched pothole near Whitefield Main Road junction (12.96980, 77.74990). Reopened sample scenario.',
    null, 'en',
    12.9698, 77.7499, 'Whitefield Main Road (Sample)', null,
    '11111111-1111-4111-8111-111111111101',
    now() - interval '24 hours', now() - interval '1 minute', 1, 11,
    true, true, now() - interval '60 hours', now() - interval '30 minutes', now() - interval '2 hours', null
  ),
  (
    '22222222-2222-4222-8222-222222220008', 'NN-000108', 'bengaluru-demo',
    'garbage', 'medium', 'verified', null,
    'Market lane waste cleared and swept',
    'Overflowing bins behind bus bay have been emptied and pavement cleared.',
    'To: Solid Waste Management (Demo)\nWaste clearance sample report near Rajajinagar 2nd Block (12.99820, 77.55300).',
    null, 'en',
    12.9982, 77.5530, 'Rajajinagar 2nd Block (Sample)', null,
    '11111111-1111-4111-8111-111111111102',
    now() - interval '20 hours', null, 0, 8,
    true, true, now() - interval '50 hours', now() - interval '3 hours', now() - interval '6 hours', now() - interval '3 hours'
  ),
  (
    '22222222-2222-4222-8222-222222220009', 'NN-000109', 'bengaluru-demo',
    'illegal_dumping', 'high', 'filed', null,
    'Construction debris dumped on footpath',
    'Sacks of rubble blocking most of the pedestrian walkway near empty plot.',
    'To: Solid Waste Management (Demo)\nIllegal construction rubble dumping near Hebbal Flyover service road (13.03580, 77.59700). Sample entry.',
    null, 'en',
    13.0358, 77.5970, 'Hebbal Service Road (Sample)', null,
    '11111111-1111-4111-8111-111111111102',
    now() - interval '2 hours', now() - interval '1 minute', 0, 5,
    true, true, now() - interval '18 hours', now() - interval '18 hours', null, null
  ),
  (
    '22222222-2222-4222-8222-222222220010', 'NN-000110', 'bengaluru-demo',
    'drainage', 'critical', 'in_progress', null,
    'Missing slab over open roadside drain',
    'Broken concrete cover exposes deep drain along school walking route.',
    'To: Water & Drainage (Demo)\nOpen roadside drain with broken slab near BTM 2nd Stage (12.91660, 77.61010). Sample entry.',
    null, 'en',
    12.9166, 77.6101, 'BTM 2nd Stage Cross (Sample)', null,
    '11111111-1111-4111-8111-111111111104',
    now() + interval '2 hours', now() + interval '2 hours', 0, 16,
    true, true, now() - interval '6 hours', now() - interval '2 hours', null, null
  ),
  (
    '22222222-2222-4222-8222-222222220011', 'NN-000111', 'bengaluru-demo',
    'streetlight', 'low', 'verified', null,
    'Flickering lamp post near park gate',
    'Intermittent bulb replaced and fixture stabilized at pedestrian entrance.',
    'To: Street Lighting (Demo)\nFlickering lamp post sample report near Basavanagudi Bugle Rock (12.94220, 77.56810).',
    null, 'en',
    12.9422, 77.5681, 'Basavanagudi Park Gate (Sample)', null,
    '11111111-1111-4111-8111-111111111103',
    now() - interval '15 hours', null, 0, 3,
    true, true, now() - interval '44 hours', now() - interval '5 hours', now() - interval '9 hours', now() - interval '5 hours'
  ),
  (
    '22222222-2222-4222-8222-222222220012', 'NN-000112', 'bengaluru-demo',
    'other', 'low', 'acknowledged', null,
    'Bent pedestrian crossing signpost',
    'Warning sign tilted sideways reducing visibility at intersection.',
    'To: General Civic Desk (Demo)\nBent crossing sign sample report near Shivajinagar Bus Stand approach (12.98570, 77.60570).',
    null, 'en',
    12.9857, 77.6057, 'Shivajinagar Approach (Sample)', null,
    '11111111-1111-4111-8111-111111111105',
    now() + interval '40 hours', now() + interval '40 hours', 0, 2,
    true, true, now() - interval '12 hours', now() - interval '4 hours', null, null
  )
on conflict (public_code) do nothing;

-- Sample timeline events (idempotent via unique idempotency_key)
insert into public.events (issue_id, actor_type, actor_label, event_type, message, reason, metadata, idempotency_key)
values
  ('22222222-2222-4222-8222-222222220001', 'citizen', 'Citizen Reporter', 'report_filed', 'Sample report filed in NagarNudge.', 'Created for demo map and lifecycle walkthrough.', '{"isSample":true}'::jsonb, 'seed:101:filed'),
  ('22222222-2222-4222-8222-222222220002', 'citizen', 'Citizen Reporter', 'report_filed', 'Sample report filed in NagarNudge.', null, '{"isSample":true}'::jsonb, 'seed:102:filed'),
  ('22222222-2222-4222-8222-222222220002', 'authority', 'Solid Waste Management (Demo)', 'authority_acknowledged', 'Sample acknowledgement recorded in Demo Authority Console.', 'Queued for next pickup route.', '{"isSample":true}'::jsonb, 'seed:102:ack'),
  ('22222222-2222-4222-8222-222222220003', 'citizen', 'Citizen Reporter', 'report_filed', 'Sample report filed in NagarNudge.', null, '{"isSample":true}'::jsonb, 'seed:103:filed'),
  ('22222222-2222-4222-8222-222222220003', 'authority', 'Roads & Footpaths (Demo)', 'authority_in_progress', 'Repair crew flagged in Demo Console.', 'Deadline has now passed without resolution evidence.', '{"isSample":true}'::jsonb, 'seed:103:prog'),
  ('22222222-2222-4222-8222-222222220004', 'citizen', 'Citizen Reporter', 'report_filed', 'Sample report filed in NagarNudge.', null, '{"isSample":true}'::jsonb, 'seed:104:filed'),
  ('22222222-2222-4222-8222-222222220004', 'agent', 'NagarNudge Agent', 'agent_escalated', 'Escalated to Level 1: Ward Electrical Lead (Demo).', 'Response deadline passed with no acknowledgement.', '{"level":1,"isSample":true}'::jsonb, 'seed:104:esc1'),
  ('22222222-2222-4222-8222-222222220005', 'citizen', 'Citizen Reporter', 'report_filed', 'Sample report filed in NagarNudge.', null, '{"isSample":true}'::jsonb, 'seed:105:filed'),
  ('22222222-2222-4222-8222-222222220005', 'agent', 'NagarNudge Agent', 'agent_escalated', 'Escalated to Level 1: Ward Supervisor (Demo).', 'Deadline passed without progress update.', '{"level":1,"isSample":true}'::jsonb, 'seed:105:esc1'),
  ('22222222-2222-4222-8222-222222220005', 'agent', 'NagarNudge Agent', 'agent_escalated', 'Escalated to Level 2: Zone Hydraulics Engineer (Demo).', 'Still unresolved after Level 1 grace period.', '{"level":2,"isSample":true}'::jsonb, 'seed:105:esc2'),
  ('22222222-2222-4222-8222-222222220006', 'citizen', 'Citizen Reporter', 'report_filed', 'Sample report filed in NagarNudge.', null, '{"isSample":true}'::jsonb, 'seed:106:filed'),
  ('22222222-2222-4222-8222-222222220006', 'authority', 'Water & Drainage (Demo)', 'resolution_claimed', 'Marked resolved claimed with sample after-photo.', 'Grate cleared of leaves and debris.', '{"isSample":true}'::jsonb, 'seed:106:res'),
  ('22222222-2222-4222-8222-222222220006', 'agent', 'NagarNudge Agent', 'verification_passed', 'Evidence check passed — citizen confirmation required.', 'Sample before/after check suggests grate obstruction reduced.', '{"verdict":"fixed","confidence":0.88,"isSample":true}'::jsonb, 'seed:106:ver'),
  ('22222222-2222-4222-8222-222222220007', 'citizen', 'Citizen Reporter', 'report_filed', 'Sample report filed in NagarNudge.', null, '{"isSample":true}'::jsonb, 'seed:107:filed'),
  ('22222222-2222-4222-8222-222222220007', 'authority', 'Roads & Footpaths (Demo)', 'resolution_claimed', 'Marked resolved claimed with sample after-photo.', 'Temporary gravel fill placed.', '{"isSample":true}'::jsonb, 'seed:107:res'),
  ('22222222-2222-4222-8222-222222220007', 'agent', 'NagarNudge Agent', 'verification_failed_reopened', 'Reopened after evidence check returned not_fixed.', 'Surface depression remains visible in after-photo.', '{"verdict":"not_fixed","confidence":0.84,"isSample":true}'::jsonb, 'seed:107:reopen'),
  ('22222222-2222-4222-8222-222222220008', 'citizen', 'Citizen Reporter', 'report_filed', 'Sample report filed in NagarNudge.', null, '{"isSample":true}'::jsonb, 'seed:108:filed'),
  ('22222222-2222-4222-8222-222222220008', 'authority', 'Solid Waste Management (Demo)', 'resolution_claimed', 'Waste cleared and after-photo attached.', null, '{"isSample":true}'::jsonb, 'seed:108:res'),
  ('22222222-2222-4222-8222-222222220008', 'citizen', 'Citizen Reporter', 'citizen_confirmed_fix', 'Citizen confirmed the repair — issue marked verified.', 'Area looks clean in follow-up check.', '{"isSample":true}'::jsonb, 'seed:108:confirm'),
  ('22222222-2222-4222-8222-222222220009', 'citizen', 'Citizen Reporter', 'report_filed', 'Sample report filed in NagarNudge.', null, '{"isSample":true}'::jsonb, 'seed:109:filed'),
  ('22222222-2222-4222-8222-222222220010', 'citizen', 'Citizen Reporter', 'report_filed', 'Sample report filed in NagarNudge.', null, '{"isSample":true}'::jsonb, 'seed:110:filed'),
  ('22222222-2222-4222-8222-222222220010', 'authority', 'Water & Drainage (Demo)', 'authority_in_progress', 'Replacement slab fabrication in progress.', null, '{"isSample":true}'::jsonb, 'seed:110:prog'),
  ('22222222-2222-4222-8222-222222220011', 'citizen', 'Citizen Reporter', 'report_filed', 'Sample report filed in NagarNudge.', null, '{"isSample":true}'::jsonb, 'seed:111:filed'),
  ('22222222-2222-4222-8222-222222220011', 'citizen', 'Citizen Reporter', 'citizen_confirmed_fix', 'Citizen confirmed repair — verified.', null, '{"isSample":true}'::jsonb, 'seed:111:confirm'),
  ('22222222-2222-4222-8222-222222220012', 'citizen', 'Citizen Reporter', 'report_filed', 'Sample report filed in NagarNudge.', null, '{"isSample":true}'::jsonb, 'seed:112:filed'),
  ('22222222-2222-4222-8222-222222220012', 'authority', 'General Civic Desk (Demo)', 'authority_acknowledged', 'Sample acknowledgement recorded.', null, '{"isSample":true}'::jsonb, 'seed:112:ack')
on conflict (idempotency_key) where idempotency_key is not null do nothing;
