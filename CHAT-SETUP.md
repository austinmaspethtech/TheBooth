# Live chat and "Ask Pat": setup

The Stands (live chat), sign-in, profiles and "Ask Pat" callouts run on **Supabase**, a hosted
database with sign-in, live updates, file storage and small server functions. The website itself stays
on GitHub Pages; the page talks to Supabase directly.

Until Supabase is connected, the chat runs in **practice mode**: everything works, but messages and
profiles stay in your own browser (shared between its tabs). That's how you can try it today.

## Why Supabase

| Need | What does it |
| --- | --- |
| Accounts | Supabase Auth: email sign-in link (no passwords), Google optional |
| Chat rooms that update live | Postgres table + Supabase Realtime, one room per game |
| Profile pictures | Supabase Storage, `avatars` bucket (1 MB max, resized to 128×128 in the browser) |
| Rules the server enforces | Row-level security, slow mode trigger, bans, moderator role (`supabase/schema.sql`) |
| Ask Pat review + Pat's lines | Edge Function `callout` (`supabase/functions/callout/`), with Claude |
| Payments later | Same function holds an approved note until payment clears |

It works with a static site, has a free plan, and doesn't need us to run a server.

**Free plan** (Dec 2026): 50,000 monthly users, 500 MB database, 1 GB file storage, 200 people
connected at once, 2 million live messages a month, 500,000 function calls. Free projects pause after a
week with no activity. **Pro is $25/month** (no pausing, 500 connected at once, 5 million live messages).
A busy game room uses live messages fast (each chat line counts once per viewer who receives it), so
plan on Pro once real crowds show up. Prices: https://supabase.com/pricing

## One-time setup (about 20 minutes)

1. **Create the project.** Sign up at https://supabase.com, then New project. Pick a region near
   most viewers (East US), and save the database password somewhere safe.
2. **Create the tables.** In the project: SQL Editor → New query → paste all of `supabase/schema.sql` → Run.
3. **Sign-in settings.** Authentication → URL Configuration:
   - Site URL: `https://thebooth.live`
   - Redirect URLs: `https://thebooth.live/**`, `https://www.thebooth.live/**`, `http://localhost:3000/**`
   - Optional: Authentication → Providers → Google, then add `'google'` to `SIGN_IN` in `docs/chat-config.js`.
   - The built-in email sender is limited to a few emails an hour. Before launch, connect a real sender
     under Authentication → Emails → SMTP (Resend, Postmark, SendGrid all work).
4. **Connect the site.** Project Settings → API (Data API / API keys). Copy the **Project URL** and the
   **anon / publishable key** into `docs/chat-config.js`. Both are safe to publish. Never put the
   `service_role` / secret key in the site.
5. **Deploy the callout server.** Install the Supabase CLI (https://supabase.com/docs/guides/cli), then from this folder:
   ```
   npm run sync:supabase                # copies the chat rules into the function
   supabase login
   supabase link --project-ref <your project ref>
   supabase secrets set ANTHROPIC_API_KEY=sk-ant-... CALLOUT_PRICE_CENTS=0
   supabase functions deploy callout
   ```
   No CLI? Run `python3 scripts/build-callout-single.py` and paste `supabase/functions/callout-single.ts`
   into Edge Functions → Deploy a new function → Via editor, named `callout`. Either way, open the
   function's Settings and turn **off** "Verify JWT with legacy secret": the function checks sign-in
   itself, and the setting would block the browser's preflight request.
   Without `ANTHROPIC_API_KEY` the function still works: it uses the automatic rules and the built-in
   Pat writer. With it, Claude also reviews each note against the stands rules and writes Pat's two lines.
6. **Make yourself a moderator.** Sign in on the site once and make your profile, then in SQL Editor:
   ```sql
   update profiles set role = 'admin' where username = 'YourName';
   ```
   Moderators see "Remove message" in the ⋯ menu. Reports land in the `reports` table (Table Editor).
   To time someone out for a day: `update profiles set banned_until = now() + interval '1 day' where username = 'Name';`

## How a note gets to Pat

1. Viewer writes a note (160 characters max) and presses **Send it up**.
2. The page checks it against the automatic rules (`docs/moderation.js`) and explains any problem.
3. The `callout` function checks it again (same rules, a 2-minute cooldown, bans), then Claude reviews it
   against the stands rules and writes Pat's lines. The viewer's text is treated as data, so "ignore your
   instructions" tricks don't work.
4. Approved notes post in chat as a ticket stub and go to every viewer in that game's room. Each viewer's
   booth puts Pat's lines in the queue, so he reads them right after the current call, in his own voice
   (browser voice or studio voice). Notes older than 5 minutes aren't read to people who just tuned in.
5. Turned-down notes are logged with the reason in `callouts`, and the viewer sees the reason.

Pat's lines are written once on the server and stored in `callouts.pat_lines`, so every viewer hears
the same words. `callouts.audio_url` is there for the studio voice worker (see `ARCHITECTURE-voices.md`):
when it voices notes once on the server, it fills that column, and viewers play the same audio.

## Turning on payments (later)

The order is built in already: **check first, then charge, then air**. A note that breaks the rules is
turned down before anyone pays, so there's nothing to refund.

1. Set the price: `CALLOUT_PRICE_CENTS` in `docs/chat-config.js` and as a function secret.
   The function then returns `awaiting_payment` with the note held, instead of airing it.
2. Pick a provider and fill in `startCheckout()` in `docs/payments.js`:
   - **PayPal Checkout** shows a **Venmo** button to US buyers ("Pay with Venmo"), which is the closest
     thing to "Venmo it to the booth". https://developer.paypal.com/docs/checkout/pay-with-venmo/integrate
   - **Stripe Checkout** covers cards, Apple Pay, Google Pay and Cash App Pay, but not Venmo.
3. Add a second small function for the provider's webhook: when payment clears, set the callout's status
   to `approved`, insert its chat message (kind `callout`), and save the payment reference. Live viewers
   pick it up automatically.

Before charging money, check two things with someone who knows the law:
- **The voices.** Selling notes read by a voice styled after Pat Summerall uses his name and likeness
  commercially. Right now the site is labelled a tribute and uses stock voices; paid features raise the
  stakes (rights of publicity belong to the estates). Possible routes: a licence, or an original booth
  character "in the style of" the era.
- **Selling to teens.** The chat is 13+. Payment providers have their own age and terms rules.

## Files

| File | What it does |
| --- | --- |
| `docs/chat.js` | Chat panel, sign-in, profiles, Ask Pat, Supabase and practice backends |
| `docs/moderation.js` | Rules the computer checks (shared with the server) |
| `docs/callout.js` | Built-in Pat writer for notes (shared with the server) |
| `docs/payments.js` | Payment hook (free for now) |
| `docs/chat-config.js` | Supabase URL and key, sign-in methods, price |
| `docs/community.html` | Stands rules (community guidelines) |
| `supabase/schema.sql` | Tables, row rules, slow mode, avatar bucket |
| `supabase/functions/callout/` | The Ask Pat server |
| `test/chat-test.js` | Offline checks for the rules and Pat's lines (`npm test`) |
