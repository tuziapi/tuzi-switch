import { createRoot } from "react-dom/client";
import { mockIPC } from "@tauri-apps/api/mocks";
import { VersionHistory } from "@/components/version-history/VersionHistory";
import i18n from "@/i18n";
import "@/index.css";
mockIPC((command) => {
  if (command === "plugin:app|version") return "1.6.7";
  throw new Error("Native actions disabled in this preview");
});
const originalFetch = window.fetch;
window.fetch = async (...args) => {
  const url = String(args[0]);
  if (
    url.startsWith("https://api.github.com/repos/tuziapi/tuzi-switch/releases?")
  ) {
    if (new URLSearchParams(location.search).has("offline"))
      throw new Error("Synthetic offline");
    const response = await originalFetch(...args);
    console.log("History page", url, response.status);
    return response;
  }
  if (url.startsWith("http") && !url.startsWith(location.origin))
    throw new Error("Preview blocks external services");
  return originalFetch(...args);
};
void i18n.changeLanguage("zh").then(() => {
  createRoot(document.getElementById("root")!).render(
    <main style={{ padding: 30 }}>
      <p>版本历程 · 本地验收（不执行更新或安装）</p>
      <VersionHistory />
    </main>,
  );
});

// Read-only diagnostic entry point for the public metadata path.
if (new URLSearchParams(location.search).has("diagnose")) {
  void import("@/lib/releaseHistory").then(async ({ fetchReleaseHistory }) => {
    try {
      console.log(
        "History diagnostic",
        (await fetchReleaseHistory(new AbortController().signal)).releases
          .length,
      );
    } catch (error) {
      console.error("History diagnostic", String(error));
    }
  });
}
