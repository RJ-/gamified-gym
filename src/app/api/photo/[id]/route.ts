import { photoIdOrNull } from "@/lib/photo";
import { createSupabaseServer } from "@/lib/supabase/server";

/**
 * A member's profile photo. get_member_photo() decides who may see it: the
 * member, staff of their gym, and the gym TV when they opted in to the TV.
 * Everyone else gets "not found". The id changes with every upload, so the
 * browser may keep a copy for good (private: never in a shared cache).
 */
export async function GET(_request: Request, ctx: RouteContext<"/api/photo/[id]">) {
  const noStore = { "Cache-Control": "private, no-store" };
  const id = photoIdOrNull((await ctx.params).id);
  if (!id) return new Response("Not found.", { status: 404, headers: noStore });

  const supabase = await createSupabaseServer();
  if (!supabase) return new Response("App not set up.", { status: 503, headers: noStore });

  const { data, error } = await supabase.rpc("get_member_photo", { p_photo_id: id });
  const row = Array.isArray(data) ? (data[0] as { content_type: string; data: string } | undefined) : undefined;
  if (error || !row) return new Response("Not found.", { status: 404, headers: noStore });

  return new Response(Buffer.from(row.data, "base64"), {
    headers: {
      "Content-Type": row.content_type === "image/webp" ? "image/webp" : "image/jpeg",
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}
