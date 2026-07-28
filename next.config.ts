import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Native/node-only modules must not be bundled into server components.
  serverExternalPackages: ["argon2", "@prisma/adapter-pg", "pg"],
};

export default nextConfig;
