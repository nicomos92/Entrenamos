import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: [
      // Keep the "@/..." path alias identical to tsconfig.json paths.
      { find: /^@\//, replacement: `${root}/` },
      // "server-only" is provided by the Next.js runtime only, so tests get an
      // inert stub instead of a missing module.
      { find: "server-only", replacement: path.join(root, "test/helpers/server-only-stub.ts") },
    ],
  },
  test: {
    environment: "node",
    include: ["**/*.test.ts"],
    exclude: ["node_modules/**", ".next/**"],
  },
});
