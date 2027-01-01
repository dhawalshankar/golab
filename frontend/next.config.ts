import type { NextConfig } from "next";

// Space-separated origins allowed to show GoLab in a frame, besides itself.
// Read at build time.
const embedOrigins = (process.env.GOLAB_EMBED_ORIGINS ?? "")
  .split(/\s+/)
  .filter(Boolean);

for (const origin of embedOrigins) {
  if (!/^https?:\/\/[a-z0-9.-]+(:\d+)?$/.test(origin)) {
    throw new Error(
      `GOLAB_EMBED_ORIGINS: "${origin}" is not an origin such as https://example.com`,
    );
  }
}

const nextConfig: NextConfig = {
  // Applies to every route, so the allowlist cannot be bypassed by framing "/".
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          {
            key: "Content-Security-Policy",
            value: ["frame-ancestors 'self'", ...embedOrigins].join(" "),
          },
        ],
      },
    ];
  },
};

export default nextConfig;
