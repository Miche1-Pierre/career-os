import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(__dirname, "src") },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    testTimeout: 60_000,
    hookTimeout: 120_000,
    // Secrets files stay plain in tests (no PowerShell per write); tests/connections-secrets.test.ts covers the encryption.
    env: { TZ: "UTC", CAREER_OS_SECRETS_PROTECTION: "none" },
  },
});
