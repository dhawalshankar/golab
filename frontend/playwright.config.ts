import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  // Uses the installed Google Chrome, so no browser download is needed.
  use: { channel: "chrome" },
  webServer: {
    command: "npm run build && npm run start -- --port 3100",
    url: "http://localhost:3100/embed",
    env: { GOLAB_EMBED_ORIGINS: "http://127.0.0.1:4101" },
    timeout: 180_000,
  },
});
