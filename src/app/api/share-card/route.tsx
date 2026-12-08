import { ImageResponse } from "next/og";
import { getViewer } from "@/lib/auth";
import { shareCardName } from "@/lib/founding";
import { loadMemberStats } from "@/lib/member-stats";
import { SHARE_CARD_SIZE, ShareCard } from "@/lib/share-card";

const dateFmt = new Intl.DateTimeFormat("en-PH", {
  timeZone: "Asia/Manila",
  month: "short",
  day: "numeric",
  year: "numeric",
});

/**
 * The signed-in member's own share card as a PNG. Nothing here is public:
 * the image is made from the member's session (RLS), never cached, and only
 * leaves their phone if they share it. ?name=0 leaves their name off.
 */
export async function GET(request: Request) {
  const noStore = { "Cache-Control": "private, no-store" };
  const viewer = await getViewer();
  if (viewer.kind !== "signed_in") return new Response("Sign in first.", { status: 401, headers: noStore });
  const member = viewer.member;
  if (!member || member.status !== "active" || member.role === "display") {
    return new Response("Only active members have a share card.", { status: 403, headers: noStore });
  }

  const showName = new URL(request.url).searchParams.get("name") !== "0";
  const now = new Date();
  const [stats, gymRes] = await Promise.all([
    loadMemberStats(viewer.supabase, member, now),
    viewer.supabase.from("gyms").select("name").eq("id", member.gym_id).maybeSingle(),
  ]);

  return new ImageResponse(
    (
      <ShareCard
        gymName={(gymRes.data?.name as string | undefined) ?? null}
        name={shareCardName(member, showName)}
        level={stats.level.level}
        xp={stats.xp}
        xpIntoLevel={stats.level.xpIntoLevel}
        streak={stats.streak}
        weekDone={stats.progress.done}
        weekTarget={stats.progress.target}
        founding={member.founding_member}
        dateLabel={dateFmt.format(now)}
      />
    ),
    { ...SHARE_CARD_SIZE, headers: noStore },
  );
}
