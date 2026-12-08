import Link from "next/link";
import { APP_NAME } from "@/lib/config";

/** The gym's logo at the top of every page; links home. */
export function Brand() {
  return (
    <Link href="/" className="brand" aria-label={`${APP_NAME} home`}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a 7 KB static PNG */}
      <img src="/brand/logo-160.png" width={80} height={80} alt={APP_NAME} />
    </Link>
  );
}
