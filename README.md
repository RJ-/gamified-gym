# Gamified Gym

A free web app (PWA) for one gym: members scan a QR code on the gym TV to
check in, grow a weekly streak and level up. Three pages: member (`/`),
TV (`/tv`) and staff admin (`/admin`).

See [CLAUDE.md](CLAUDE.md) for the rules, stack and 8-week plan.

## One-time setup (about 15 minutes, all free)

### 1. Supabase (database and sign-in)

1. Sign up at [supabase.com](https://supabase.com) and create a project
   (region: Singapore is closest to the Philippines). Save the database
   password in your password manager.
2. Open **SQL Editor**, paste the contents of
   `supabase/migrations/20261125000000_initial_schema.sql`, and click **Run**.
   Then do the same with `supabase/seed.sql` (creates the pilot gym row).
3. Open **Project Settings > API** and keep the tab open: you need the
   **Project URL** and the **anon public** key in the next step.
   Do not share the `service_role` key with anyone, including in chat.

### 2. Vercel (hosting and PR previews)

1. Sign up at [vercel.com](https://vercel.com) with your GitHub account (Hobby plan).
2. **Add New > Project**, import `gamified-gym`, keep the defaults.
3. Before deploying, open **Environment Variables** and add, for all
   environments:
   - `NEXT_PUBLIC_SUPABASE_URL` = the Project URL
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` = the anon public key
4. Deploy. Every pull request now gets its own preview link.

### 3. Check it

Open `https://<your-app>.vercel.app/api/health`. You should see
`{"ok":true,"supabase":"connected"}`. If not, the `hint` says what's missing.

## Week 2 setup: Google sign-in and staff approval (about 20 minutes)

Do these in order. Nothing here goes in chat or in the repo; it all lives in
the Supabase, Google and Vercel dashboards.

### A. Database

In Supabase **SQL Editor**, paste and **Run**
`supabase/migrations/20261126000000_sign_up_approval_rls.sql`.

### B. Sign-in return links

Supabase **Authentication > URL Configuration**:

- **Site URL**: `https://gamified-gym.vercel.app`
- **Redirect URLs** (add all three):
  - `https://gamified-gym.vercel.app/**`
  - `https://gamified-gym-*-parsu.vercel.app/**` (PR previews)
  - `http://localhost:3000/**`

### C. Google sign-in

1. In [Google Cloud Console](https://console.cloud.google.com): create a
   project, then **Google Auth Platform** (or **APIs & Services > OAuth
   consent screen**): External, app name = the gym's name, your email as
   support contact. Scopes: only the defaults (`email`, `profile`, `openid`).
   Under **Audience**, click **Publish app**. In "Testing" mode only 100
   listed test users can sign in. With only those basic scopes Google doesn't
   need a review.
2. **Clients > Create client** (or **Credentials > Create credentials >
   OAuth client ID**), type **Web application**. Under **Authorized redirect
   URIs** add `https://<your-project-ref>.supabase.co/auth/v1/callback`
   (Supabase shows this exact URL on its Google provider page).
3. Copy the Client ID and Client secret into Supabase **Authentication >
   Sign In / Providers > Google**, and enable it.

### D. Turn off email sign-in

Supabase **Authentication > Sign In / Providers > Email**: turn **off**
"Enable Email provider". The app has no email form, but with the provider on,
anyone could still create an account through Supabase's API with an email
address. Leave phone and the other providers off too.

### E. Make yourself the admin

1. Open the app, tap **Continue with Google**, and fill in the Join form.
2. In Supabase **SQL Editor**, run (with your email):

```sql
update public.members
set role = 'admin', status = 'active', approved_at = now()
where id = (select id from auth.users where email = 'your-google-email@gmail.com');
```

3. Open `/admin`. You can approve members, deactivate them, and make
   front-desk staff (they then use `/admin` from their own phone).

### F. Vercel

- **Settings > Git > Production Branch** must be `main`.
- `vercel.json` runs the server in Singapore (`sin1`), next to the database.

## Week 3 setup: TV check-in (about 10 minutes)

### A. Database

In Supabase **SQL Editor**, paste and **Run**
`supabase/migrations/20261204000000_tv_check_in.sql`.

### B. A sign-in for the gym TV

The TV needs its own account, so nobody at the TV can reach `/admin`.

1. Make a free Google account for the gym TV (for example `yourgym.tv@gmail.com`).
2. On the TV's browser, open the app, **Continue with Google** with that
   account, and fill in the Join form (name: `Gym TV`).
3. In Supabase **SQL Editor**, run (with the TV's email):

```sql
update public.members
set role = 'display', status = 'active', approved_at = now()
where id = (select id from auth.users where email = 'yourgym.tv@gmail.com');
```

4. Open `/tv` on the TV, make the browser full screen, and leave it on.
   Staff and admin accounts can open `/tv` too, which is handy for testing.

The TV needs internet once to start. After that it keeps drawing codes for
the rest of the day and the next, even if the Wi-Fi drops.

## Week 4 setup: weekly bonus (2 minutes)

In Supabase **SQL Editor**, paste and **Run**
`supabase/migrations/20261205000000_weekly_bonus.sql`. It turns on Supabase
Cron and schedules `weekly-bonus` for every Monday 00:05 Manila time. Check it
under **Integrations > Cron > Jobs**. To grant bonuses right away (safe to
repeat), run `select public.grant_weekly_bonuses();` in the SQL Editor.

## Week 5 setup: TV dashboard and admin tools (2 minutes)

In Supabase **SQL Editor**, paste and **Run**
`supabase/migrations/20261206000000_tv_dashboard_admin_tools.sql`.

That's all. The TV's live welcome banner uses Supabase Realtime on a private
channel that only the TV and staff accounts can hear; it needs no extra
settings. If Realtime is ever down, the TV still refreshes its numbers every
minute.

## Week 6 setup: staff trial and weekly backup (about 10 minutes)

### A. Database

In Supabase **SQL Editor**, paste and **Run**
`supabase/migrations/20261207000000_scan_failures.sql`. `/admin` then shows
**Last 7 days: how scanning went**, including failed scans.

### B. Weekly backup

Supabase Free keeps no backups, so a GitHub Action makes one every Monday
2:00 AM Manila time. The repo is public, so the backup is **encrypted** with
a passphrase only you have, then kept for 90 days under the run's
**Artifacts**.

1. Make a long passphrase (at least 20 characters, for example 5 random
   words). Save it in your password manager: **without it the backups can't
   be opened.**
2. In Supabase, click **Connect** (top of the project), choose
   **Session pooler**, and copy the connection string. Put your database
   password in place of `[YOUR-PASSWORD]` (forgot it? **Project Settings >
   Database > Reset database password**).
3. In GitHub, open the repo's **Settings > Secrets and variables > Actions >
   New repository secret** and add:
   - `SUPABASE_DB_URL`: the connection string from step 2
   - `BACKUP_PASSPHRASE`: the passphrase from step 1
4. Open **Actions > Weekly database backup > Run workflow** once to check it.
   It turns green in about 5 minutes; the encrypted file is under
   **Artifacts** on the run's page.

### C. Run the trial

Follow [docs/staff-trial.md](docs/staff-trial.md).

## Week 7: soft launch (no setup)

No migration this week. Open `/poster` on the main site, print it on A4, and
put it beside the TV, then follow [docs/soft-launch.md](docs/soft-launch.md).
New members can read `/how` ("How it works", linked from the app).

## Before soft launch: Founding Member badge and share card (2 minutes)

In Supabase **SQL Editor**, paste and **Run**
`supabase/migrations/20261208000000_founding_members.sql` **before you merge**
(the app reads the new `founding_member` column). It also renames the gym
from the placeholder "Pilot Gym" to **Fitness Lab**. Everyone already signed up
becomes a founding member; new sign-ups get the badge until the end of
**Dec 31, 2026** (Manila). To change that date, open `/admin` >
**Founding members** (admin account) and pick the last day.

## Before soft launch: security hardening (2 minutes)

In Supabase **SQL Editor**, paste and **Run**
`supabase/migrations/20261211000000_security_hardening.sql`. Safe to run
before or after merging (no app change depends on it). It caps how many
failed or extra scans one account can save, and blocks hidden or `<` `>`
characters in names. Then open `/api/health`: it should say
`{"ok":true,"supabase":"connected"}`.

## Backups: restoring one

Only needed if the database is lost. On a computer with `gpg` and `psql`:

```sh
gpg -d gym-backup-2026-12-14.tar.gz.gpg | tar -xz   # asks for the passphrase
# Then into a NEW, empty Supabase project (its Session pooler string):
psql --single-transaction -v ON_ERROR_STOP=1 \
  -f dump/roles.sql -f dump/schema.sql \
  -c 'SET session_replication_role = replica' -f dump/data.sql \
  -d "postgresql://...the new project's connection string..."
```

Then point Vercel's `NEXT_PUBLIC_SUPABASE_URL` and
`NEXT_PUBLIC_SUPABASE_ANON_KEY` at the new project and set up Google sign-in
there again (week 2 steps B and C). Ask Claude to help if it ever comes to this.

## Local development (optional)

```bash
cp .env.example .env.local   # fill in the two NEXT_PUBLIC_ values
npm install
npm run dev                  # http://localhost:3000
npm test                     # rules engine tests
```

## Checks

`npm run lint`, `npm run typecheck`, `npm test` and `npm run build` run on
every pull request in GitHub Actions, plus a job that applies the migrations
to a throwaway Postgres and runs `supabase/tests/schema_rules.sql` and
`supabase/tests/rls_policies.sql` (who can read and write what).
