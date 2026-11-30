import path from "node:path";
import fs from "node:fs";
import { createRequire } from "node:module";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { codeInspectorPlugin } from "code-inspector-plugin";
import packageJson from "./package.json";

const require = createRequire(import.meta.url);
const { resolveReleaseRepository } =
  require("./scripts/release-repository.cjs") as {
    resolveReleaseRepository: () => string;
  };
const releaseRepository = resolveReleaseRepository();
// A version bump must include its notes; fail before producing a stale installer.
const releaseNotesPath = path.resolve(
  __dirname,
  `docs/releases/v${packageJson.version}.md`,
);
const appReleaseNotes = fs.existsSync(releaseNotesPath)
  ? fs.readFileSync(releaseNotesPath, "utf8").trim()
  : "";
if (/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(packageJson.version) && !appReleaseNotes)
  throw new Error(`Missing release notes: ${releaseNotesPath}`);

export default defineConfig(({ command }) => ({
  root: "src",
  plugins: [
    command === "serve" &&
      codeInspectorPlugin({
        bundler: "vite",
      }),
    react(),
  ].filter(Boolean),
  base: "./",
  worker: { format: "es" },
  build: {
    outDir: "../dist",
    emptyOutDir: true,
  },
  server: {
    port: 3000,
    strictPort: true,
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  define: {
    __APP_RELEASE_NOTES__: JSON.stringify(appReleaseNotes),
    __APP_VERSION__: JSON.stringify(packageJson.version),
    __RELEASE_REPOSITORY__: JSON.stringify(releaseRepository),
  },
  clearScreen: false,
  envPrefix: ["VITE_", "TAURI_"],
}));
