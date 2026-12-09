import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { signOut } from "@/app/login/actions";
import { DeleteAccountForm, ProfileForm } from "@/components/member-forms";
import { PhotoForm } from "@/components/photo-form";
import { ShareCardPanel } from "@/components/share-card-panel";
import { getViewer } from "@/lib/auth";
import { APP_NAME } from "@/lib/config";
import { shareCaption, shareCardName } from "@/lib/founding";
import { loadMemberStats } from "@/lib/member-stats";
import { Brand } from "@/components/brand";

export const metadata: Metadata = { title: `${APP_NAME} · Profile` };

export default function ProfilePage() {
  return (
    <main className="page">
      <Brand />
      <h1>Your profile</h1>
      <Suspense fallback={<div className="card muted">Loading...</div>}>
        <Profile />
      </Suspense>
      <nav className="nav">
        <Link href="/">Home</Link>
        <Link href="/privacy">Privacy</Link>
      </nav>
    </main>
  );
}

async function Profile() {
  const viewer = await getViewer();
  if (viewer.kind !== "signed_in") {
    return (
      <div className="card">
        <Link href="/login">Sign in</Link> to see your profile.
      </div>
    );
  }
  const { member } = viewer;
  if (!member) {
    return (
      <div className="card">
        Finish joining on the <Link href="/">home page</Link> first.
      </div>
    );
  }
  const canShare = member.status === "active" && member.role !== "display";
  const [stats, gymRes] = canShare
    ? await Promise.all([
        loadMemberStats(viewer.supabase, member),
        viewer.supabase.from("gyms").select("name").eq("id", member.gym_id).maybeSingle(),
      ])
    : [null, null];
  return (
    <>
      {viewer.email && <p className="muted small">Signed in as {viewer.email}</p>}
      <PhotoForm
        photoId={member.photo_id}
        googleUrl={viewer.googleAvatarUrl}
        name={member.nickname || member.full_name}
        canHavePhoto={member.role !== "display"}
      />
      {member.founding_member && member.role !== "display" && (
        <div className="card">
          <span className="founding-badge">★ Founding member</span>
          <p className="muted small" style={{ marginBottom: 0 }}>
            You joined during the soft launch. This badge is yours for good, on your share card
            and next to your nickname on the gym TV (if you turned that on).
          </p>
        </div>
      )}
      {stats && (
        <ShareCardPanel
          hasName={shareCardName(member, true) !== null}
          caption={shareCaption({
            gymName: (gymRes?.data?.name as string | undefined) ?? null,
            level: stats.level.level,
            streak: stats.streak,
            founding: member.founding_member,
          })}
        />
      )}
      <ProfileForm
        fullName={member.full_name}
        canEditName={member.status === "pending"}
        nickname={member.nickname ?? ""}
        showOnTv={member.show_on_tv}
      />
      <form action={signOut} style={{ marginBottom: 12 }}>
        <button className="button button-secondary">Sign out</button>
      </form>
      <DeleteAccountForm />
    </>
  );
}
