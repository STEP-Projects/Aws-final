import type { NextConfig } from "next";

// Browser protections for every response (see docs/CODEMAP.md, "Security headers").
const security = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  // no other site may show the app in a frame (clickjacking); both forms for older and newer browsers
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // the scanner needs the camera on this site only
  { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
  // HTTPS only from now on; not in `next dev`, so http://localhost keeps working
  ...(process.env.NODE_ENV === "production" ? [{ key: "Strict-Transport-Security", value: "max-age=31536000" }] : []),
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [
      { source: "/:path*", headers: security },
      // API answers hold personal data: no browser, proxy or CDN may keep a copy
      { source: "/api/:path*", headers: [{ key: "Cache-Control", value: "no-store" }] },
    ];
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
