//! User-local, checksum-pinned Node/npm runtime for marketplace MCPs.
//! Never modifies system PATH, shell profiles or the bundled application runtime.
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::Read,
    path::{Component, Path, PathBuf},
    time::Duration,
};
use tauri::ipc::Channel;

const VERSION: &str = "24.22.3";
const MAX_DOWNLOAD: usize = 100 * 1024 * 1024;
const MAX_EXPANDED: u64 = 350 * 1024 * 1024;
static INSTALL: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

fn target(os: &str, arch: &str) -> Result<(&'static str, &'static str), String> {
    match (os, arch) {
        ("macos", "aarch64") => Ok((
            "darwin-arm64.tar.gz",
            "ff6e17d4874b76d272212b908cc020d6e815fba5a6c7eaaa06add725840307fd",
        )),
        ("macos", "x86_64") => Ok((
            "darwin-x64.tar.gz",
            "977614af0504c81045e7fd85596dbca0e5f951b96681516dadafedcca8c447f7",
        )),
        ("windows", "x86_64") => Ok((
            "win-x64.zip",
            "e612af99f626ab415ea225af6bce5c971feb448cb5cae250bb1c3fa50c5f7d9f",
        )),
        ("windows", "aarch64") => Ok((
            "win-arm64.zip",
            "b3cc74a295b39d4f273271e96f58c06dd2b35757ca12abec64c7d0598b434f14",
        )),
        ("linux", "x86_64") => Ok((
            "linux-x64.tar.gz",
            "061ec3e3062115705b56b51fa9cc330ab50d34b6969387d4e4b1a50c6809acc2",
        )),
        ("linux", "aarch64") => Ok((
            "linux-arm64.tar.gz",
            "261af2af250dfd7e9f25cf151d1b2713a0adf8f10a9ad116c4947f68627affe8",
        )),
        _ => Err("当前系统或芯片暂不支持一键安装运行环境。".into()),
    }
}
fn root() -> Result<PathBuf, String> {
    Ok(dirs::data_local_dir()
        .ok_or("无法确定应用数据目录。")?
        .join("tuzi-assistant")
        .join("marketplace-runtime"))
}
fn installed(root: &Path) -> PathBuf {
    root.join(format!("node-{VERSION}"))
}
fn node(root: &Path) -> PathBuf {
    root.join(if cfg!(windows) {
        "node.exe"
    } else {
        "bin/node"
    })
}
fn cli(root: &Path, name: &str) -> PathBuf {
    root.join(if cfg!(windows) {
        "node_modules/npm/bin"
    } else {
        "lib/node_modules/npm/bin"
    })
    .join(format!("{name}-cli.js"))
}
fn runtime_path(root: &Path) -> Result<String, String> {
    let binary = node(root);
    let mut paths = vec![binary.parent().ok_or("运行环境路径无效。")?.to_owned()];
    paths.extend(std::env::split_paths(
        &std::env::var_os("PATH").unwrap_or_default(),
    ));
    std::env::join_paths(paths)
        .map(|p| p.to_string_lossy().into_owned())
        .map_err(|_| "运行环境路径无效。".into())
}
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeStatus {
    pub ready: bool,
    pub version: String,
    pub supported: bool,
    pub command: Option<String>,
    pub args_prefix: Vec<String>,
    pub env_path: Option<String>,
}
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    phase: &'static str,
    downloaded: usize,
    total: Option<u64>,
}
fn progress(
    channel: &Channel<Progress>,
    phase: &'static str,
    downloaded: usize,
    total: Option<u64>,
) {
    let _ = channel.send(Progress {
        phase,
        downloaded,
        total,
    });
}
async fn probe(root: &Path, tool: &str) -> Result<String, String> {
    let executable = node(root);
    if !executable.is_file() || !cli(root, tool).is_file() {
        return Err("运行环境文件不完整。".into());
    }
    let mut command = tokio::process::Command::new(&executable);
    if tool != "node" {
        command.arg(cli(root, tool));
    }
    command
        .arg("--version")
        .env("PATH", runtime_path(root)?)
        .kill_on_drop(true);
    #[cfg(windows)]
    command.creation_flags(0x08000000);
    let output = tokio::time::timeout(Duration::from_secs(15), command.output())
        .await
        .map_err(|_| "运行环境验证超时。")?
        .map_err(|_| "运行环境无法启动。")?;
    let value = String::from_utf8_lossy(&output.stdout).trim().to_owned();
    if !output.status.success() || value.len() > 40 || value.is_empty() {
        return Err("运行环境验证失败。".into());
    }
    Ok(value)
}
async fn verify(root: &Path) -> Result<(), String> {
    // The node probe has no script; npm/npx use the same absolute executable.
    let mut command = tokio::process::Command::new(node(root));
    command.arg("--version").kill_on_drop(true);
    #[cfg(windows)]
    command.creation_flags(0x08000000);
    let output = tokio::time::timeout(Duration::from_secs(15), command.output())
        .await
        .map_err(|_| "Node 验证超时。")?
        .map_err(|_| "Node 无法启动。")?;
    if !output.status.success()
        || String::from_utf8_lossy(&output.stdout).trim() != format!("v{VERSION}")
    {
        return Err("Node 版本验证失败。".into());
    }
    let npm = probe(root, "npm").await?;
    let npx = probe(root, "npx").await?;
    if npm != npx || !npm.chars().all(|c| c.is_ascii_digit() || c == '.') {
        return Err("npm/npx 验证失败。".into());
    }
    Ok(())
}
async fn status(root: &Path) -> RuntimeStatus {
    let path = installed(root);
    let ready = verify(&path).await.is_ok();
    RuntimeStatus {
        ready,
        version: format!("v{VERSION}"),
        supported: target(std::env::consts::OS, std::env::consts::ARCH).is_ok(),
        command: ready.then(|| node(&path).to_string_lossy().into_owned()),
        args_prefix: if ready {
            vec![cli(&path, "npx").to_string_lossy().into_owned()]
        } else {
            vec![]
        },
        env_path: if ready {
            runtime_path(&path).ok()
        } else {
            None
        },
    }
}
#[tauri::command]
pub async fn marketplace_runtime_status() -> Result<RuntimeStatus, String> {
    Ok(status(&root()?).await)
}

// Only regular files needed by Node/npm are extracted. No archive links are followed.
fn relative_file(name: &Path, prefix: &str) -> Result<Option<PathBuf>, String> {
    if name
        .components()
        .any(|c| !matches!(c, Component::Normal(_)))
    {
        return Err("安装包包含不安全的路径。".into());
    }
    let relative = name
        .strip_prefix(prefix)
        .map_err(|_| "安装包目录不匹配。")?;
    let keep = relative == Path::new("bin/node")
        || relative == Path::new("node.exe")
        || relative == Path::new("LICENSE")
        || relative.starts_with("lib/node_modules/npm")
        || relative.starts_with("node_modules/npm");
    Ok(keep.then(|| relative.to_owned()))
}
fn write_file(
    root: &Path,
    relative: &Path,
    size: u64,
    input: &mut dyn Read,
    total: &mut u64,
) -> Result<(), String> {
    *total = total.checked_add(size).ok_or("安装包过大。")?;
    if *total > MAX_EXPANDED {
        return Err("安装包解压大小超过限制。".into());
    }
    let path = root.join(relative);
    fs::create_dir_all(path.parent().ok_or("安装包路径无效。")?)
        .map_err(|_| "无法创建运行环境目录。")?;
    let mut output = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&path)
        .map_err(|_| "安装包文件重复或无法写入。")?;
    let written =
        std::io::copy(&mut input.take(size + 1), &mut output).map_err(|_| "无法解压运行环境。")?;
    if written != size {
        return Err("安装包文件长度不匹配。".into());
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(
            &path,
            fs::Permissions::from_mode(if relative == Path::new("bin/node") {
                0o755
            } else {
                0o644
            }),
        )
        .map_err(|_| "无法设置运行环境权限。")?;
    }
    Ok(())
}
fn extract(bytes: &[u8], suffix: &str, root: &Path) -> Result<(), String> {
    let prefix = format!(
        "node-v{VERSION}-{}",
        suffix.trim_end_matches(".tar.gz").trim_end_matches(".zip")
    );
    let mut total = 0;
    if suffix.ends_with(".zip") {
        let mut archive =
            zip::ZipArchive::new(std::io::Cursor::new(bytes)).map_err(|_| "ZIP 安装包无效。")?;
        for i in 0..archive.len() {
            let mut entry = archive.by_index(i).map_err(|_| "ZIP 文件无效。")?;
            let relative = relative_file(Path::new(entry.name()), &prefix)?;
            if entry.is_dir() {
                continue;
            }
            if entry
                .unix_mode()
                .is_some_and(|mode| mode & 0o170000 == 0o120000)
            {
                return Err("ZIP 安装包包含链接。".into());
            }
            if let Some(relative) = relative {
                let size = entry.size();
                write_file(root, &relative, size, &mut entry, &mut total)?;
            }
        }
    } else {
        let mut archive = tar::Archive::new(flate2::read::GzDecoder::new(bytes));
        for entry in archive.entries().map_err(|_| "安装包无效。")? {
            let mut entry = entry.map_err(|_| "安装包文件无效。")?;
            let relative = relative_file(&entry.path().map_err(|_| "安装包路径无效。")?, &prefix)?;
            if !entry.header().entry_type().is_file() {
                continue;
            }
            if let Some(relative) = relative {
                let size = entry.size();
                write_file(root, &relative, size, &mut entry, &mut total)?;
            }
        }
    }
    Ok(())
}
fn checksum(bytes: &[u8], expected: &str) -> Result<(), String> {
    if format!("{:x}", Sha256::digest(bytes)) != expected {
        return Err("下载校验失败，请重试。".into());
    }
    Ok(())
}
async fn install_at(root: &Path, channel: &Channel<Progress>) -> Result<RuntimeStatus, String> {
    let _guard = INSTALL
        .try_lock()
        .map_err(|_| "运行环境正在安装，请稍候。")?;
    if status(root).await.ready {
        return Ok(status(root).await);
    }
    let (suffix, expected) = target(std::env::consts::OS, std::env::consts::ARCH)?;
    fs::create_dir_all(root).map_err(|_| "无法创建运行环境目录。")?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(root, fs::Permissions::from_mode(0o700))
            .map_err(|_| "无法设置目录权限。")?;
    }
    let stage = tempfile::Builder::new()
        .prefix(".install-")
        .tempdir_in(root)
        .map_err(|_| "无法创建安装暂存目录。")?;
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(300))
        .connect_timeout(Duration::from_secs(20))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| "无法初始化下载。")?;
    progress(channel, "downloading", 0, None);
    let mut response = client
        .get(format!(
            "https://nodejs.org/dist/v{VERSION}/node-v{VERSION}-{suffix}"
        ))
        .send()
        .await
        .map_err(|_| "下载失败，请检查网络后重试。")?;
    if !response.status().is_success() {
        return Err("官方下载暂不可用，请稍后重试。".into());
    }
    let total = response.content_length();
    if total.is_some_and(|n| n > MAX_DOWNLOAD as u64) {
        return Err("下载文件过大。".into());
    }
    let mut bytes = Vec::new();
    let mut reported = 0;
    while let Some(chunk) = response.chunk().await.map_err(|_| "下载中断，请重试。")? {
        if bytes.len() + chunk.len() > MAX_DOWNLOAD {
            return Err("下载文件过大。".into());
        }
        bytes.extend_from_slice(&chunk);
        if bytes.len() - reported >= 256 * 1024 {
            reported = bytes.len();
            progress(channel, "downloading", reported, total);
        }
    }
    progress(channel, "verifying", bytes.len(), total);
    checksum(&bytes, expected)?;
    progress(channel, "extracting", bytes.len(), total);
    let destination = stage.path().join("runtime");
    fs::create_dir(&destination).map_err(|_| "无法创建安装目录。")?;
    let extract_to = destination.clone();
    tokio::task::spawn_blocking(move || extract(&bytes, suffix, &extract_to))
        .await
        .map_err(|_| "解压任务失败。")??;
    progress(channel, "checking", 0, None);
    verify(&destination).await?;
    let final_path = installed(root);
    let backup = stage.path().join("previous");
    if final_path.exists() {
        fs::rename(&final_path, &backup)
            .map_err(|_| "旧运行环境正在使用或无法替换，请关闭目标工具后重试。")?;
    }
    if fs::rename(&destination, &final_path).is_err() {
        if backup.exists() {
            let _ = fs::rename(&backup, &final_path);
        }
        return Err("无法完成运行环境安装，请重试。".into());
    }
    let result = status(root).await;
    if !result.ready {
        return Err("运行环境安装后验证失败，请重试。".into());
    }
    progress(channel, "ready", 0, None);
    Ok(result)
}
#[tauri::command]
pub async fn install_marketplace_runtime(
    on_progress: Channel<Progress>,
) -> Result<RuntimeStatus, String> {
    install_at(&root()?, &on_progress).await
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_traversal_and_wrong_root() {
        for path in ["/tmp/node", "node/../bin/node", "other/bin/node"] {
            assert!(relative_file(Path::new(path), "node").is_err());
        }
        assert_eq!(
            relative_file(Path::new("node/bin/node"), "node").unwrap(),
            Some(PathBuf::from("bin/node"))
        );
        assert_eq!(
            relative_file(Path::new("node/include/node.h"), "node").unwrap(),
            None
        );
    }
    #[test]
    fn rejects_corrupt_download() {
        assert!(checksum(b"bad", &"0".repeat(64)).is_err());
    }
    #[test]
    fn rejects_duplicate_and_oversized_files() {
        let dir = tempfile::tempdir().unwrap();
        let mut total = 0;
        write_file(dir.path(), Path::new("test"), 1, &mut &b"a"[..], &mut total).unwrap();
        assert!(write_file(dir.path(), Path::new("test"), 1, &mut &b"a"[..], &mut total).is_err());
        assert!(write_file(
            dir.path(),
            Path::new("large"),
            MAX_EXPANDED,
            &mut &b""[..],
            &mut total
        )
        .is_err());
    }
    #[test]
    fn pinned_targets() {
        for os in ["macos", "windows", "linux"] {
            for arch in ["aarch64", "x86_64"] {
                assert_eq!(target(os, arch).unwrap().1.len(), 64);
            }
        }
        assert!(target("linux", "arm").is_err());
    }
    #[tokio::test]
    async fn missing_runtime_is_not_ready() {
        let dir = tempfile::tempdir().unwrap();
        assert!(!status(dir.path()).await.ready);
    }
    #[tokio::test]
    #[ignore = "Downloads official pinned Node into an isolated temporary directory"]
    async fn real_install_and_mcp_without_system_node() {
        let dir = tempfile::tempdir().unwrap();
        let result = install_at(dir.path(), &Channel::new(|_| Ok(())))
            .await
            .unwrap();
        assert!(result.ready);
        let output = tokio::process::Command::new(result.command.unwrap())
            .args(result.args_prefix)
            .arg("--version")
            .env("PATH", node(&installed(dir.path())).parent().unwrap())
            .output()
            .await
            .unwrap();
        assert!(output.status.success());
        assert!(
            install_at(dir.path(), &Channel::new(|_| Ok(())))
                .await
                .unwrap()
                .ready
        );

        // Real MCP transport with an isolated npm cache and no system Node in PATH.
        use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
        let runtime = installed(dir.path());
        let npmrc = dir.path().join("empty.npmrc");
        fs::write(&npmrc, "").unwrap();
        let global_npmrc = dir.path().join("global.npmrc");
        fs::write(&global_npmrc, "").unwrap();
        let mut paths = vec![node(&runtime).parent().unwrap().to_owned()];
        if cfg!(unix) {
            paths.extend([PathBuf::from("/usr/bin"), PathBuf::from("/bin")]);
        }
        let mut command = tokio::process::Command::new(node(&runtime));
        command
            .arg(cli(&runtime, "npx"))
            .args(["-y", "@modelcontextprotocol/server-memory@2.2.2"])
            .env_clear()
            .env("HOME", dir.path())
            .env("USERPROFILE", dir.path())
            .env("PATH", std::env::join_paths(paths).unwrap())
            .env("npm_config_cache", dir.path().join("npm-cache"))
            .env("npm_config_userconfig", &npmrc)
            .env("npm_config_globalconfig", &global_npmrc)
            .env("MEMORY_FILE_PATH", dir.path().join("synthetic-memory.json"))
            .current_dir(dir.path())
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::inherit())
            .kill_on_drop(true);
        #[cfg(windows)]
        if let Some(system_root) = std::env::var_os("SystemRoot") {
            command.env("SystemRoot", system_root);
        }
        let mut child = command.spawn().unwrap();
        let mut stdin = child.stdin.take().unwrap();
        let mut lines = BufReader::new(child.stdout.take().unwrap()).lines();
        stdin.write_all(b"{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"initialize\",\"params\":{\"protocolVersion\":\"2024-11-05\",\"capabilities\":{},\"clientInfo\":{\"name\":\"synthetic-runtime-check\",\"version\":\"1\"}}}\n").await.unwrap();
        let first = tokio::time::timeout(Duration::from_secs(120), lines.next_line())
            .await
            .unwrap()
            .unwrap()
            .unwrap();
        let initialized: serde_json::Value = serde_json::from_str(&first).unwrap();
        assert!(initialized["result"]["serverInfo"].is_object(), "{first}");
        stdin.write_all(b"{\"jsonrpc\":\"2.0\",\"method\":\"notifications/initialized\"}\n{\"jsonrpc\":\"2.0\",\"id\":2,\"method\":\"tools/list\"}\n").await.unwrap();
        let response = tokio::time::timeout(Duration::from_secs(15), lines.next_line())
            .await
            .unwrap()
            .unwrap()
            .unwrap();
        let response: serde_json::Value = serde_json::from_str(&response).unwrap();
        assert_eq!(response["result"]["tools"].as_array().unwrap().len(), 9);
        child.kill().await.unwrap();
        println!("Official Node/npm/npx installed and verified; no-system-Node memory MCP initialize + 9 tools passed; no user tool configuration written.");
    }
}
