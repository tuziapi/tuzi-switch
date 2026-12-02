// Publish only the public fields used by desktop release discovery, never API user data.
export function createUpdateDiscovery(release) {
  const repo = "tuziapi/tuzi-switch";
  if (
    !release ||
    release.draft !== false ||
    release.prerelease !== false ||
    !/^v\d+\.\d+\.\d+$/.test(release.tag_name) ||
    release.html_url !==
      `https://github.com/${repo}/releases/tag/${release.tag_name}` ||
    !Number.isFinite(Date.parse(release.published_at)) ||
    (release.body != null && typeof release.body !== "string") ||
    !Array.isArray(release.assets)
  )
    throw Error("Invalid update discovery release");
  const installers = [
    "macos-arm64.dmg",
    "macos-x64.dmg",
    "windows-x64.exe",
    "linux-x64.AppImage",
  ];
  const updates = [
    "macos-arm64.app.tar.gz",
    "macos-x64.app.tar.gz",
    "windows-x64.exe",
    "windows-x64.msi",
    "linux-x64.AppImage",
    "linux-x64.deb",
    "linux-x64.rpm",
  ];
  const required = [
    ...new Set([
      ...installers.map((n) => `tuzi-assistant-${n}`),
      ...updates.flatMap((n) => [
        `tuzi-assistant-${n}`,
        `tuzi-assistant-${n}.sig`,
      ]),
      "latest.json",
    ]),
  ];
  const assets = required.map((name) => {
    const matches = release.assets.filter((a) => a?.name === name);
    const a = matches[0];
    if (
      matches.length !== 1 ||
      a.state !== "uploaded" ||
      !Number.isSafeInteger(a.size) ||
      a.size <= 0 ||
      !/^sha256:[a-f0-9]{64}$/.test(a.digest) ||
      a.browser_download_url !==
        `https://github.com/${repo}/releases/download/${release.tag_name}/${name}`
    )
      throw Error(`Missing verified update asset: ${name}`);
    return {
      name,
      browser_download_url: a.browser_download_url,
      size: a.size,
      state: a.state,
      digest: a.digest,
    };
  });
  return {
    tag_name: release.tag_name,
    html_url: release.html_url,
    published_at: release.published_at,
    body: release.body ?? null,
    draft: false,
    prerelease: false,
    assets,
  };
}
