import { defineConfig } from "vitest/config";
import path from "path";

// Frontend unit tests only; edge-function tests run under Deno (npm run test:functions).
export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
  test: { include: ["src/**/*.test.ts"] },
});
