"use client";

import { useState } from "react";
import { initials, photoUrl } from "@/lib/photo";

/**
 * A round profile picture: the member's own photo, else (on their own
 * screens) their Google picture, else their initials.
 */
export function Avatar({
  photoId,
  fallbackUrl = null,
  name,
  size = 48,
  className = "",
}: {
  photoId: string | null;
  fallbackUrl?: string | null;
  name: string | null;
  size?: number;
  className?: string;
}) {
  const src = photoId ? photoUrl(photoId) : fallbackUrl;
  const [broken, setBroken] = useState<string | null>(null);
  const style = { width: size, height: size, fontSize: Math.round(size * 0.4) };

  if (!src || broken === src) {
    return (
      <span className={`avatar avatar-initials ${className}`} style={style} aria-hidden>
        {initials(name)}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- private per-member image, already tiny
    <img
      className={`avatar ${className}`}
      style={style}
      src={src}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setBroken(src)}
    />
  );
}
