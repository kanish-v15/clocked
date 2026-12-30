# Setting up the app's accounts

Everything the app needs to run: Supabase, Resend for the sign-in emails, Claude for Sarge, and Vercel. These use the same Supabase and Vercel accounts as the notification test in `docs/push-test.md`.

## 1. Supabase

1. In **SQL Editor**, run the files in `supabase/migrations/` in order: `0001_push_test.sql` (if you haven't yet), `0002_app_core.sql`, then `0003_daily_loop.sql`. The last one adds logging, posts, squads in play, Sarge's chat and the private `proof` bucket for photos.
2. **Authentication → Sign In / Providers → Email**: keep Email on. Set the email code to 6 digits, and its expiry to 600 seconds (10 minutes).
3. **Authentication → Emails → Templates**: edit both **Magic Link** and **Confirm signup** so the email shows the code. A body like this works:

   ```
   Your Clocked code is {{ .Token }}
   It works for 10 minutes. If you didn't ask for it, ignore this email.
   ```

   Without `{{ .Token }}`, the email sends a link instead of a code, and the app's code screen has nothing to check.
4. **Authentication → URL Configuration**: set the Site URL to the app's address.
5. **Project Settings → API Keys**: you need the Project URL, the publishable (anon) key, and the secret (service_role) key.

## 2. Resend (sends the sign-in codes)

Supabase's own email service only sends a few emails an hour. That isn't enough even for 5 testers, so codes go through Resend.

1. Create a free Resend account.
2. Add the domain `kanishv.in` and put the DNS records Resend shows into your domain's DNS. Resend only sends to other people once the domain is verified.
3. Create an API key.
4. In Supabase, open **Authentication → Emails → SMTP Settings** and turn on custom SMTP:
   - Host `smtp.resend.com`, port `465`
   - Username `resend`, password = the Resend API key
   - Sender email, for example `sarge@kanishv.in`, and sender name `Clocked`

## 3. Grok and Claude (Sarge and the nightly debrief)

1. Sarge asks Grok first (`grok-4.20-0309-non-reasoning`). Make a key at console.x.ai and add it to Vercel as `XAI_API_KEY`.
2. When xAI refuses, because the credit is used up, it's rate-limited or it's down, Sarge switches to Claude Haiku 5.5 and tries Grok again later. Make a key in the Claude Console, in the workspace with your $5, and add it as `ANTHROPIC_API_KEY`.
3. Grok costs about 12 times more per message than Claude Haiku. That's still a fraction of a cent for each reply.
4. To see which service answered and what it cost, run this in Supabase's SQL Editor: `select model, count(*), round(sum(cost_usd), 4) from public.ai_calls group by model;`
5. With neither key, or both out, the app still works: taps log, and Sarge and the debrief use fixed lines.

## 4. The 15-minute timer

Once the app is online, open `supabase/app-timer.sql`, replace the placeholder with your `CRON_SECRET`, and run it in Supabase's SQL Editor. It calls the app every 15 minutes to close days at 4 am, send the morning plan and the evening callout, ask a friend to nudge at 9:30 pm, write each squad's debrief, send Sunday's weekly review, and delete photos older than 7 days.

## 5. Vercel settings

Add these under **Project → Settings → Environment Variables**, then redeploy:

| Name | Where it comes from |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase Project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase publishable (anon) key |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase secret (service_role) key. Server only |
| `NEXT_PUBLIC_SITE_URL` | The app's address, used in invite links |
| `XAI_API_KEY` | console.x.ai. Server only |
| `ANTHROPIC_API_KEY` | Claude Console. Server only |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `CRON_SECRET`, `RESULTS_KEY` | Already in `.env.local` |

`SUPABASE_URL` from the notification test can stay. The app uses `NEXT_PUBLIC_SUPABASE_URL` first.

## What to check once it's live

- Sign up with an email, get the code, and land on "Are you 18 or older?".
- Finish setup and land on Home with your ring and habits.
- Start a squad, copy the invite link, and open it in another browser. You should see "invited you" on the first screen.
- On iPhone in Safari, the first screen asks you to add Clocked to the Home Screen before signing in.
- Clock in: tap a tile, then Undo. Finish a habit and post it. A friend in your squad sees the post and your ring fill within 20 seconds.
- Type "40 pushups" to Sarge. With the key set, the reply is Claude's. Without it, it's a fixed line.
- After the first night, the debrief shows up in the feed.

## Running it on your own computer

1. Start Docker, then run `npx supabase@latest start` and `npx supabase@latest db reset --local`. Sign-in codes land in the local inbox at http://127.0.0.1:54324.
2. Put the local Supabase address and keys in `.env.development.local`, then run `npm run dev`.
3. `node scripts/seed-local.mjs` makes three test people (asha, ben and chris `@test.local`) in one squad. It refuses to touch a real database.
4. To play a day forward, call the timer with a time: `curl -X POST -H "Authorization: Bearer $CRON_SECRET" "http://localhost:3000/api/tick?now=2026-11-03T16:35:00Z"`. The `now` setting only works outside production.
5. `npm test` runs the rule tests. `npm run test:sarge` runs the Sarge test set against the real models, and needs `XAI_API_KEY` or `ANTHROPIC_API_KEY`.
