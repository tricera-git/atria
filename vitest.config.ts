import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(__dirname, "src") },
  },
  test: {
    environment: "node",
    setupFiles: ["dotenv/config"],
    // DB-backed tests share the dev database; keep them serialized.
    fileParallelism: false,
    testTimeout: 20000,
  },
});
