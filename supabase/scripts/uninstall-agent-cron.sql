-- Uninstall optional NagarNudge Supabase Cron job
do $$
begin
  if exists (select 1 from cron.job where jobname = 'nagarnudge-agent-tick') then
    perform cron.unschedule('nagarnudge-agent-tick');
  end if;
end $$;

-- Optional: remove Vault secrets after unscheduling
-- delete from vault.secrets where name in ('nagarnudge_app_url', 'nagarnudge_cron_secret');
