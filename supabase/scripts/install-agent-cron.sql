-- Optional Supabase Cron installation for NagarNudge Follow-Up Agent
-- Uses pg_cron + pg_net + Supabase Vault (no third-party scheduler required).
-- Run this manually in the Supabase SQL Editor ONLY if your plan supports pg_cron, pg_net, and Vault.
-- Replace placeholder values BEFORE executing. Never commit real URLs or secrets to Git.

create extension if not exists pg_cron;
create extension if not exists pg_net;
create extension if not exists supabase_vault;

-- Store secrets in Supabase Vault (replace placeholders with your deployed values):
-- select vault.create_secret('https://YOUR-DEPLOYED-DOMAIN.example', 'nagarnudge_app_url');
-- select vault.create_secret('YOUR_GENERATED_CRON_SECRET', 'nagarnudge_cron_secret');

-- Safely replace existing job if present
do $$
begin
  if exists (select 1 from cron.job where jobname = 'nagarnudge-agent-tick') then
    perform cron.unschedule('nagarnudge-agent-tick');
  end if;
end $$;

select cron.schedule(
  'nagarnudge-agent-tick',
  '*/5 * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'nagarnudge_app_url') || '/api/v1/agent/tick',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'nagarnudge_cron_secret')
    ),
    body := jsonb_build_object('trigger', 'cron', 'requestedAt', now())
  ) as request_id;
  $$
);

-- Inspect scheduled jobs & recent runs:
-- select * from cron.job where jobname = 'nagarnudge-agent-tick';
-- select * from cron.job_run_details order by start_time desc limit 10;
-- select * from net._http_response order by id desc limit 5;
