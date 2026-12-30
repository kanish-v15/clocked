import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // No floating Next.js marker in local testing, and no generated helper files in the repo.
  devIndicators: false,
  agentRules: false,
  async headers() {
    return [
      {
        // The service worker must never be cached, or phones keep running an old copy.
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
    ];
  },
};

export default nextConfig;
