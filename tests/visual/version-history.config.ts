import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
export default defineConfig({
  root: path.resolve(__dirname),
  optimizeDeps: { entries: ["version-history.html"] },
  plugins: [react()],
  resolve: {
    alias: [
      {
        find: "@/contexts/UpdateContext",
        replacement: path.resolve(__dirname, "version-history-context.ts"),
      },
      { find: "@", replacement: path.resolve(__dirname, "../../src") },
    ],
  },
  css: { postcss: path.resolve(__dirname, "../..") },
  server: { host: "127.0.0.1", port: 5204, strictPort: true },
  define: {
    __APP_VERSION__: JSON.stringify("1.6.7"),
    __APP_RELEASE_NOTES__: JSON.stringify(""),
    __RELEASE_REPOSITORY__: JSON.stringify("tuziapi/tuzi-switch"),
  },
});
