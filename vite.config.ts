import { fileURLToPath, URL } from "node:url";
import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// One Vite project builds both halves: the React page (client) and the Worker (worker/index.ts, from wrangler.toml).
// `vite` runs the Worker in the real Workers runtime with HMR for the page; `vite build` writes dist/client and dist/worker.
export default defineConfig({
  plugins: [react(), tailwindcss(), cloudflare({ viteEnvironment: { name: "worker" } })],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  environments: {
    worker: { build: { sourcemap: true } },
  },
});
