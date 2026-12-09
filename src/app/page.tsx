import Link from "next/link";
import { Suspense } from "react";
import { signOut } from "@/app/login/actions";
import { Avatar } from "@/components/avatar";
import { CheckIn } from "@/components/check-in";
import { JoinForm } from "@/components/member-forms";
import { getViewer, isStaff, type Member } from "@/lib/auth";
import { loadMemberStats, type XpRow } from "@/lib/member-stats";
import { weekStrip, XP_PER_LEVEL } from "@/lib/rules";
import { Brand } from "@/components/brand";

export default function MemberHome() {
  return (
    <main className="page">
      <Brand />
      <Suspense fallback={<div className="card muted">Loading...</div>}>
        <Home />
      </Suspense>
    </main>
  );
}

async function Home() {
  const viewer = await getViewer();

  if (viewer.kind === "not_configured") {
    return (
      <div className="card notice">
        The app isn&apos;t connected to its database yet. Open <Link href="/api/health">the setup
        check</Link> for what&apos;s missing.
      </div>
    );
  }

  if (viewer.kind === "signed_out") {
    return (
      <>
        <h1>Scan in. Keep your streak.</h1>
        <div className="card">
          <p style={{ marginTop: 0 }}>
            Check in by scanning the QR code on the gym TV. Hit your weekly target to grow your
            streak, earn XP and level up.
          </p>
          <Link className="button" href="/login">
            Sign in or sign up
          </Link>
        </div>
        <Footer />
      </>
    );
  }

  const { member } = viewer;
  if (!member) {
    return (
      <>
        <h1>Welcome!</h1>
        <JoinForm email={viewer.email} />
        <Footer signedIn />
      </>
    );
  }

  if (member.status === "pending") {
    return (
      <>
        <h1>Hi, {displayName(member)}</h1>
        <div className="card">
          <strong>Waiting for approval</strong>
          <p className="muted" style={{ marginBottom: 0 }}>
            Show this screen at the front desk. Staff will match <b>{member.full_name}</b> with
            the logbook and approve you in one tap. Then refresh this page.
          </p>
        </div>
        <Footer signedIn />
      </>
    );
  }

  if (member.status === "deactivated") {
    return (
      <>
        <h1>Hi, {displayName(member)}</h1>
        <div className="card">
          <strong>Your account is paused</strong>
          <p className="muted" style={{ marginBottom: 0 }}>
            Please talk to the front desk to turn it back on.
          </p>
        </div>
        <Footer signedIn />
      </>
    );
  }

  if (member.role === "display") {
    return (
      <>
        <h1>Gym TV account</h1>
        <div className="card">
          <p style={{ marginTop: 0 }}>This account shows the check-in code on the gym TV.</p>
          <Link className="button" href="/tv">
            Open the TV screen
          </Link>
        </div>
        <Footer signedIn />
      </>
    );
  }

  return <ActiveHome member={member} supabase={viewer.supabase} googleAvatarUrl={viewer.googleAvatarUrl} />;
}

async function ActiveHome({
  member,
  supabase,
  googleAvatarUrl,
}: {
  member: Member;
  googleAvatarUrl: string | null;
  supabase: Extract<Awaited<ReturnType<typeof getViewer>>, { kind: "signed_in" }>["supabase"];
}) {
  const now = new Date();
  const { checkIns, progress, streak, ledger, xp, level } = await loadMemberStats(supabase, member, now);
  const strip = weekStrip({ checkIns, now });
  const daysLeft = strip.filter((d) => d.future || (d.today && !d.visited)).length;
  const need = progress.target - progress.done;

  return (
    <>
      <div className="hello">
        <Link href="/profile" aria-label="Your profile and photo">
          <Avatar photoId={member.photo_id} fallbackUrl={googleAvatarUrl} name={displayName(member)} size={52} />
        </Link>
        <h1>Hi, {displayName(member)}</h1>
      </div>
      {member.founding_member && (
        <p style={{ marginTop: 0 }}>
          <Link href="/profile#share" className="founding-badge">
            ★ Founding member
          </Link>
        </p>
      )}

      <CheckIn />

      <div className="card">
        <p className="eyebrow">This week</p>
        <strong style={{ fontSize: 20 }}>
          {progress.done} of {progress.target} sessions
        </strong>
        <div className="week-strip">
          {strip.map((d) => (
            <div
              key={d.day}
              className={`week-day${d.visited ? " done" : ""}${d.today ? " today" : ""}${d.future ? " future" : ""}`}
            >
              <span className="dot" aria-hidden />
              <span>{d.label}</span>
            </div>
          ))}
        </div>
        <span className="muted small">
          {progress.met
            ? "Target met! +150 XP bonus lands Monday morning."
            : need > daysLeft
              ? "Not enough days left this week. Fresh start on Monday!"
              : `${need} more by Sunday to ${streak > 0 ? "keep your streak" : "start a streak"}.`}
        </span>
      </div>

      <div className="card stat-row">
        <div className="stat">
          <strong>{streak}</strong>
          <span>week streak</span>
        </div>
        <div className="stat">
          <strong>{level.level}</strong>
          <span>level</span>
        </div>
        <div className="stat">
          <strong>{xp}</strong>
          <span>XP</span>
        </div>
      </div>

      <div className="card">
        <p className="eyebrow">Level {level.level + 1}</p>
        <div className="bar">
          <div style={{ width: `${(level.xpIntoLevel / XP_PER_LEVEL) * 100}%` }} />
        </div>
        <p className="muted small" style={{ margin: "8px 0 0" }}>
          {level.xpForNextLevel} XP to go
        </p>
      </div>

      {ledger.length > 0 && (
        <div className="card">
          <p className="eyebrow">Recent XP</p>
          <ul className="list">
            {ledger.slice(0, 6).map((e, i) => (
              <li key={i} className="xp-row">
                <span>{xpLabel(e)}</span>
                <strong className={e.amount < 0 ? "error" : "xp-plus"}>
                  {e.amount > 0 ? "+" : ""}
                  {e.amount}
                </strong>
              </li>
            ))}
          </ul>
        </div>
      )}

      <Footer signedIn staff={isStaff(member)} />
    </>
  );
}

const shortDate = new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", month: "short", day: "numeric" });

function xpLabel(e: XpRow): string {
  // ref is a Manila day (check-in) or the week's Monday (bonus); noon UTC keeps the date.
  const on = e.ref ? shortDate.format(new Date(`${e.ref}T12:00:00Z`)) : "";
  if (e.kind === "check_in") return `Check-in, ${on}`;
  if (e.kind === "weekly_bonus") return `Weekly target met, week of ${on}`;
  return e.reason ? `Adjustment: ${e.reason}` : "Adjustment";
}

function displayName(member: Member): string {
  return member.nickname || member.full_name.split(" ")[0] || "there";
}

function Footer({ signedIn = false, staff = false }: { signedIn?: boolean; staff?: boolean }) {
  return (
    <nav className="nav">
      {signedIn && <Link href="/profile">Profile</Link>}
      {staff && <Link href="/admin">Admin</Link>}
      <Link href="/how">How it works</Link>
      <Link href="/privacy">Privacy</Link>
      {signedIn && (
        <form action={signOut}>
          <button className="link-button">Sign out</button>
        </form>
      )}
    </nav>
  );
}
