import importlib.util
import hashlib
import io
import json
import os
import plistlib
from pathlib import Path
import tarfile
import stat
import struct
import subprocess
import sys
import warnings
import zipfile
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("stage_node", Path(__file__).with_name("prepare-claude-local-node.py"))
stage_node = importlib.util.module_from_spec(spec)
spec.loader.exec_module(stage_node)
build_spec = importlib.util.spec_from_file_location("build_candidate", Path(__file__).with_name("build-claude-local-candidate.py"))
build_candidate = importlib.util.module_from_spec(build_spec)
build_spec.loader.exec_module(build_candidate)


class NodeArchiveTests(unittest.TestCase):
    def test_published_preview_deep_link_is_isolated_and_keeps_node_jit(self):
        for target in ("aarch64-apple-darwin", "x86_64-apple-darwin"):
            config = build_candidate.build_config(target, True, True)
            mac = config["bundle"]["macOS"]
            info = plistlib.loads((build_candidate.ROOT / "src-tauri" / mac["infoPlist"]).read_bytes())
            schemes = [scheme for entry in info["CFBundleURLTypes"] for scheme in entry["CFBundleURLSchemes"]]
            self.assertEqual(schemes, ["tuzi-opentu-preview"])
            self.assertEqual(schemes, config["plugins"]["deep-link"]["desktop"]["schemes"])
            self.assertTrue(mac["hardenedRuntime"])
            self.assertEqual(mac["entitlements"], "claude-local.entitlements.plist")

    def test_local_macos_bundle_cannot_register_the_official_deep_link(self):
        root = build_candidate.ROOT / "src-tauri"
        acceptance = json.loads((root / "tauri.acceptance.conf.json").read_text(encoding="utf-8"))
        for config in (acceptance, build_candidate.build_config("aarch64-apple-darwin", local_acceptance=True)):
            info = plistlib.loads((root / config["bundle"]["macOS"]["infoPlist"]).read_bytes())
            schemes = [scheme for entry in info["CFBundleURLTypes"] for scheme in entry["CFBundleURLSchemes"]]
            self.assertEqual(schemes, config["plugins"]["deep-link"]["desktop"]["schemes"])
            self.assertEqual(schemes, ["tuziswitch-test"])
        official = plistlib.loads((root / "Info.plist").read_bytes())
        self.assertEqual(official["CFBundleURLTypes"][0]["CFBundleURLSchemes"], ["tuziswitch"])

    def test_full_local_candidate_keeps_identity_resources_and_node_entitlement(self):
        for target in stage_node.TARGETS:
            config = build_candidate.build_config(target, local_acceptance=True)
            self.assertEqual(config["identifier"], "com.tuziswitch.desktop.acceptance")
            self.assertFalse(config["bundle"]["createUpdaterArtifacts"])
            self.assertEqual(config["plugins"]["updater"]["endpoints"], [])
            self.assertEqual(config["plugins"]["deep-link"]["desktop"]["schemes"], ["tuziswitch-test"])
            self.assertNotIn("version", config)
            self.assertTrue(config["bundle"]["externalBin"][0].endswith("/tuzi-claude-node"))
            self.assertIn("claude-local-runtime/provenance.json", config["bundle"]["resources"].values())
            window = config["app"]["windows"][0]
            self.assertEqual(window["titleBarStyle"], "Overlay")
            self.assertFalse(window["dragDropEnabled"])
            if "apple" in target:
                mac = config["bundle"]["macOS"]
                self.assertEqual(mac["signingIdentity"], "-")
                self.assertTrue(mac["hardenedRuntime"])
                self.assertEqual(mac["entitlements"], "claude-local.entitlements.plist")
        for preview, published in [(True, False), (True, True), (False, True)]:
            with self.assertRaisesRegex(ValueError, "cannot be combined"):
                build_candidate.build_config("aarch64-apple-darwin", preview, published, True)

    def test_full_local_build_plan_never_enables_official_profile_or_updater(self):
        script = str(Path(__file__).with_name("build-claude-local-candidate.py"))
        output = subprocess.check_output([sys.executable, script, "--local-acceptance", "--dry-run"], text=True)
        plan = json.loads(output)
        command = plan["command"]
        self.assertEqual(command[command.index("--features") + 1], "claude-desktop-local,isolated-profile")
        self.assertNotIn("--debug", command)
        self.assertIn("acceptance-candidate.conf.json", command[-1])
        self.assertFalse(plan["config"]["bundle"]["createUpdaterArtifacts"])
        for flag in ("--stable-release", "--test-release", "--opentu-preview"):
            result = subprocess.run([sys.executable, script, "--local-acceptance", flag, "--dry-run"], capture_output=True)
            self.assertNotEqual(result.returncode, 0)

    def test_official_build_preserves_identity_and_signed_updates_with_runtime(self):
        channel = {"plugins": {"updater": {"pubkey": "synthetic-public-key", "endpoints": ["https://github.com/tuziapi/tuzi-switch/releases/latest/download/latest.json"]}}}
        for target in stage_node.TARGETS:
            config = build_candidate.stable_config(target, channel)
            self.assertTrue(config["bundle"]["createUpdaterArtifacts"])
            self.assertEqual(config["plugins"], channel["plugins"])
            self.assertNotIn("identifier", config)
            self.assertNotIn("mainBinaryName", config)
            self.assertIn("licenses/LICENSE-claude-local.txt", config["bundle"]["resources"].values())
            self.assertTrue(config["bundle"]["externalBin"][0].endswith("/tuzi-claude-node"))
        test_channel = {"plugins": {"updater": {"pubkey": "synthetic-test-key", "endpoints": ["https://github.com/AiW520/tuzi-switch/releases/latest/download/latest.json"]}}}
        self.assertEqual(build_candidate.stable_config("aarch64-apple-darwin", test_channel)["plugins"], test_channel["plugins"])
        with self.assertRaisesRegex(ValueError, "supported updater"):
            build_candidate.stable_config("aarch64-apple-darwin", {"plugins": {"updater": {"endpoints": []}}})

    def test_published_preview_is_versioned_isolated_and_has_linux_binary_names(self):
        with self.assertRaisesRegex(ValueError, "isolated"):
            build_candidate.build_config("x86_64-pc-windows-msvc", False, True)
        for target in stage_node.TARGETS:
            config = build_candidate.build_config(target, True, True)
            self.assertEqual(config["version"], "1.7.4-beta.1")
            self.assertEqual(config["mainBinaryName"], "tuzi-opentu-preview")
            self.assertFalse(config["bundle"]["createUpdaterArtifacts"])
            self.assertEqual(config["plugins"]["updater"]["endpoints"], [])
            if "apple" in target:
                self.assertEqual(config["bundle"]["macOS"]["signingIdentity"], "-")
            if "linux" in target:
                self.assertEqual(config["productName"], "OpenTu Preview")
                self.assertTrue(config["bundle"]["externalBin"][0].endswith("/tuzi-opentu-preview-node"))
        self.assertEqual(build_candidate.bundle_kind("aarch64-apple-darwin", True), "dmg")

    def test_macos_signing_keeps_only_required_jit_entitlement_and_hardened_runtime(self):
        for target in ["aarch64-apple-darwin", "x86_64-apple-darwin"]:
            for preview, published in [(False, False), (True, False), (True, True)]:
                config = build_candidate.build_config(target, preview, published)["bundle"]["macOS"]
                self.assertTrue(config["hardenedRuntime"])
                entitlements = build_candidate.ROOT / "src-tauri" / config["entitlements"]
                self.assertEqual(plistlib.loads(entitlements.read_bytes()), {"com.apple.security.cs.allow-jit": True})

    def test_combined_preview_keeps_separate_identity_and_packaged_runtime(self):
        config = build_candidate.build_config("aarch64-apple-darwin", True)
        self.assertEqual(config["identifier"], "com.tuziswitch.desktop.opentu-preview")
        self.assertEqual(config["plugins"]["updater"]["endpoints"], [])
        self.assertEqual(config["plugins"]["deep-link"]["desktop"]["schemes"], ["tuzi-opentu-preview"])
        self.assertFalse(config["bundle"]["createUpdaterArtifacts"])
        self.assertTrue(config["bundle"]["externalBin"])
        self.assertIn("licenses/LICENSE-claude-local.txt", config["bundle"]["resources"].values())
        normal = build_candidate.build_config("aarch64-apple-darwin")
        self.assertNotIn("identifier", normal)

    def test_windows_build_avoids_batch_shell_for_paths_with_metacharacters(self):
        with tempfile.TemporaryDirectory() as directory:
            parent = Path(directory) / "project & test"
            entry = parent / "node_modules/pnpm/bin/pnpm.cjs"
            entry.parent.mkdir(parents=True)
            entry.write_text("// synthetic fixture")
            config = str(parent / "candidate.conf.json")
            command = build_candidate.pnpm_command(["tauri", "build", "--config", config], str(parent / "pnpm.cmd"), True)
            self.assertEqual(command[1:], [str(entry), "tauri", "build", "--config", config])
            self.assertFalse(command[0].lower().endswith((".cmd", ".bat")))

    def test_windows_staging_publishes_matching_binary_license_and_provenance(self):
        target = "x86_64-pc-windows-msvc"
        suffix, _, kind, machine = stage_node.TARGETS[target]
        data = bytearray(128)
        data[:2] = b"MZ"
        struct.pack_into("<I", data, 60, 64)
        data[64:68] = b"PE\0\0"
        struct.pack_into("<H", data, 68, machine)
        archive = io.BytesIO()
        prefix = f"node-v{stage_node.VERSION}-win-x64"
        with zipfile.ZipFile(archive, "w") as output:
            output.writestr(prefix + "/node.exe", data)
            output.writestr(prefix + "/LICENSE", "synthetic test license")
        payload = archive.getvalue()
        checksum = hashlib.sha256(payload).hexdigest()
        with tempfile.TemporaryDirectory() as directory, \
            patch.dict(stage_node.TARGETS, {target: (suffix, checksum, kind, machine)}), \
            patch.object(stage_node, "native_target", return_value="aarch64-apple-darwin"), \
            patch.object(stage_node.urllib.request, "urlopen", return_value=io.BytesIO(payload)):
            record = stage_node.stage_runtime(target, Path(directory))
            self.assertEqual(record["runtimeProbe"], "not-run-cross-target")
            self.assertEqual(record["binarySha256"], hashlib.sha256(data).hexdigest())
            self.assertEqual((Path(directory) / "LICENSE-node.txt").read_text(), "synthetic test license")
            self.assertEqual(list(Path(directory).glob("*.download")), [])

    def test_failed_download_preserves_existing_staged_runtime(self):
        with tempfile.TemporaryDirectory() as directory, \
            patch.object(stage_node.urllib.request, "urlopen", return_value=io.BytesIO(b"corrupt archive")):
            output = Path(directory)
            sentinel = output / "provenance.json"
            sentinel.write_text("old verified metadata")
            with self.assertRaisesRegex(ValueError, "SHA-256 mismatch"):
                stage_node.stage_runtime("x86_64-pc-windows-msvc", output)
            self.assertEqual(sentinel.read_text(), "old verified metadata")
            self.assertEqual(list(output.glob("*.download")), [])

    def test_candidates_cannot_mix_runtime_provenance_between_targets(self):
        paths = set()
        for target in stage_node.TARGETS:
            config = build_candidate.build_config(target)["bundle"]
            self.assertFalse(config["createUpdaterArtifacts"])
            provenance = next(p for p in config["resources"] if p.endswith("provenance.json"))
            self.assertEqual(Path(provenance).parent, Path(config["externalBin"][0]).parent)
            self.assertNotIn(provenance, paths)
            paths.add(provenance)

    def test_cross_os_builds_fail_before_side_effects(self):
        for target in stage_node.TARGETS:
            build_candidate.validate_host(target, target)
        build_candidate.validate_host("x86_64-apple-darwin", "aarch64-apple-darwin")
        with self.assertRaisesRegex(ValueError, "target operating system"):
            build_candidate.validate_host("x86_64-pc-windows-msvc", "aarch64-apple-darwin")

    def extract(self, kind, limit):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "node"
            buffer = io.BytesIO()
            with tarfile.open(fileobj=buffer, mode="w") as archive:
                member = tarfile.TarInfo("bin/node")
                member.type = kind
                member.size = 4 if kind == tarfile.REGTYPE else 0
                member.linkname = "../../outside"
                archive.addfile(member, io.BytesIO(b"NODE") if member.size else None)
            buffer.seek(0)
            with tarfile.open(fileobj=buffer) as archive:
                stage_node.extract_member(archive, "bin/node", output, limit, 0o755)
            self.assertEqual(output.read_bytes(), b"NODE")
            if os.name != "nt":
                self.assertEqual(output.stat().st_mode & 0o777, 0o755)

    def test_extracts_only_regular_verified_member(self):
        self.extract(tarfile.REGTYPE, 4)

    def test_rejects_symbolic_link(self):
        with self.assertRaisesRegex(ValueError, "Invalid archive member"):
            self.extract(tarfile.SYMTYPE, 4)

    def test_rejects_hard_link(self):
        with self.assertRaisesRegex(ValueError, "Invalid archive member"):
            self.extract(tarfile.LNKTYPE, 4)

    def test_rejects_oversized_binary(self):
        with self.assertRaisesRegex(ValueError, "Invalid archive member"):
            self.extract(tarfile.REGTYPE, 3)

    def zip_extract(self, mode=stat.S_IFREG | 0o755, duplicates=False, limit=4):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "node.exe"
            buffer = io.BytesIO()
            with zipfile.ZipFile(buffer, "w") as archive:
                member = zipfile.ZipInfo("node/node.exe")
                member.create_system = 3
                member.external_attr = mode << 16
                with warnings.catch_warnings():
                    warnings.simplefilter("ignore", UserWarning)
                    archive.writestr(member, b"NODE")
                    if duplicates:
                        archive.writestr(member, b"EVIL")
            buffer.seek(0)
            with zipfile.ZipFile(buffer) as archive:
                stage_node.extract_zip_member(archive, "node/node.exe", output, limit, 0o755)
            self.assertEqual(output.read_bytes(), b"NODE")

    def test_windows_zip_regular_file(self):
        self.zip_extract()

    def test_windows_zip_rejects_symlink(self):
        with self.assertRaisesRegex(ValueError, "Invalid archive member"):
            self.zip_extract(mode=stat.S_IFLNK | 0o777)

    def test_windows_zip_rejects_duplicate_executable(self):
        with self.assertRaisesRegex(ValueError, "duplicate archive member"):
            self.zip_extract(duplicates=True)

    def test_windows_zip_rejects_oversized_executable(self):
        with self.assertRaisesRegex(ValueError, "Invalid archive member"):
            self.zip_extract(limit=3)

    def test_cross_platform_architecture_validation(self):
        with tempfile.TemporaryDirectory() as directory:
            binary = Path(directory) / "node"
            for target, (_, _, kind, machine) in stage_node.TARGETS.items():
                data = bytearray(128)
                if kind == "macho":
                    data[:4] = b"\xcf\xfa\xed\xfe"
                    struct.pack_into("<I", data, 4, machine)
                elif kind == "elf":
                    data[:6] = b"\x7fELF\x02\x01"
                    struct.pack_into("<H", data, 18, machine)
                else:
                    data[:2] = b"MZ"
                    struct.pack_into("<I", data, 60, 64)
                    data[64:68] = b"PE\0\0"
                    struct.pack_into("<H", data, 68, machine)
                binary.write_bytes(data)
                if kind == "macho":
                    with patch.object(stage_node.shutil, "which", return_value="/usr/bin/vtool"), \
                            patch.object(stage_node.subprocess, "run", return_value=subprocess.CompletedProcess(
                                ["vtool"], 0, stdout="minos 11.0\n", stderr="")):
                        stage_node.verify_binary(binary, target)
                else:
                    stage_node.verify_binary(binary, target)
                for wrong in stage_node.TARGETS.keys() - {target}:
                    with self.assertRaisesRegex(ValueError, "architecture"):
                        stage_node.verify_binary(binary, wrong)

    def test_macos_node_rejects_unknown_or_newer_minimum_version(self):
        target = "aarch64-apple-darwin"
        binary = bytearray(128)
        binary[:4] = b"\xcf\xfa\xed\xfe"
        struct.pack_into("<I", binary, 4, stage_node.TARGETS[target][3])
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "node"
            path.write_bytes(binary)
            for output in ("minos 13.5\n", "no build version"):
                with patch.object(stage_node.shutil, "which", return_value="/usr/bin/vtool"), \
                        patch.object(stage_node.subprocess, "run", return_value=subprocess.CompletedProcess(
                            ["vtool"], 0, stdout=output, stderr="")):
                    with self.assertRaisesRegex(ValueError, "newer than 12.0"):
                        stage_node.verify_binary(path, target)

    def test_portable_macho_minimum_parser(self):
        data = bytearray(32 + 24)
        struct.pack_into("<IiiIIIII", data, 0, 0xFEEDFACF, 0x100000C, 0, 2, 1, 24, 0, 0)
        struct.pack_into("<IIIIII", data, 32, 0x32, 24, 1, 0x000C0000, 0x000F0000, 0)
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "node"
            path.write_bytes(data)
            self.assertEqual(stage_node._portable_macho_minimums(path), [(12, 0, 0)])
            with patch.object(stage_node.shutil, "which", return_value=None):
                stage_node.verify_binary(path, "aarch64-apple-darwin")
                struct.pack_into("<I", data, 44, 0x000D0500)
                path.write_bytes(data)
                with self.assertRaisesRegex(ValueError, "newer than 12.0"):
                    stage_node.verify_binary(path, "aarch64-apple-darwin")

    def test_truncated_binary_is_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            binary = Path(directory) / "node"
            binary.write_bytes(b"MZ")
            for target in stage_node.TARGETS:
                with self.assertRaisesRegex(ValueError, "architecture"):
                    stage_node.verify_binary(binary, target)


if __name__ == "__main__":
    unittest.main()
