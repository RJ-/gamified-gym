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

/** The member's photo as a data URL. JPEG only: the image maker can't draw WebP. */
async function loadPhoto(
  supabase: Extract<Awaited<ReturnType<typeof getViewer>>, { kind: "signed_in" }>["supabase"],
  photoId: string,
): Promise<string | null> {
  const { data } = await supabase.rpc("get_member_photo", { p_photo_id: photoId });
  const row = Array.isArray(data) ? (data[0] as { content_type: string; data: string } | undefined) : undefined;
  return row?.content_type === "image/jpeg" ? `data:image/jpeg;base64,${row.data.replace(/\s+/g, "")}` : null;
}

/**
 * The signed-in member's own share card as a PNG. Nothing here is public:
 * the image is made from the member's session (RLS), never cached, and only
 * leaves their phone if they share it. ?name=0 leaves their name and photo off.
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
  const [stats, gymRes, photo] = await Promise.all([
    loadMemberStats(viewer.supabase, member, now),
    viewer.supabase.from("gyms").select("name").eq("id", member.gym_id).maybeSingle(),
    showName && member.photo_id ? loadPhoto(viewer.supabase, member.photo_id) : Promise.resolve(null),
  ]);

  return new ImageResponse(
    (
      <ShareCard
        gymName={(gymRes.data?.name as string | undefined) ?? null}
        name={shareCardName(member, showName)}
        photo={photo}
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
