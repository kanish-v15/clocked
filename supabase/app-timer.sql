-- The app's 15-minute timer: closes days at 4 am, sends the morning plan and evening callout, writes the debrief.
-- Run this once in Supabase → SQL Editor after the app is online.
-- Replace YOUR_CRON_SECRET first. It goes into Supabase's Vault, so it never sits in the timer's own text.
-- Don't commit the real secret back into this file.

create extension if not exists pg_cron;
create extension if not exists pg_net;

select vault.create_secret('YOUR_CRON_SECRET', 'clocked_cron_secret', 'Sent with each timer call so only the timer can run /api/tick')
  where not exists (select 1 from vault.secrets where name = 'clocked_cron_secret');

select cron.unschedule('clocked-tick') where exists (select 1 from cron.job where jobname = 'clocked-tick');
select cron.schedule('clocked-tick', '*/15 * * * *', $job$
  select net.http_post(
    url := 'https://clocked.kanishv.in/api/tick',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'clocked_cron_secret'),
      'Content-Type', 'application/json'
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 55000
  );
$job$);

-- To check it's scheduled:   select jobname, schedule from cron.job;
-- To see past runs:          select status, return_message, start_time from cron.job_run_details order by start_time desc limit 10;
-- To see the app's answers:  select status_code, content from net._http_response order by created desc limit 5;
-- To stop it:                select cron.unschedule('clocked-tick');
