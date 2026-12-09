"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { removePhoto, savePhoto } from "@/app/actions";
import { Avatar } from "@/components/avatar";
import { centerSquare, MAX_ORIGINAL_BYTES, MAX_PHOTO_BYTES, PHOTO_SIZE } from "@/lib/photo";

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

async function loadPicture(file: File): Promise<{ image: CanvasImageSource; width: number; height: number; done: () => void }> {
  if ("createImageBitmap" in window) {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { image: bitmap, width: bitmap.width, height: bitmap.height, done: () => bitmap.close() };
    } catch {
      // Some browsers can't read some files this way; try an <img> below.
    }
  }
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.src = url;
  await img.decode();
  return { image: img, width: img.naturalWidth, height: img.naturalHeight, done: () => URL.revokeObjectURL(url) };
}

/**
 * Cut the middle square out of a phone photo and shrink it to a PHOTO_SIZE px
 * JPEG of about 15 to 25 KB, so saving it costs almost no data.
 */
async function shrinkPhoto(file: File): Promise<Blob> {
  const pic = await loadPicture(file);
  try {
    const { sx, sy, size } = centerSquare(pic.width, pic.height);
    if (size < 32) throw new Error("small");
    const canvas = document.createElement("canvas");
    canvas.width = PHOTO_SIZE;
    canvas.height = PHOTO_SIZE;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("canvas");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(pic.image, sx, sy, size, size, 0, 0, PHOTO_SIZE, PHOTO_SIZE);
    // JPEG, not WebP: the share card image maker can't draw WebP.
    for (const quality of [0.85, 0.7, 0.5]) {
      const blob = await canvasToBlob(canvas, "image/jpeg", quality);
      if (blob && blob.type === "image/jpeg" && blob.size <= MAX_PHOTO_BYTES) return blob;
    }
    throw new Error("too big");
  } finally {
    pic.done();
  }
}

/** Add, change or remove the profile photo (on /profile). */
export function PhotoForm({
  photoId,
  googleUrl,
  name,
  canHavePhoto,
}: {
  photoId: string | null;
  googleUrl: string | null;
  name: string;
  canHavePhoto: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<{ blob: Blob; url: string } | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [working, setWorking] = useState(false);
  const [pending, startTransition] = useTransition();
  const busy = working || pending;

  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview.url);
  }, [preview]);

  async function picked(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setMessage(null);
    if (!file.type.startsWith("image/") || file.size > MAX_ORIGINAL_BYTES) {
      setMessage({ ok: false, text: "Please pick a photo (JPG or PNG)." });
      return;
    }
    setWorking(true);
    try {
      const blob = await shrinkPhoto(file);
      setPreview({ blob, url: URL.createObjectURL(blob) });
    } catch {
      setMessage({ ok: false, text: "Couldn't open that photo. Try another one, or take a new one." });
    } finally {
      setWorking(false);
    }
  }

  function save() {
    if (!preview) return;
    const form = new FormData();
    form.set("photo", preview.blob, "photo.jpg");
    startTransition(async () => {
      try {
        const res = await savePhoto(form);
        setMessage(res ? { ok: res.ok, text: res.message } : null);
        if (res?.ok) setPreview(null);
      } catch {
        setMessage({ ok: false, text: "No connection. Try again when you have data." });
      }
    });
  }

  function remove() {
    startTransition(async () => {
      try {
        const res = await removePhoto();
        setMessage(res ? { ok: res.ok, text: res.message } : null);
      } catch {
        setMessage({ ok: false, text: "No connection. Try again when you have data." });
      }
    });
  }

  if (!canHavePhoto) return null;

  return (
    <div className="card">
      <p className="eyebrow">Profile photo</p>
      <div className="photo-row">
        {preview ? (
          // eslint-disable-next-line @next/next/no-img-element -- local preview of the shrunk photo
          <img className="avatar" src={preview.url} alt="Your new photo" width={96} height={96} style={{ width: 96, height: 96 }} />
        ) : (
          <Avatar photoId={photoId} fallbackUrl={googleUrl} name={name} size={96} />
        )}
        <div className="photo-actions">
          <input ref={input} type="file" accept="image/*" hidden onChange={picked} />
          {preview ? (
            <>
              <button className="button" type="button" onClick={save} disabled={busy}>
                {pending ? "Saving..." : "Save photo"}
              </button>
              <button className="button button-secondary" type="button" onClick={() => setPreview(null)} disabled={busy}>
                Cancel
              </button>
            </>
          ) : (
            <>
              <button className="button" type="button" onClick={() => input.current?.click()} disabled={busy}>
                {working ? "Getting it ready..." : photoId ? "Change photo" : "Add a photo"}
              </button>
              {photoId && (
                <button className="button button-secondary" type="button" onClick={remove} disabled={busy}>
                  {pending ? "Removing..." : "Remove"}
                </button>
              )}
            </>
          )}
        </div>
      </div>
      {message && <p className={message.ok ? "success" : "error"}>{message.text}</p>}
      <p className="muted small" style={{ marginBottom: 0 }}>
        {photoId
          ? "Staff see it, and so does the gym TV if you turned on “Show me on the TV”. It's also on your share card."
          : googleUrl
            ? "Until you add one, only you see your Google picture here. Your photo shows to staff, on your share card, and on the gym TV if you turn that on."
            : "Your photo shows to staff, on your share card, and on the gym TV if you turn that on."}{" "}
        It&apos;s cut to a small square to save data.
      </p>
    </div>
  );
}
