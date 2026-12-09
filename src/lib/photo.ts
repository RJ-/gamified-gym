/**
 * Profile photos. The phone shrinks a picked photo to a small square JPEG
 * (PHOTO_SIZE px, ~20 KB) before sending it; the server checks the bytes
 * again and Postgres checks a third time (member_photos constraints).
 */

/** Width and height of a saved photo, in pixels. */
export const PHOTO_SIZE = 256;
/** Largest saved photo the server accepts (Postgres allows 150 KB). */
export const MAX_PHOTO_BYTES = 120_000;
/** Largest original the phone will try to shrink (a 50 MP photo is ~25 MB). */
export const MAX_ORIGINAL_BYTES = 30_000_000;

export type PhotoType = "image/webp" | "image/jpeg";

/** What the first bytes say the image is. Only WebP and JPEG are accepted. */
export function sniffPhotoType(bytes: Uint8Array): PhotoType | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (bytes.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  return null;
}

/** The centred square to cut from a w x h picture. */
export function centerSquare(width: number, height: number): { sx: number; sy: number; size: number } {
  const size = Math.max(0, Math.min(width, height));
  return { sx: Math.floor((width - size) / 2), sy: Math.floor((height - size) / 2), size };
}

/** Up to two letters for the stand-in circle: "Juan dela Cruz" -> "JC". */
export function initials(name: string | null | undefined): string {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  const first = Array.from(words[0])[0] ?? "";
  const last = words.length > 1 ? (Array.from(words[words.length - 1])[0] ?? "") : "";
  return (first + last).toUpperCase() || "?";
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A photo id from the database (or a TV event), or null. */
export function photoIdOrNull(value: unknown): string | null {
  return typeof value === "string" && UUID_RE.test(value) ? value.toLowerCase() : null;
}

/** Where the app loads a photo from. The id changes with every upload. */
export function photoUrl(photoId: string): string {
  return `/api/photo/${photoId}`;
}

/**
 * The Google profile picture from the sign-in token, used on the member's own
 * screens until they add a photo. Only https links are used.
 */
export function googleAvatarUrl(claims: Record<string, unknown> | null | undefined): string | null {
  const meta = claims?.user_metadata;
  if (!meta || typeof meta !== "object") return null;
  const m = meta as Record<string, unknown>;
  const url = typeof m.avatar_url === "string" ? m.avatar_url : typeof m.picture === "string" ? m.picture : null;
  if (!url) return null;
  try {
    return new URL(url).protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}
