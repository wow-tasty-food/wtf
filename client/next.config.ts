import type { NextConfig } from "next";

const isProd = process.env.NODE_ENV === "production";
// Browser API calls go to /api on this app's own domain and are proxied
// to Express by the rewrite below, so the httpOnly login cookie stays
// first-party (same-site) even though client and server are separate
// Azure apps. API_INTERNAL_URL is read when this config is evaluated
// (build time in CI), so changing the server URL needs a redeploy.
// NEXT_PUBLIC_API_URL remains an escape hatch for direct cross-origin
// API calls; do not set it on Azure or the cookie becomes cross-site.
const apiInternalUrl = (
  process.env.API_INTERNAL_URL || "http://localhost:5000"
).replace(/\/$/, "");
const apiOrigin = process.env.NEXT_PUBLIC_API_URL || "";

// CSP allows: Leaflet/OSM tiles + Nominatim search (map picker),
// Google sign-in, and the API origin. Everything else stays same-origin.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isProd ? "" : " 'unsafe-eval'"} https://accounts.google.com`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://tile.openstreetmap.org https://*.tile.openstreetmap.org",
  "font-src 'self' data:",
  `connect-src 'self'${apiOrigin ? ` ${apiOrigin}` : ""} https://nominatim.openstreetmap.org https://accounts.google.com`,
  "frame-src https://accounts.google.com",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "geolocation=(self), camera=(), microphone=()" },
  ...(isProd
    ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }]
    : []),
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Standalone output: CI ships a self-contained server.js bundle to
  // Azure App Service instead of the whole repo + node_modules.
  output: "standalone",
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${apiInternalUrl}/api/:path*`,
      },
    ];
  },
  experimental: {
    agentFeedback: true,
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
