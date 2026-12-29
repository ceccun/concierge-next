import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Everything here is per-person and live, so nothing is prerendered or cached.
  reactStrictMode: true,
};

export default nextConfig;
