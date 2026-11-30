//! Read-only, bounded probes for explicitly supported Skill dependencies.
use serde::Serialize;
use std::{
    path::{Path, PathBuf},
    time::Duration,
};

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct DependencyStatus {
    id: String,
    available: bool,
    path: Option<String>,
    detail: String,
}
fn candidates(name: &str) -> Vec<PathBuf> {
    let mut paths = std::env::split_paths(&std::env::var_os("PATH").unwrap_or_default())
        .map(|p| p.join(name))
        .collect::<Vec<_>>();
    #[cfg(unix)]
    for dir in ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"] {
        paths.push(Path::new(dir).join(name));
    }
    if cfg!(target_os = "macos") && name == "ffmpeg" {
        if let Ok(exe) = std::env::current_exe() {
            if let Some(parent) = exe.parent().filter(|p| p.ends_with("Contents/MacOS")) {
                paths.push(parent.join("../Resources/media-runtime/ffmpeg"));
            }
        }
    }
    let mut seen = std::collections::HashSet::new();
    paths.retain(|path| path.is_absolute() && seen.insert(path.clone()));
    paths
}
async fn run(path: &Path, args: &[&str]) -> bool {
    if !path.is_file() {
        return false;
    }
    let mut cmd = tokio::process::Command::new(path);
    cmd.args(args)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .kill_on_drop(true);
    #[cfg(windows)]
    cmd.creation_flags(0x08000000);
    matches!(tokio::time::timeout(Duration::from_secs(5), cmd.status()).await, Ok(Ok(status)) if status.success())
}
async fn python(minor: u8) -> Option<PathBuf> {
    let version_check =
        format!("import sys; sys.exit(0 if sys.version_info >= (3,{minor}) else 1)");
    let names = if cfg!(windows) {
        vec!["python.exe", "python3.exe"]
    } else {
        vec![
            "python3",
            "python3.13",
            "python3.12",
            "python3.11",
            "python3.10",
            "python",
        ]
    };
    for name in names {
        for path in candidates(name) {
            if run(&path, &["-I", "-c", &version_check]).await {
                return Some(path);
            }
        }
    }
    None
}
fn module_probe(id: &str) -> Option<&'static str> {
    match id {
        "pillow" => Some("import PIL"),
        "numpy" => Some("import numpy"),
        _ => None,
    }
}
async fn check(ids: &[String]) -> Result<Vec<DependencyStatus>, String> {
    if ids.len() > 5
        || ids.iter().any(|id| {
            !matches!(
                id.as_str(),
                "python" | "python311" | "pillow" | "numpy" | "ffmpeg" | "ffprobe"
            )
        })
    {
        return Err("不支持的环境检查项目。".into());
    }
    let needs_python = ids
        .iter()
        .any(|id| matches!(id.as_str(), "python" | "python311" | "pillow" | "numpy"));
    let minimum = if ids.iter().any(|id| id == "python311") {
        11
    } else {
        10
    };
    let py = if needs_python {
        python(minimum).await
    } else {
        None
    };
    let mut results = Vec::new();
    for id in ids {
        let path = match id.as_str() {
            "python" | "python311" => py.clone(),
            "pillow" | "numpy" => {
                if let Some(path) = &py {
                    run(path, &["-I", "-c", module_probe(id).unwrap()])
                        .await
                        .then(|| path.clone())
                } else {
                    None
                }
            }
            _ => {
                let name = if cfg!(windows) {
                    format!("{id}.exe")
                } else {
                    id.clone()
                };
                let mut found = None;
                for path in candidates(&name) {
                    if run(&path, &["-version"]).await {
                        found = Some(path);
                        break;
                    }
                }
                found
            }
        };
        let available = path.is_some();
        results.push(DependencyStatus {
            id: id.clone(),
            available,
            path: path.map(|p| p.to_string_lossy().into_owned()),
            detail: if available {
                "本机探测通过；目标 Agent 和项目环境仍需核对。"
            } else {
                "未检测到可用版本；可能未安装或不在可识别路径中。"
            }
            .into(),
        });
    }
    Ok(results)
}
#[tauri::command]
pub async fn check_skill_environment(
    dependencies: Vec<String>,
) -> Result<Vec<DependencyStatus>, String> {
    tokio::time::timeout(Duration::from_secs(30), check(&dependencies))
        .await
        .map_err(|_| "环境检查超时，请检查本机工具后重试。".to_string())?
}
#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn refuses_arbitrary_commands_before_execution() {
        for item in ["/bin/sh", "python;echo", "unknown", "node"] {
            assert!(check(&[item.into()]).await.is_err());
        }
        assert!(check(&vec!["python".into(); 6]).await.is_err());
    }
    #[test]
    fn module_imports_are_fixed() {
        assert_eq!(module_probe("pillow"), Some("import PIL"));
        assert_eq!(module_probe("numpy"), Some("import numpy"));
        assert!(module_probe("os;print(1)").is_none());
    }
    #[tokio::test]
    async fn no_dependencies_does_not_probe() {
        assert!(check(&[]).await.unwrap().is_empty());
    }
    #[tokio::test]
    async fn missing_binary_is_unavailable() {
        assert!(!run(Path::new("/synthetic-missing-tool"), &["--version"]).await);
    }
    #[tokio::test]
    #[ignore = "Read-only Python 3.11 dependency probe"]
    async fn actual_host_python311_probe() {
        let rows = check(&["python311".into()]).await.unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].id, "python311");
        if let Some(path) = &rows[0].path {
            assert!(
                run(
                    Path::new(path),
                    &[
                        "-I",
                        "-c",
                        "import sys,tomllib; assert sys.version_info >= (3,11)"
                    ]
                )
                .await
            );
        }
        assert_eq!(rows[0].available, rows[0].path.is_some());
    }
    #[tokio::test]
    #[ignore = "Read-only host dependency probes"]
    async fn actual_host_dependency_probe() {
        let result = check(&[
            "python".into(),
            "pillow".into(),
            "numpy".into(),
            "ffmpeg".into(),
            "ffprobe".into(),
        ])
        .await
        .unwrap();
        assert_eq!(result.len(), 5);
        for row in result {
            println!("{}: available={}", row.id, row.available);
            assert_eq!(row.available, row.path.is_some());
        }
    }
}
