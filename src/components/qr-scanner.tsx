"use client";

import { useEffect, useRef, useState } from "react";
import { codeFromScan } from "@/lib/checkin/code";

interface DetectorLike {
  detect(source: CanvasImageSource): Promise<{ rawValue: string }[]>;
}

declare global {
  interface Window {
    BarcodeDetector?: new (opts: { formats: string[] }) => DetectorLike;
  }
}

/**
 * Opens the back camera and calls onCode with the first gym TV code it sees.
 * Uses the phone's built-in QR reader where there is one (most Android
 * Chrome), else a small JavaScript reader (iPhone) that loads only then.
 */
export function QrScanner({ onCode, onCancel }: { onCode: (code: string) => void; onCancel: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [problem, setProblem] = useState("");
  const [hint, setHint] = useState("");
  const onCodeRef = useRef(onCode);
  useEffect(() => {
    onCodeRef.current = onCode;
  });

  useEffect(() => {
    let stream: MediaStream | null = null;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });

    async function makeReader(): Promise<(v: HTMLVideoElement) => Promise<string | null>> {
      if (window.BarcodeDetector) {
        try {
          const detector = new window.BarcodeDetector({ formats: ["qr_code"] });
          return async (v) => (await detector.detect(v))[0]?.rawValue ?? null;
        } catch {
          // fall through to jsQR
        }
      }
      const jsQR = (await import("jsqr")).default;
      return async (v) => {
        if (!ctx || !v.videoWidth) return null;
        const scale = Math.min(1, 640 / Math.max(v.videoWidth, v.videoHeight));
        canvas.width = Math.round(v.videoWidth * scale);
        canvas.height = Math.round(v.videoHeight * scale);
        ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
        const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
        return jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" })?.data ?? null;
      };
    }

    async function start() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setProblem("This browser can't open the camera. Use your phone's camera app to scan the TV code.");
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
      } catch {
        setProblem("Camera blocked. Allow the camera for this site in your browser settings, then try again.");
        return;
      }
      if (stopped) return stream.getTracks().forEach((t) => t.stop());
      const video = videoRef.current!;
      video.srcObject = stream;
      await video.play().catch(() => {});
      const read = await makeReader();

      const tick = async () => {
        if (stopped) return;
        try {
          const text = video.readyState >= 2 ? await read(video) : null;
          if (text) {
            const code = codeFromScan(text);
            if (code) {
              stopped = true;
              onCodeRef.current(code);
              return;
            }
            setHint("That QR isn't the gym's check-in code. Point at the TV.");
          }
        } catch {
          // a bad frame; try the next one
        }
        timer = setTimeout(tick, 120);
      };
      tick();
    }

    start();
    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return (
    <div className="scanner">
      {problem ? (
        <p className="error">{problem}</p>
      ) : (
        <>
          <video ref={videoRef} className="scanner-video" playsInline muted />
          <p className="muted small" style={{ margin: "8px 0 0" }}>
            {hint || "Point your camera at the code on the gym TV."}
          </p>
        </>
      )}
      <button type="button" className="button button-secondary" onClick={onCancel} style={{ marginTop: 12 }}>
        Cancel
      </button>
    </div>
  );
}
