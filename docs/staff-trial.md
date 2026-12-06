# Staff trial (week 6)

Goal: **one full week with no failed scans**, with staff and about 5 regulars
using the app every visit. Keep the paper logbook as usual, so we can compare.

## Before day 1

- [ ] The week 5 and week 6 migrations are run in Supabase (README).
- [ ] The TV shows `/tv` full screen with the green **LIVE** tag.
- [ ] Each staff member has signed in once and has the **staff** role
      (admin taps **Make staff** in `/admin`).
- [ ] 5 regulars have joined and been approved. Ask them to add the app to
      their home screen (browser menu > **Add to Home screen**).
- [ ] The backup secrets are set and one backup run is green (README, Backups).

## Every day

- At the logbook, remind members: "Scan muna sa TV bago mag-workout."
- If a scan doesn't work, **don't skip it**: open `/admin`, find the member,
  tap **Check in**, and pick the reason that fits. "TV code not working" is
  how we count scans that failed on the phone.
- Glance at the TV once or twice: is the code moving, is **LIVE** showing?

## End of each day (2 minutes)

Open `/admin` > **Last 7 days: how scanning went**:

- **Failed scans** should say "No failed scans".
  - "code not from this TV": usually a phone scanning a photo, or the TV's
    clock is wrong. Check the TV's date and time settings.
  - "code older than 24 hours": a scan saved offline and sent too late.
  - "member not approved yet": approve them in **Waiting for approval**.
- **Checked in by staff** with "TV code not working": write down what
  happened (which phone, how far from the TV, lights) and send it to the
  owner.

## End of the week

Send the owner: the trial card's numbers, the logbook count for the same 7
days, and anything members found confusing. Fixes go into the week 6 PR or
the next one.
