//! Local proxy capabilities. These are not upstream/provider credentials.
use axum::{
    extract::{Request, State},
    http::{HeaderMap, StatusCode},
    middleware::Next,
    response::{IntoResponse, Response},
    Json,
};
use rand::RngCore;
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    fs,
    io::Write,
    net::{IpAddr, SocketAddr},
    path::{Path, PathBuf},
    sync::Mutex,
};

use super::server::ProxyState;

pub const TOKEN_PREFIX: &str = "tuzi-local-v1-";
const APPS: [&str; 3] = ["claude", "codex", "gemini"];

/// Also recognizes stale capabilities so recovery never imports them as model keys.
pub fn is_local_credential(value: &str) -> bool {
    let value = value.trim();
    value == "PROXY_MANAGED" || value.starts_with(TOKEN_PREFIX)
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Credentials {
    version: u32,
    tokens: BTreeMap<String, String>,
}

#[derive(Default)]
pub struct ClientAuth {
    credentials: Mutex<Option<Credentials>>,
    #[cfg(test)]
    path: Option<PathBuf>,
}

fn new_token() -> String {
    let mut bytes = [0u8; 32];
    rand::rngs::OsRng.fill_bytes(&mut bytes);
    format!(
        "{TOKEN_PREFIX}{}",
        bytes.iter().map(|b| format!("{b:02x}")).collect::<String>()
    )
}

impl ClientAuth {
    #[cfg(test)]
    pub(crate) fn isolated(path: PathBuf) -> Self {
        Self {
            credentials: Mutex::new(None),
            path: Some(path),
        }
    }
    fn path(&self) -> PathBuf {
        #[cfg(test)]
        if let Some(path) = &self.path {
            return path.clone();
        }
        crate::config::get_app_config_dir().join("proxy-auth/credentials.json")
    }

    pub fn load(&self) -> Result<(), String> {
        let mut guard = self.credentials.lock().map_err(|_| "代理凭据锁不可用")?;
        if guard.is_some() {
            return Ok(());
        }
        let path = self.path();
        private_directory(path.parent().ok_or("代理凭据路径无效")?)?;
        reject_symlink(&path)?;
        let credentials = match fs::read(&path) {
            Ok(bytes) => {
                restrict_access(&path, false)?;
                let stored: Credentials = serde_json::from_slice(&bytes)
                    .map_err(|_| "本地代理凭据文件损坏，代理未启动")?;
                if stored.version != 1
                    || stored.tokens.len() != APPS.len()
                    || APPS.iter().any(|app| {
                        !stored.tokens.get(*app).is_some_and(|token| {
                            token.strip_prefix(TOKEN_PREFIX).is_some_and(|s| {
                                s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit())
                            })
                        })
                    })
                {
                    return Err("不支持的本地代理凭据格式，代理未启动".into());
                }
                stored
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                let credentials = Credentials {
                    version: 1,
                    tokens: APPS.iter().map(|a| (a.to_string(), new_token())).collect(),
                };
                self.save(&credentials)?;
                credentials
            }
            Err(_) => return Err("无法读取本地代理凭据，代理未启动".into()),
        };
        *guard = Some(credentials);
        Ok(())
    }

    fn save(&self, credentials: &Credentials) -> Result<(), String> {
        let bytes = serde_json::to_vec(credentials).map_err(|_| "无法保存本地代理凭据")?;
        write_private(&self.path(), &bytes)
    }

    pub fn token(&self, app: &str) -> Result<String, String> {
        self.load()?;
        self.credentials
            .lock()
            .map_err(|_| "代理凭据锁不可用")?
            .as_ref()
            .and_then(|c| c.tokens.get(app))
            .cloned()
            .ok_or_else(|| "不支持的代理工具".into())
    }

    pub fn revoke(&self, app: Option<&str>) -> Result<(), String> {
        self.load()?;
        let mut guard = self.credentials.lock().map_err(|_| "代理凭据锁不可用")?;
        let mut next = guard.as_ref().ok_or("代理凭据不可用")?.clone();
        for name in APPS {
            if app.is_none() || app == Some(name) {
                next.tokens.insert(name.into(), new_token());
            }
        }
        // Revoke in memory even if persistence fails; never keep accepting a revoked token.
        *guard = Some(next.clone());
        self.save(&next)
    }

    pub fn accepts(&self, app: &str, token: &str) -> bool {
        if token.len() > 128 {
            return false;
        }
        self.credentials
            .lock()
            .ok()
            .and_then(|g| {
                g.as_ref()
                    .and_then(|c| c.tokens.get(app))
                    .map(|expected| secret_eq(expected.as_bytes(), token.as_bytes()))
            })
            .unwrap_or(false)
    }

    pub fn authorize(&self, app: Option<&str>, headers: &HeaderMap) -> bool {
        let mut supplied: Option<&str> = None;
        for name in ["authorization", "x-api-key", "x-goog-api-key"] {
            let mut values = headers.get_all(name).iter();
            let Some(value) = values.next() else {
                continue;
            };
            if values.next().is_some() {
                return false;
            }
            let Ok(value) = value.to_str() else {
                return false;
            };
            let token = if name == "authorization" {
                let mut parts = value.split_ascii_whitespace();
                if !parts
                    .next()
                    .is_some_and(|scheme| scheme.eq_ignore_ascii_case("bearer"))
                {
                    return false;
                }
                let Some(token) = parts.next() else {
                    return false;
                };
                if parts.next().is_some() {
                    return false;
                }
                token
            } else {
                if !matches!(
                    (app, name),
                    (Some("claude"), "x-api-key") | (Some("gemini"), "x-goog-api-key")
                ) {
                    return false;
                }
                value
            };
            if supplied.is_some_and(|previous| previous != token) {
                return false;
            }
            supplied = Some(token);
        }
        supplied.is_some_and(|token| match app {
            Some(app) => self.accepts(app, token),
            None => APPS.iter().any(|app| self.accepts(app, token)),
        })
    }
}

pub fn secret_eq(left: &[u8], right: &[u8]) -> bool {
    let mut difference = left.len() ^ right.len();
    for index in 0..left.len().max(right.len()) {
        difference |= usize::from(
            left.get(index).copied().unwrap_or_default()
                ^ right.get(index).copied().unwrap_or_default(),
        );
    }
    difference == 0
}

pub fn loopback_address(address: &str) -> Result<IpAddr, String> {
    let ip: IpAddr = address
        .trim_matches(['[', ']'])
        .parse()
        .map_err(|_| "代理监听地址必须是回环 IP（127.0.0.1 或 ::1）")?;
    if !ip.is_loopback() {
        return Err("为保护供应商凭据，代理仅允许回环监听；请改为 127.0.0.1 或 ::1".into());
    }
    Ok(ip)
}

/// Runs before body collection, provider selection, accounting, or outbound IO.
pub async fn guard(State(state): State<ProxyState>, request: Request, next: Next) -> Response {
    let reject = |status| {
        (status, Json(serde_json::json!({"error":{"message":"Local proxy authorization required","type":"authentication_error"}}))).into_response()
    };
    if !request
        .extensions()
        .get::<SocketAddr>()
        .is_some_and(|peer| peer.ip().is_loopback())
        || request.headers().contains_key("origin")
        || request
            .headers()
            .keys()
            .any(|name| name.as_str().starts_with("sec-fetch-"))
    {
        return reject(StatusCode::FORBIDDEN);
    }
    let path = request.uri().path();
    for name in [
        "authorization",
        "x-api-key",
        "x-goog-api-key",
        super::codex_images::IMAGE_AUTH_HEADER,
    ] {
        if request.headers().get_all(name).iter().count() > 1 {
            return reject(StatusCode::UNAUTHORIZED);
        }
    }
    // Query credentials are not supported: they would enter URLs, logs and upstream queries.
    if request.uri().query().is_some_and(|query| {
        url::form_urlencoded::parse(query.as_bytes()).any(|(name, _)| {
            matches!(
                name.to_ascii_lowercase().as_str(),
                "key" | "api_key" | "access_token"
            )
        })
    }) {
        return reject(StatusCode::UNAUTHORIZED);
    }
    // These namespaces retain their own scoped credentials in their handlers.
    if path.starts_with("/claude-desktop/") || path.starts_with("/claude-desktop-local/") {
        if request.headers().contains_key("x-api-key")
            || request.headers().contains_key("x-goog-api-key")
        {
            return reject(StatusCode::UNAUTHORIZED);
        }
        return next.run(request).await;
    }
    let app = if path == "/health" || path == "/status" {
        None
    } else if path == "/v1/models" {
        Some(if request.headers().contains_key("anthropic-version") {
            "claude"
        } else {
            "codex"
        })
    } else if path == "/v1/messages" || path == "/claude/v1/messages" {
        Some("claude")
    } else if path.starts_with("/v1beta/") || path.starts_with("/gemini/v1beta/") {
        Some("gemini")
    } else {
        Some("codex")
    };
    if !state.client_auth.authorize(app, request.headers()) {
        return reject(StatusCode::UNAUTHORIZED);
    }
    next.run(request).await
}

fn reject_symlink(path: &Path) -> Result<(), String> {
    match fs::symlink_metadata(path) {
        Ok(meta) if meta.file_type().is_symlink() => Err("代理凭据路径不能是符号链接".into()),
        Ok(_) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(_) => Err("无法检查代理凭据路径".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::HeaderValue;

    #[test]
    fn capabilities_are_scoped_persistent_and_revocable() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("private/credentials.json");
        let auth = ClientAuth::isolated(path.clone());
        let claude = auth.token("claude").unwrap();
        let codex = auth.token("codex").unwrap();
        assert_ne!(claude, codex);
        assert!(auth.accepts("claude", &claude));
        assert!(!auth.accepts("codex", &claude));
        assert!(!auth.accepts("claude", "PROXY_MANAGED"));
        let restarted = ClientAuth::isolated(path.clone());
        assert_eq!(restarted.token("claude").unwrap(), claude);
        auth.revoke(Some("claude")).unwrap();
        assert!(!auth.accepts("claude", &claude));
        assert!(auth.accepts("codex", &codex));
        assert_ne!(ClientAuth::isolated(path).token("claude").unwrap(), claude);
    }

    #[test]
    fn native_headers_reject_conflicts_duplicates_and_wrong_scopes() {
        let dir = tempfile::tempdir().unwrap();
        let auth = ClientAuth::isolated(dir.path().join("private/credentials.json"));
        for (app, name) in [
            ("claude", "x-api-key"),
            ("codex", "authorization"),
            ("gemini", "x-goog-api-key"),
        ] {
            let token = auth.token(app).unwrap();
            let value = if name == "authorization" {
                format!("Bearer {token}")
            } else {
                token.clone()
            };
            let mut headers = HeaderMap::new();
            headers.insert(name, HeaderValue::from_str(&value).unwrap());
            assert!(auth.authorize(Some(app), &headers));
            assert!(!auth.authorize(
                Some(if app == "claude" { "codex" } else { "claude" }),
                &headers
            ));
            headers.append(name, HeaderValue::from_str(&value).unwrap());
            assert!(!auth.authorize(Some(app), &headers));
        }
        let token = auth.token("claude").unwrap();
        let mut headers = HeaderMap::new();
        headers.insert(
            "authorization",
            HeaderValue::from_str(&format!("Bearer {token}")).unwrap(),
        );
        headers.insert("x-api-key", HeaderValue::from_static("different"));
        assert!(!auth.authorize(Some("claude"), &headers));
        assert!(!auth.authorize(Some("claude"), &HeaderMap::new()));
    }

    #[test]
    fn invalid_store_fails_closed_and_only_loopback_can_bind() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("private/credentials.json");
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, b"{}").unwrap();
        assert!(ClientAuth::isolated(path).token("claude").is_err());
        for ip in [
            "0.0.0.0",
            "::",
            "192.168.1.10",
            "localhost",
            "127.0.0.1.example",
        ] {
            assert!(loopback_address(ip).is_err());
        }
        for ip in ["127.0.0.1", "127.1.2.3", "::1", "[::1]"] {
            assert!(loopback_address(ip).is_ok());
        }
    }

    #[cfg(unix)]
    #[test]
    fn secret_files_are_private_and_symlinks_are_rejected() {
        use std::os::unix::fs::{symlink, PermissionsExt};
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("private/credentials.json");
        ClientAuth::isolated(path.clone()).load().unwrap();
        assert_eq!(
            fs::metadata(&path).unwrap().permissions().mode() & 0o777,
            0o600
        );
        assert_eq!(
            fs::metadata(path.parent().unwrap())
                .unwrap()
                .permissions()
                .mode()
                & 0o777,
            0o700
        );
        let live = dir.path().join("settings.json");
        fs::write(&live, b"old").unwrap();
        fs::set_permissions(&live, fs::Permissions::from_mode(0o644)).unwrap();
        write_private(&live, b"SYNTHETIC_SECRET").unwrap();
        assert_eq!(
            fs::metadata(&live).unwrap().permissions().mode() & 0o777,
            0o600
        );
        let link = dir.path().join("link");
        symlink(&live, &link).unwrap();
        assert!(write_private(&link, b"new").is_err());
        assert_eq!(fs::read(&live).unwrap(), b"SYNTHETIC_SECRET");
    }
}

fn private_directory(path: &Path) -> Result<(), String> {
    reject_symlink(path)?;
    let mut builder = fs::DirBuilder::new();
    builder.recursive(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        builder.mode(0o700);
    }
    builder.create(path).map_err(|_| "无法创建代理凭据目录")?;
    restrict_access(path, true)
}

fn restrict_access(path: &Path, directory: bool) -> Result<(), String> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(
            path,
            fs::Permissions::from_mode(if directory { 0o700 } else { 0o600 }),
        )
        .map_err(|_| "无法限制本地代理凭据访问权限")?;
    }
    #[cfg(windows)]
    {
        // Restrict the empty temporary file BEFORE writing secrets; do not inherit a shared ACL.
        let script = "$ErrorActionPreference='Stop'; $sid=[System.Security.Principal.WindowsIdentity]::GetCurrent().User; if($env:TUZI_PROXY_DIRECTORY -eq '1'){$acl=New-Object System.Security.AccessControl.DirectorySecurity;$rule=New-Object System.Security.AccessControl.FileSystemAccessRule($sid,'FullControl','ContainerInherit,ObjectInherit','None','Allow')}else{$acl=New-Object System.Security.AccessControl.FileSecurity;$rule=New-Object System.Security.AccessControl.FileSystemAccessRule($sid,'FullControl','Allow')};$acl.SetOwner($sid);$acl.SetAccessRuleProtection($true,$false);$acl.AddAccessRule($rule);Set-Acl -LiteralPath $env:TUZI_PROXY_PRIVATE_PATH -AclObject $acl";
        let output = std::process::Command::new("powershell.exe")
            .args(["-NoProfile", "-NonInteractive", "-Command", script])
            .env("TUZI_PROXY_PRIVATE_PATH", path)
            .env("TUZI_PROXY_DIRECTORY", if directory { "1" } else { "0" })
            .output()
            .map_err(|_| "无法限制本地代理凭据访问权限")?;
        if !output.status.success() {
            return Err("无法限制本地代理凭据访问权限".into());
        }
    }
    Ok(())
}

/// Atomic replacement with restrictive permissions from creation, including live tool files.
pub fn write_private(path: &Path, data: &[u8]) -> Result<(), String> {
    let parent = path.parent().ok_or("代理配置路径无效")?;
    reject_symlink(parent)?;
    reject_symlink(path)?;
    fs::create_dir_all(parent).map_err(|_| "无法创建代理配置目录")?;
    crate::services::tuzi_provider::before_config_write(path, Some(data))
        .map_err(|_| "无法准备代理配置写入")?;
    let mut temporary =
        tempfile::NamedTempFile::new_in(parent).map_err(|_| "无法创建代理配置临时文件")?;
    restrict_access(temporary.path(), false)?;
    temporary
        .write_all(data)
        .and_then(|_| temporary.as_file().sync_all())
        .map_err(|_| "无法写入代理配置")?;
    temporary.persist(path).map_err(|_| "无法替换代理配置")?;
    crate::services::tuzi_provider::after_config_write(path);
    Ok(())
}
