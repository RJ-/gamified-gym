import type { NextConfig } from "next";

// Basic browser protections for every page. No script-src policy yet:
// Next.js inline scripts would need nonces, which turn off static rendering.
// React escapes every name we show, and there is no dangerouslySetInnerHTML.
const securityHeaders = [
  // Nobody can frame the app (stops "click Approve" tricks from another site).
  { key: "X-Frame-Options", value: "DENY" },
  // No plugins, and an injected <base> tag can't point our links elsewhere.
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'" },
  // Other sites can't keep a handle on our window (we sign in by redirect, not popup).
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Camera only for this site (QR scanning).
  { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // The service worker must update as soon as a new version deploys.
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }] },
    ];
  },
};

export default nextConfig;
