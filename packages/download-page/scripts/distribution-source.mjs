export function distributionSource(source, metadata, acceptance, pageCommit) {
  if (!/^[a-f0-9]{40}$/.test(pageCommit) ||
      acceptance?.status !== "passed" || acceptance.delivery !== "signed-update" ||
      acceptance.releaseRepository !== metadata.repository || acceptance.tag !== metadata.tag ||
      !/^[a-f0-9]{40}$/.test(acceptance.commit) || !/^\d+$/.test(acceptance.runId) ||
      !metadata.downloads?.length || metadata.downloads.some(file =>
        acceptance.files?.[new URL(file.href).pathname.split("/").pop()] !== file.sha256))
    throw Error("Distribution source does not match accepted release");
  return { ...source, currentDistribution: {
    repository: metadata.repository, pageSourceCommit: pageCommit,
    clientSourceCommit: acceptance.commit, release: metadata.tag,
    manualInstallOnly: false, delivery: acceptance.delivery, candidateRunId: acceptance.runId,
    ...(metadata.macosInstaller ? { macosInstaller: {
      version: metadata.tag.slice(1), path: `install-macos-${metadata.tag}.sh`,
      sha256: metadata.macosInstaller.sha256,
    }} : {}),
  }};
}
