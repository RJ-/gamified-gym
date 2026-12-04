import type { Metadata } from "next";
import Link from "next/link";
import { APP_NAME } from "@/lib/config";
import { CheckInFromLink } from "./check-in-from-link";

export const metadata: Metadata = { title: `${APP_NAME} · Check in` };

/**
 * Where the TV's QR code points: https://<app>/c#<code>. A phone's own camera
 * app opens this page; the in-app scanner skips it. With no data, the service
 * worker shows public/offline.html here instead, which saves the scan.
 */
export default function CheckInPage() {
  return (
    <main className="page">
      <p className="eyebrow">{APP_NAME}</p>
      <h1>Check in</h1>
      <CheckInFromLink />
      <nav className="nav">
        <Link href="/">Home</Link>
      </nav>
    </main>
  );
}
