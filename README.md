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
