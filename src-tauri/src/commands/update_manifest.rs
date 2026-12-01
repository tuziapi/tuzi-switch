//! Fixed-origin, anonymous update discovery. No renderer-supplied URL or credentials.
const MANIFEST_URL: &str =
    "https://github.com/tuziapi/tuzi-switch/releases/latest/download/latest.json";
const MAX_BYTES: usize = 1024 * 1024;

fn allowed_redirect(url: &reqwest::Url) -> bool {
    url.scheme() == "https"
        && url.username().is_empty()
        && url.password().is_none()
        && url.port_or_known_default() == Some(443)
        && matches!(
            url.host_str(),
            Some(
                "github.com"
                    | "release-assets.githubusercontent.com"
                    | "objects.githubusercontent.com"
            )
        )
}

/// Native networking is required: GitHub download redirects are not a WebView CORS API.
#[tauri::command]
pub async fn fetch_official_update_manifest(timeout_ms: u64) -> Result<serde_json::Value, String> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_millis(
            timeout_ms.clamp(1, 30_000),
        ))
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            if attempt.previous().len() > 5 || !allowed_redirect(attempt.url()) {
                attempt.error("Untrusted update manifest redirect")
            } else {
                attempt.follow()
            }
        }))
        .build()
        .map_err(|_| "无法初始化更新连接。".to_string())?;
    let mut response = client
        .get(MANIFEST_URL)
        .header(reqwest::header::USER_AGENT, "tuzi-update-discovery")
        .header(reqwest::header::CACHE_CONTROL, "no-cache")
        .send()
        .await
        .map_err(|_| "无法连接正式更新清单，请稍后重试。".to_string())?;
    if !response.status().is_success() {
        return Err(format!(
            "正式更新清单暂不可用（HTTP {}）。",
            response.status().as_u16()
        ));
    }
    if response
        .content_length()
        .is_some_and(|size| size > MAX_BYTES as u64)
    {
        return Err("正式更新清单超出大小限制。".to_string());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| "读取正式更新清单失败。".to_string())?
    {
        if bytes.len() + chunk.len() > MAX_BYTES {
            return Err("正式更新清单超出大小限制。".to_string());
        }
        bytes.extend_from_slice(&chunk);
    }
    serde_json::from_slice(&bytes).map_err(|_| "正式更新清单格式无效。".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn manifest_redirects_are_https_and_host_restricted() {
        for url in [
            MANIFEST_URL,
            "https://release-assets.githubusercontent.com/github-production-release-asset/1/2",
        ] {
            assert!(allowed_redirect(&url.parse().unwrap()));
        }
        for url in [
            "http://github.com/x",
            "https://github.com.evil.test/x",
            "https://evil.test/x",
            "https://user:secret@github.com/x",
            "https://github.com:8443/x",
        ] {
            assert!(!allowed_redirect(&url.parse().unwrap()));
        }
    }
    #[tokio::test]
    #[ignore = "Read-only live network verification; opt in explicitly"]
    async fn live_official_manifest() {
        let manifest = fetch_official_update_manifest(30_000).await.unwrap();
        assert!(manifest["version"].as_str().is_some());
        assert!(manifest["platforms"]["darwin-aarch64"]["url"]
            .as_str()
            .unwrap()
            .starts_with("https://github.com/tuziapi/tuzi-switch/releases/download/"));
    }
}
