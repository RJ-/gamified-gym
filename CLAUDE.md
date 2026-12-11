@AGENTS.md

# Gamified Gym: working notes for Claude

A free, community-driven gamified gym web app for one pilot gym in the
Philippines. Members scan a rotating QR on the gym TV to check in, grow a
weekly streak, and earn XP and levels (status only). The owner (repo owner)
vibe codes: Claude builds, the owner tests Vercel previews on a phone and the
gym TV and reviews PRs. Keep everything simple enough for that loop.

Full plan and rationale: "Gamified Gym: Workplan Review & Lean Web-App MVP
Plan" (Claude Doc, https://claude.ai/artifact/1pCttFVxRMpEBVUALeswfL).

## Stack (free tier only)

- Next.js (App Router, TypeScript) as one installable PWA. This Next.js
  version differs from older training data: read `node_modules/next/dist/docs/`
  before using an API you are unsure of (see AGENTS.md).
- Supabase Free: Postgres, Auth (Google sign-in only, owner's choice
  2026-11-29; no email links, no SMS), Realtime, cron.
- Vercel Hobby for hosting and PR previews. Hobby is non-commercial; move to
  Netlify or Cloudflare Pages if the gym ever pays.
- Vitest for unit tests. No paid services, no analytics SDKs.

## Pages

| Route    | Who            | Purpose |
|----------|----------------|---------|
| `/`      | members        | Sign in (Google), Scan to check in, "2 of 3 this week", streak, XP, level, nickname, TV opt-in |
| `/tv`    | display account| Rotating 30 s QR, welcome banner (opt-in), today's count, top 5 visitors this week, top streaks |
| `/admin` | staff / admin  | Approve sign-ups, deactivate, manual check-in, void check-in, closure weeks |
| `/c`     | members        | Where the TV's QR points (`/c#<code>`): a phone camera app opens it; sends or saves the scan |
| `/login` | anyone         | Continue with Google |
| `/profile` | members      | Nickname, TV opt-in, sign out, delete account |
| `/privacy` | anyone       | Privacy notice (RA 10173) |
| `/how`   | anyone         | "How it works" for new members; numbers come from `src/lib/rules` |
| `/poster` | anyone        | Printable A4 poster: QR to the app (current origin; warns on preview URLs), install steps |
| `/api/health` | anyone    | Setup check: Supabase keys set and schema applied. Reveals no data |
| `/api/check-in` | members | POST a scanned code (`check_in_with_code`); used live and by the offline queue |
| `/api/tv/secrets` | display / staff | Today's and tomorrow's TV day secrets (`get_tv_secrets`) |
| `/api/tv/dashboard` | display / staff | TV numbers: today, top 5 streaks and top 5 visitors this week (`get_tv_dashboard` + `topStreaks` / `topVisitorsThisWeek`) |
| `/api/tv/live` | display / staff | The account's own access token + `tv:<gym id>` topic for the Realtime banner |
| `/api/share-card` | members     | The member's own share card PNG (`next/og`), never cached; `?name=0` hides the name and photo |
| `/api/photo/<photo_id>` | member / staff / TV | A profile photo (`get_member_photo`); 404 for anyone else; private immutable cache |

## Gym constraints (from the owner)

- No kiosk or tablet. The gym TV (browser) is the check-in point.
- Membership lives only in the paper logbook. Staff approve each app sign-up
  once (`pending` -> `active`) and can deactivate. No membership expiry logic.
- No real-world rewards. XP and levels are status only.
- Members are mostly on low-end Android with prepaid data; gym Wi-Fi is flaky.

## Game rules (source of truth: `src/lib/rules/`)

- Time zone is always Asia/Manila (UTC+8, no DST). Never use `Date#getDay()`
  etc. directly; use the helpers in `src/lib/rules/time.ts`.
- One **counted** check-in per member per calendar day. Extra scans are
  recorded with `counted = false`. A voided check-in frees the day.
- Check-in: +50 XP per counted day.
- Weekly target: 2 to 4 sessions (default 3), per member. Week = Monday 00:00
  to Sunday 23:59 Manila.
- Weekly target met: +150 XP, granted by a job at Monday 00:05 that is safe
  to run twice.
- Voiding a counted check-in takes back its +50 (adjustment, ref
  `check_in:<day>`), and the +150 too (ref `weekly_bonus:<week>`) if a
  finished week drops below target. Checking in again that day, or the week
  being met again, gives it back once (`voidAdjustments()`).
- Streak = consecutive weeks with the target met, computed from check-ins and
  never stored. The current week adds once met and never breaks the streak
  while in progress. Closure weeks (admin-marked) are skipped. The member's
  first week counts if met and is skipped if not.
- Level = floor(XP / 500) + 1.
- TV names are opt-in (nickname), off by default.

Any rule change: update `src/lib/rules/`, its tests, this section, and the
plan doc in the same PR.

## Database

- Schema lives in `supabase/migrations/*.sql` (timestamped, append-only: add a
  new migration, never edit one that has been applied).
- Every table has RLS enabled. Policies are SELECT-only: own rows, plus the
  whole gym for active staff/admin. The browser never writes tables directly:
  every write is a `security definer` function with `set search_path = ''`
  that checks the caller (`join_gym`, `update_my_profile`,
  `set_member_status`, `set_member_role`, `delete_my_account`,
  `get_tv_secrets`, `check_in_with_code`, `manual_check_in`, `void_check_in`,
  `set_monthly_goal`, `set_closure_week`, `get_tv_dashboard`,
  `set_founding_cutoff`, `set_my_photo`, `get_member_photo`). anon gets no
  table or function access. New policies or functions need a test in
  `supabase/tests/rls_policies.sql`.
- No service role key in the app. Server code uses the user's session
  (`src/lib/supabase/server.ts`), so RLS always applies.
- Roles: `member`, `staff` (approve/deactivate members), `admin` (also
  staff/member roles; set in the SQL editor), `display` (TV, week 3).
- `xp_ledger` is append-only (trigger). Corrections are `adjustment` rows with
  a reason. `(member_id, kind, ref)` is unique for automatic grants.
- `supabase/tests/schema_rules.sql` checks constraints and
  `supabase/tests/rls_policies.sql` checks access, on plain Postgres in CI
  (`supabase/tests/auth_stub.sql` fakes Supabase's roles and `auth.uid()`).
  Add a check for every new database rule.

## TV check-in (week 3)

- Code on the TV = `<window>.<mac>`: window = floor(unix s / 30), mac = first
  12 hex of sha256(day secret || window). Same formula in
  `src/lib/checkin/code.ts` and `tv_code_mac()`; a shared test vector pins both.
- One random secret per gym per Manila day in `tv_day_secrets` (no grants;
  only definer functions touch it). The TV fetches today + tomorrow and draws
  codes offline.
- Codes are accepted for 24 hours, so a scan saved offline lands on the day
  of the visit (the code's time). Fresh codes use the server clock.
- Every scan is saved in localStorage first (`src/lib/checkin/queue.ts`), then
  sent with a `client_ref`; resending is a no-op. `public/sw.js` serves
  `public/offline.html` (same queue format) when a page can't load.
- A counted check-in writes +50 XP to `xp_ledger` (once per day, idempotent).
- Weekly bonus (week 4): `grant_weekly_bonuses()` mirrors `weeklyBonusesDue()`
  (every finished week with target met, catch-up included), scheduled by
  pg_cron as `weekly-bonus` at `5 16 * * 0` UTC (Monday 00:05 Manila). Not
  callable by users; the migration skips scheduling where pg_cron is missing.

## TV dashboard (week 5)

- `get_tv_dashboard()` gives the TV/staff counts plus the check-in days of
  opted-in members only (`show_on_tv` + nickname); the server ranks streaks
  with `topStreaks()` and sends just the top 5. The TV never reads tables.
- Live banner: `record_check_in` calls `tv_notify()`, which does
  `realtime.send({name, today_count}, 'check_in', 'tv:<gym id>', private)`;
  name is the nickname only when opted in. Voids, goal and closure changes
  send `refresh`. A policy on `realtime.messages` lets only `tv_gym_id()`'s
  gym listen. Both are skipped on plain Postgres (CI stubs `realtime.send`).
- The browser gets a token only on `/tv` (from `/api/tv/live`, display or
  staff accounts) for Realtime; it polls every 5 min (1 min if not live).
- Monthly goal: removed from the TV and `/admin` (owner, 2026-12-10);
  `set_monthly_goal` and the column stay in the database, unused. Closure weeks: admin only
  (`set_closure_week`, any day snaps to its Monday).

## Staff trial + backups (week 6)

- `check_in_with_code` now wraps `check_in_with_code_unlogged` and logs
  turned-down scans (`invalid_code`, `expired`, `not_active`) in
  `scan_failures` (staff-only SELECT, 90-day cleanup). `/admin` shows the last
  7 days via `trialSummary()` (`src/lib/trial.ts`). Trial guide:
  `docs/staff-trial.md`.
- `.github/workflows/backup.yml`: Monday 2 AM Manila, `supabase db dump`
  (roles, schema, data) with the `SUPABASE_DB_URL` secret (Session pooler,
  IPv4), gpg-encrypted with `BACKUP_PASSPHRASE`, uploaded as a 90-day
  artifact, then a restore check. The repo is PUBLIC: never upload or commit
  an unencrypted dump.

## Soft launch (week 7)

- No schema change. `/poster` + `/how`, and the `/admin` 7-day card shows the
  70% scanned goal (`SCANNED_GOAL_PERCENT`). % scanned = QR / (QR + manual)
  counted visits, so staff check in by hand every app member who forgot.
  Guide: `docs/soft-launch.md`.

## Founding badge + share card (before soft launch)

- `gyms.founding_until` (default 2027-01-01 00:00 Manila) is when founding
  sign-ups close; admins set the last day with `set_founding_cutoff` on
  `/admin`. A `before insert` trigger on `members` sets `founding_member`
  from `created_at`; nothing ever updates it, so the badge is permanent.
  The migration made every earlier member a founder.
- Shown on home, `/profile`, the `/admin` list, and on the TV only beside an
  opted-in nickname (`founding` in `get_tv_dashboard` streakers and in the
  `tv_notify` payload; the 3-arg `tv_notify` forwards to the 4-arg one).
- Branding: the gym is **Fitness Lab** (`APP_NAME`). Logo files in
  `public/brand/` (from the owner's upload), app icons in `public/icons/` and
  `src/app/{icon,apple-icon}.png`, `<Brand />` at the top of each page, logo
  on `/tv` and `/poster`; the share card embeds it from `src/lib/brand-logo.ts`.
- Share card: `/profile` previews `/api/share-card` and shares it with the
  Web Share API (files), else downloads it. Shows nickname or first name
  (hideable), streak, level, XP, this week, badge; footer tags the gym's Facebook `GYM_FB_HANDLE` (@fitnesslabgoa). No public page or URL.
  Stats come from `loadMemberStats()` (`src/lib/member-stats.ts`), the same
  as the home page; helpers in `src/lib/founding.ts`.

## Profile photos (before soft launch)

- Optional. `/profile` cuts the middle square of a picked photo and shrinks it
  on the phone to a 256 px JPEG (~20 KB; `src/components/photo-form.tsx`).
  JPEG, not WebP: `next/og` draws WebP blank on the share card.
- Stored in Postgres, not Supabase Storage: `member_photos` (bytea, no grants,
  RLS on, constraints check size <= 150 KB and JPEG/WebP magic bytes) plus
  `members.photo_id`, a new random id per upload. Written only by
  `set_my_photo(type, base64)` (null removes), read only by
  `get_member_photo(photo_id)`: the member, active staff of the gym, and the
  gym's display account when the member is active and opted in to the TV.
  Account deletion cascades.
- Shown via `<Avatar />` (photo, else the Google picture on the member's own
  screens only, else initials): home, `/profile`, `/admin` list, TV banner
  (`photo` in the `tv_notify` payload, 5-arg form) and top streaks (`photo` in
  `get_tv_dashboard` streakers), and the share card (photo on the right of the badge, name and week line).

## TV top visitors (before soft launch)

- `/tv` shows "Top streaks" (left) beside "Top visitors this week" (right, 💪 visits, no rank numbers): counted days in
  the current Monday-to-Sunday Manila week, ties to whoever came most
  recently, then name (`topVisitorsThisWeek()` in `src/lib/rules/streak.ts`).
  Opted-in members only, from the same `get_tv_dashboard()` days.
- Each row shows photo, nickname, founding star and total XP. `xp` per
  streaker comes from `get_tv_dashboard()` (migration
  `20261210000000_tv_top_visitors.sql`); the TV hides XP if it is missing.

## Security hardening (pre-launch audit, 2026-12-11)

- Migration `20261211000000_security_hardening.sql`: `check_in_with_code`
  logs at most 20 failed scans per member per hour; `record_check_in` saves
  (and sends to the TV) at most 5 extra (not counted) QR scans per member per
  Manila day, later ones answer `already_counted` and change nothing. Counted
  and manual check-ins are never capped. `members` rejects `<`, `>`, zero-width
  and bidi-control characters in names (NOT VALID: new rows and edits only).
- `/api/health` treats "permission denied" (42501) for anon as healthy: anon
  must never read tables. A 200 from anon means a grant leaked.
- CSP is `frame-ancestors 'none'; object-src 'none'; base-uri 'self'` plus
  COOP same-origin. No `script-src` (would need nonces). Don't add
  `form-action`: Google sign-in redirects after a form post.
- Backup workflow: actions pinned to commit SHAs, DB password masked, no row
  counts in the public log.
- Known, accepted: a TV code works for 24 h (offline scans), so a code shared
  in a chat can check someone in from home; staff void those. The TV/staff
  browser holds its own access token (for Realtime), so it can call
  `get_tv_dashboard()` directly (2 years of opted-in members' visit days).

## Auth

- Google sign-in only (the Email provider is turned off in Supabase), via
  `@supabase/ssr` with httpOnly cookies. `src/proxy.ts` refreshes the
  session; `getViewer()` in `src/lib/auth.ts` says who is looking. Google
  returns to `/auth/callback?code=` (PKCE); `next` goes through `safeNextPath`.
- Every Server Action re-checks the session; the database checks again.
- Sign-up = sign in + Join form (full name, optional nickname, TV opt-in,
  privacy consent with `PRIVACY_NOTICE_VERSION`). New members are `pending`.

## Workflow rules

- One PR per plan week, from a feature branch, with a Vercel preview link and
  a short "how to test on your phone / TV" list. Ask the owner before merging.
- Real tests for streak, XP and check-in rules (`npm test`). Pure functions in
  `src/lib/rules/` with table-driven cases for midnight, Sunday 11:59 PM,
  closure weeks and double scans.
- Before pushing: `npm run lint && npm run typecheck && npm test && npm run build`.
- **Never commit keys.** `.env*` is git-ignored except `.env.example`. Public
  keys go in Vercel env vars; the service role key is server-only.
- Don't ask the owner to paste secrets in chat. Tell them where to set them.
- Privacy (Philippine Data Privacy Act, RA 10173): collect only what's needed,
  record consent at sign-up, support account deletion (FK cascades), keep
  attendance private except opt-in TV names.
- Plain, friendly copy; Taglish is fine where it reads more naturally.

## Plan (8 weeks)

| Week | Focus | Done when |
|------|-------|-----------|
| 1 | Rules + setup: repo, CLAUDE.md, Supabase + Vercel, core tables, rules engine + tests | App deploys; owner agrees to rules |
| 2 | Sign-in + admin: email/Google sign-in, profile (nickname, TV opt-in), privacy notice + consent, approve/deactivate, RLS | A member signs up; staff approve in one tap |
| 3 | TV check-in: display account, rotating 30 s QR on `/tv`, Scan to check in, one counted per day, offline save-and-send, manual check-in | Scan-to-confirm < 3 s from 2 m; works with data off |
| 4 | XP + streaks: ledger entries on check-in, weekly bonus cron, member home live | Edge-case tests pass |
| 5 | TV dashboard + admin tools: Realtime banner, today's count, monthly goal, top streaks, void check-in, set goal | Readable across the gym; scan shows within 2 s |
| 6 | Buffer + staff trial; weekly DB backup via GitHub Action | A full week with no failed scans |
| 7 | Soft launch with 20 to 30 founding members | 70%+ of their visits scanned |
| 8 | Full launch | Baseline vs launch numbers recorded |

Post-launch, in order: workout logger, badges, squads lite, buddy bonus,
co-op challenges, feed, push/NFC/payments.
