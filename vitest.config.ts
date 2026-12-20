import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const pkg = (name: string) =>
  fileURLToPath(new URL(`./packages/${name}/src/index.ts`, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@voiceagent-bridge/core": pkg("core"),
      "@voiceagent-bridge/alexa": pkg("alexa"),
      "@voiceagent-bridge/server": pkg("server"),
      "@voiceagent-bridge/openai": pkg("openai"),
    },
  },
  test: {
    include: ["packages/*/test/**/*.test.ts"],
    environment: "node",
  },
});
