//! 模型列表获取服务
//!
//! 通过 OpenAI 兼容的 GET /v1/models 端点获取供应商可用模型列表。
//! 主要面向第三方聚合站（硅基流动、OpenRouter 等），以及把 Anthropic
//! 协议挂在兼容子路径上的官方供应商（DeepSeek、Kimi、智谱 GLM 等）。

use reqwest::StatusCode;
use serde::{Deserialize, Serialize};
use std::time::Duration;

/// 获取到的模型信息
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FetchedModel {
    pub id: String,
    pub owned_by: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<i64>,
    #[serde(default)]
    pub supported_endpoint_types: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub endpoints: Option<serde_json::Value>,
}

/// OpenAI 兼容的 /v1/models 响应格式
#[derive(Debug, Deserialize)]
struct ModelsResponse {
    data: Option<Vec<ModelEntry>>,
}

#[derive(Debug, Deserialize)]
struct ModelEntry {
    id: String,
    owned_by: Option<String>,
    #[serde(default)]
    created: Option<serde_json::Value>,
    #[serde(default)]
    created_at: Option<serde_json::Value>,
    #[serde(default)]
    supported_endpoint_types: Option<Vec<String>>,
    #[serde(default)]
    endpoints: Option<serde_json::Value>,
}

const FETCH_TIMEOUT_SECS: u64 = 15;

/// 已知的「Anthropic 协议兼容子路径」后缀；按长度降序，最长前缀优先匹配。
/// baseURL 命中这些后缀时，候选列表会追加「剥离后缀再拼 /v1/models / /models」的版本。
const KNOWN_COMPAT_SUFFIXES: &[&str] = &[
    "/api/claudecode",
    "/api/anthropic",
    "/apps/anthropic",
    "/api/coding",
    "/claudecode",
    "/anthropic",
    "/step_plan",
    "/coding",
    "/claude",
];

/// 获取供应商的可用模型列表
///
/// 使用 OpenAI 兼容的 GET /v1/models 端点，按候选列表顺序尝试。
pub async fn fetch_models(
    base_url: &str,
    api_key: &str,
    is_full_url: bool,
    models_url_override: Option<&str>,
) -> Result<Vec<FetchedModel>, String> {
    if api_key.trim().is_empty() {
        return Err("API Key is required to fetch models".to_string());
    }

    let candidates = build_models_url_candidates(base_url, is_full_url, models_url_override)?;
    let client = crate::proxy::http_client::without_redirects()
        .map_err(|_| "Model list client unavailable")?;
    let mut last_err: Option<String> = None;

    for url in &candidates {
        let url = validate_models_endpoint(url)?;
        let response = match client
            .get(url)
            .header("Authorization", format!("Bearer {api_key}"))
            .timeout(Duration::from_secs(FETCH_TIMEOUT_SECS))
            .send()
            .await
        {
            Ok(r) => r,
            Err(e) => {
                return Err(if e.is_timeout() {
                    "Model list request timed out"
                } else {
                    "Model list request failed"
                }
                .into());
            }
        };

        let status = response.status();

        if status.is_success() {
            return read_models_response(response).await;
        }

        if status == StatusCode::NOT_FOUND || status == StatusCode::METHOD_NOT_ALLOWED {
            // Error bodies may echo credentials; never read or return them.
            last_err = Some(format!("HTTP {}", status.as_u16()));
            continue;
        }

        return Err(format!("HTTP {}", status.as_u16()));
    }

    Err(format!(
        "All candidates failed: {}",
        last_err.unwrap_or_else(|| "no candidates".to_string())
    ))
}

/// Shared bounded decoder for manual model fetch and account-owned Key reads.
/// Never expose response bodies (which can echo credentials) in account errors.
pub(crate) async fn read_models_response(
    mut response: reqwest::Response,
) -> Result<Vec<FetchedModel>, String> {
    if !response.status().is_success() {
        return Err(format!("HTTP {}", response.status().as_u16()));
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| "Model list read failed")?
    {
        if bytes.len() + chunk.len() > 8 * 1024 * 1024 {
            return Err("Model list too large".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    decode_models(&bytes)
}

fn decode_models(bytes: &[u8]) -> Result<Vec<FetchedModel>, String> {
    let response: ModelsResponse =
        serde_json::from_slice(bytes).map_err(|_| "Failed to parse model list")?;
    let entries = response.data.ok_or("Missing model list")?;
    let mut models: Vec<_> = entries
        .into_iter()
        .filter(|m| !m.id.trim().is_empty())
        .map(|m| FetchedModel {
            id: m.id,
            owned_by: m.owned_by,
            created_at: model_timestamp(m.created_at.as_ref())
                .or_else(|| model_timestamp(m.created.as_ref())),
            supported_endpoint_types: m.supported_endpoint_types.unwrap_or_default(),
            endpoints: m.endpoints,
        })
        .collect();
    models.sort_by(|a, b| a.id.cmp(&b.id));
    models.dedup_by(|a, b| a.id == b.id);
    Ok(models)
}

fn model_timestamp(value: Option<&serde_json::Value>) -> Option<i64> {
    let value = value?;
    value
        .as_i64()
        .or_else(|| {
            value.as_str().and_then(|text| {
                chrono::DateTime::parse_from_rfc3339(text)
                    .ok()
                    .map(|date| date.timestamp())
            })
        })
        .filter(|seconds| *seconds > 0)
}

/// Complete catalog for Desktop. Never follow redirects or a server-provided URL with a Key.
/// Pagination is bounded and fails explicitly instead of returning a truncated catalog.
pub async fn fetch_desktop_models(
    base_url: &str,
    api_key: &str,
) -> Result<Vec<FetchedModel>, String> {
    if api_key.trim().is_empty() {
        return Err("API Key is required to fetch models".into());
    }
    let deadline = std::time::Instant::now() + Duration::from_secs(60);
    let candidates = build_models_url_candidates(base_url, false, None)?;
    let client = crate::proxy::http_client::without_redirects()?;
    for candidate in candidates {
        let mut url = url::Url::parse(&candidate).map_err(|_| "Invalid models endpoint")?;
        if !matches!(url.scheme(), "http" | "https")
            || !url.username().is_empty()
            || url.password().is_some()
            || url.query().is_some()
            || url.fragment().is_some()
        {
            return Err("Invalid models endpoint".into());
        }
        let endpoint = url.clone();
        let mut models = Vec::new();
        let mut cursors = std::collections::HashSet::new();
        for page in 0..100 {
            let remaining = deadline.saturating_duration_since(std::time::Instant::now());
            if remaining.is_zero() {
                return Err("Model list request timed out".into());
            }
            let response = client
                .get(url.clone())
                .header("Authorization", format!("Bearer {api_key}"))
                .header("x-api-key", api_key)
                .header("anthropic-version", "2023-06-01")
                .timeout(remaining.min(Duration::from_secs(FETCH_TIMEOUT_SECS)))
                .send()
                .await
                .map_err(|error| {
                    if error.is_timeout() {
                        "Model list request timed out"
                    } else {
                        "Model list request failed"
                    }
                })?;
            let status = response.status();
            if page == 0
                && matches!(
                    status,
                    StatusCode::NOT_FOUND | StatusCode::METHOD_NOT_ALLOWED
                )
            {
                break;
            }
            if !status.is_success() {
                return Err(format!("HTTP {}", status.as_u16()));
            }
            let bytes = read_bounded_models(response).await?;
            let envelope: serde_json::Value =
                serde_json::from_slice(&bytes).map_err(|_| "Failed to parse model list")?;
            models.extend(decode_models(&bytes)?);
            if models.len() > 20000 {
                return Err("Model list too large".into());
            }
            if envelope.get("has_more").and_then(|v| v.as_bool()) != Some(true) {
                models.sort_by(|a, b| a.id.cmp(&b.id));
                models.dedup_by(|a, b| a.id == b.id);
                return Ok(models);
            }
            let cursor = envelope
                .get("last_id")
                .and_then(|v| v.as_str())
                .filter(|id| !id.trim().is_empty())
                .ok_or("Missing model list cursor")?;
            if !cursors.insert(cursor.to_string()) {
                return Err("Repeated model list cursor".into());
            }
            url = endpoint.clone();
            url.query_pairs_mut().append_pair("after_id", cursor);
        }
        // A successful paginated response that exceeds the bound is not an empty endpoint.
        if !models.is_empty() || !cursors.is_empty() {
            return Err("Model list pagination limit exceeded".into());
        }
    }
    Err("All candidates failed".into())
}

async fn read_bounded_models(mut response: reqwest::Response) -> Result<Vec<u8>, String> {
    let mut bytes = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| "Model list read failed")?
    {
        if bytes.len() + chunk.len() > 8 * 1024 * 1024 {
            return Err("Model list too large".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}

/// 构造「模型列表端点」的候选 URL 列表
///
/// 候选顺序：
/// 1. `models_url_override` 非空 → 只返回它
/// 2. baseURL 直接拼 `/v1/models`（若已有 `/v1` 结尾则拼 `/models`）
/// 3. 若 baseURL 命中 [`KNOWN_COMPAT_SUFFIXES`]，剥离后缀再拼 `/v1/models`
/// 4. 同上，但拼 `/models`（部分站点如 DeepSeek 官方只暴露 `/models`）
///
/// 结果已去重且保持首次出现顺序。
pub fn build_models_url_candidates(
    base_url: &str,
    is_full_url: bool,
    models_url_override: Option<&str>,
) -> Result<Vec<String>, String> {
    if let Some(raw) = models_url_override {
        let trimmed = raw.trim();
        if !trimmed.is_empty() {
            validate_models_endpoint(trimmed)?;
            return Ok(vec![trimmed.to_string()]);
        }
    }

    let trimmed = base_url.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return Err("Base URL is empty".to_string());
    }

    validate_models_endpoint(trimmed)?;
    let mut candidates: Vec<String> = Vec::new();

    if is_full_url {
        if let Some(idx) = trimmed.find("/v1/") {
            candidates.push(format!("{}/v1/models", &trimmed[..idx]));
        } else if let Some(idx) = trimmed.rfind('/') {
            let root = &trimmed[..idx];
            if root.contains("://") && root.len() > root.find("://").unwrap() + 3 {
                candidates.push(format!("{root}/v1/models"));
            }
        }
        if candidates.is_empty() {
            return Err("Cannot derive models endpoint from full URL".to_string());
        }
        return Ok(candidates);
    }

    let primary = if trimmed.ends_with("/v1") {
        format!("{trimmed}/models")
    } else {
        format!("{trimmed}/v1/models")
    };
    candidates.push(primary);

    if let Some(stripped) = strip_compat_suffix(trimmed) {
        let root = stripped.trim_end_matches('/');
        if !root.is_empty() && root.contains("://") {
            candidates.push(format!("{root}/v1/models"));
            candidates.push(format!("{root}/models"));
        }
    }

    // 候选最多 3 条，线性去重即可，不值得上 HashSet。
    let mut unique: Vec<String> = Vec::with_capacity(candidates.len());
    for url in candidates {
        if !unique.iter().any(|u| u == &url) {
            unique.push(url);
        }
    }

    Ok(unique)
}

/// User-configured local endpoints remain supported. Reject embedded credentials,
/// query secrets and ambiguous URLs before attaching the provider credential.
pub(crate) fn validate_models_endpoint(raw: &str) -> Result<url::Url, String> {
    let url = url::Url::parse(raw).map_err(|_| "Invalid models endpoint")?;
    if !matches!(url.scheme(), "http" | "https")
        || url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err("Invalid models endpoint".into());
    }
    Ok(url)
}

/// 若 baseURL 以任一已知兼容子路径结尾，返回剥离后的剩余部分；否则 `None`。
///
/// 依赖 [`KNOWN_COMPAT_SUFFIXES`] 按长度降序排列，确保最长前缀优先命中
/// （否则 `/anthropic` 会提前匹配掉 `/api/anthropic` 的场景）。
fn strip_compat_suffix(base_url: &str) -> Option<&str> {
    for suffix in KNOWN_COMPAT_SUFFIXES {
        if base_url.ends_with(*suffix) {
            return Some(&base_url[..base_url.len() - suffix.len()]);
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_candidates_plain_root() {
        let c = build_models_url_candidates("https://api.siliconflow.cn", false, None).unwrap();
        assert_eq!(c, vec!["https://api.siliconflow.cn/v1/models"]);
    }

    #[test]
    fn test_candidates_trailing_slash() {
        let c = build_models_url_candidates("https://api.example.com/", false, None).unwrap();
        assert_eq!(c, vec!["https://api.example.com/v1/models"]);
    }

    #[test]
    fn test_candidates_with_v1() {
        let c = build_models_url_candidates("https://api.example.com/v1", false, None).unwrap();
        assert_eq!(c, vec!["https://api.example.com/v1/models"]);
    }

    #[test]
    fn test_candidates_full_url() {
        let c = build_models_url_candidates(
            "https://proxy.example.com/v1/chat/completions",
            true,
            None,
        )
        .unwrap();
        assert_eq!(c, vec!["https://proxy.example.com/v1/models"]);
    }

    #[test]
    fn test_candidates_empty() {
        assert!(build_models_url_candidates("", false, None).is_err());
    }

    #[test]
    fn test_candidates_override_returns_single() {
        let c = build_models_url_candidates(
            "https://api.deepseek.com/anthropic",
            false,
            Some("https://api.deepseek.com/models"),
        )
        .unwrap();
        assert_eq!(c, vec!["https://api.deepseek.com/models"]);
    }

    #[test]
    fn test_candidates_override_empty_falls_through() {
        let c =
            build_models_url_candidates("https://api.siliconflow.cn", false, Some("   ")).unwrap();
        assert_eq!(c, vec!["https://api.siliconflow.cn/v1/models"]);
    }

    #[test]
    fn test_candidates_deepseek_strip_anthropic() {
        let c =
            build_models_url_candidates("https://api.deepseek.com/anthropic", false, None).unwrap();
        assert_eq!(
            c,
            vec![
                "https://api.deepseek.com/anthropic/v1/models",
                "https://api.deepseek.com/v1/models",
                "https://api.deepseek.com/models",
            ]
        );
    }

    #[test]
    fn test_candidates_zhipu_strip_api_anthropic() {
        let c = build_models_url_candidates("https://open.bigmodel.cn/api/anthropic", false, None)
            .unwrap();
        assert_eq!(
            c,
            vec![
                "https://open.bigmodel.cn/api/anthropic/v1/models",
                "https://open.bigmodel.cn/v1/models",
                "https://open.bigmodel.cn/models",
            ]
        );
    }

    #[test]
    fn test_candidates_bailian_strip_apps_anthropic() {
        let c = build_models_url_candidates(
            "https://dashscope.aliyuncs.com/apps/anthropic",
            false,
            None,
        )
        .unwrap();
        assert_eq!(
            c,
            vec![
                "https://dashscope.aliyuncs.com/apps/anthropic/v1/models",
                "https://dashscope.aliyuncs.com/v1/models",
                "https://dashscope.aliyuncs.com/models",
            ]
        );
    }

    #[test]
    fn test_candidates_stepfun_strip_step_plan() {
        let c =
            build_models_url_candidates("https://api.stepfun.com/step_plan", false, None).unwrap();
        assert_eq!(
            c,
            vec![
                "https://api.stepfun.com/step_plan/v1/models",
                "https://api.stepfun.com/v1/models",
                "https://api.stepfun.com/models",
            ]
        );
    }

    #[test]
    fn test_candidates_doubao_strip_api_coding() {
        let c = build_models_url_candidates(
            "https://ark.cn-beijing.volces.com/api/coding",
            false,
            None,
        )
        .unwrap();
        assert_eq!(
            c,
            vec![
                "https://ark.cn-beijing.volces.com/api/coding/v1/models",
                "https://ark.cn-beijing.volces.com/v1/models",
                "https://ark.cn-beijing.volces.com/models",
            ]
        );
    }

    #[test]
    fn test_candidates_rightcode_strip_claude() {
        let c = build_models_url_candidates("https://www.right.codes/claude", false, None).unwrap();
        assert_eq!(
            c,
            vec![
                "https://www.right.codes/claude/v1/models",
                "https://www.right.codes/v1/models",
                "https://www.right.codes/models",
            ]
        );
    }

    #[test]
    fn test_candidates_longer_suffix_wins() {
        // baseURL 以 /api/anthropic 结尾时，应剥离整个 /api/anthropic，
        // 而不是只剥离 /anthropic（那样会得到残缺的 https://.../api 根）。
        let c = build_models_url_candidates("https://api.z.ai/api/anthropic", false, None).unwrap();
        assert_eq!(
            c,
            vec![
                "https://api.z.ai/api/anthropic/v1/models",
                "https://api.z.ai/v1/models",
                "https://api.z.ai/models",
            ]
        );
    }

    #[test]
    fn test_candidates_no_suffix_no_strip() {
        let c = build_models_url_candidates("https://openrouter.ai/api", false, None).unwrap();
        assert_eq!(c, vec!["https://openrouter.ai/api/v1/models"]);
    }

    #[test]
    fn test_candidates_deduplicate() {
        // 虚构 case：baseURL 就是 "scheme://host"，剥不出子路径，应只有一个候选。
        let c = build_models_url_candidates("https://host.example.com", false, None).unwrap();
        assert_eq!(c.len(), 1);
    }

    #[test]
    fn shared_decoder_preserves_models_api_aliases_without_endpoint_details() {
        let models = decode_models(
            br#"{"data":[
            {"id":"synthetic-gemini","supported_endpoint_types":["gemini generateContent"]},
            {"id":"synthetic-claude","supported_endpoint_types":["claude code"]},
            {"id":"synthetic-claude","supported_endpoint_types":["claude code"]},
            {"id":"synthetic-unknown"},
            {"id":" "}
        ]}"#,
        )
        .unwrap();
        assert_eq!(models.len(), 3);
        assert_eq!(models[0].id, "synthetic-claude");
        assert_eq!(models[0].supported_endpoint_types, ["claude code"]);
        assert_eq!(
            models[1].supported_endpoint_types,
            ["gemini generateContent"]
        );
        assert!(models.iter().all(|model| model.endpoints.is_none()));
        assert!(models[2].supported_endpoint_types.is_empty());
    }

    #[test]
    fn test_parse_response() {
        let json = r#"{"object":"list","data":[{"id":"gpt-4","object":"model","owned_by":"openai"},{"id":"claude-3-sonnet","object":"model","owned_by":"anthropic"}]}"#;
        let resp: ModelsResponse = serde_json::from_str(json).unwrap();
        let data = resp.data.unwrap();
        assert_eq!(data.len(), 2);
        assert_eq!(data[0].id, "gpt-4");
        assert_eq!(data[0].owned_by.as_deref(), Some("openai"));
        assert_eq!(data[1].id, "claude-3-sonnet");
    }

    #[test]
    fn test_parse_response_no_owned_by() {
        let json = r#"{"object":"list","data":[{"id":"my-model","object":"model"}]}"#;
        let resp: ModelsResponse = serde_json::from_str(json).unwrap();
        let data = resp.data.unwrap();
        assert_eq!(data[0].id, "my-model");
        assert!(data[0].owned_by.is_none());
    }

    #[test]
    fn test_parse_response_empty_data() {
        let json = r#"{"object":"list","data":[]}"#;
        let resp: ModelsResponse = serde_json::from_str(json).unwrap();
        assert!(resp.data.unwrap().is_empty());
    }
}

#[cfg(test)]
mod desktop_catalog_tests {
    use super::*;
    use axum::{
        extract::Query,
        http::HeaderMap,
        response::{IntoResponse, Response},
        routing::get,
        Json, Router,
    };
    use serde_json::json;
    use std::collections::HashMap;

    async fn serve(router: Router) -> (String, tokio::task::JoinHandle<()>) {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let task = tokio::spawn(async move {
            axum::serve(listener, router).await.unwrap();
        });
        (base, task)
    }
    #[tokio::test]
    async fn ordinary_catalog_errors_never_expose_credentials_or_follow_redirects() {
        use std::sync::{
            atomic::{AtomicUsize, Ordering},
            Arc,
        };
        let hits = Arc::new(AtomicUsize::new(0));
        let observed = hits.clone();
        let (sink, sink_task) = serve(Router::new().route(
            "/stolen",
            get(move || {
                observed.fetch_add(1, Ordering::SeqCst);
                async { "unexpected" }
            }),
        ))
        .await;
        for status in [
            StatusCode::FOUND,
            StatusCode::UNAUTHORIZED,
            StatusCode::INTERNAL_SERVER_ERROR,
            StatusCode::NOT_FOUND,
            StatusCode::METHOD_NOT_ALLOWED,
        ] {
            let destination = format!("{sink}/stolen");
            let (base, task) = serve(Router::new().route(
                "/v1/models",
                get(move |headers: HeaderMap| {
                    assert_eq!(headers["authorization"], "Bearer synthetic-audit-only");
                    let destination = destination.clone();
                    async move {
                        (
                            status,
                            [("location", destination)],
                            "authorization: Bearer synthetic-audit-only",
                        )
                    }
                }),
            ))
            .await;
            let error = fetch_models(&base, "synthetic-audit-only", false, None)
                .await
                .unwrap_err();
            assert!(!error.contains("synthetic-audit-only"));
            assert!(error.contains(&format!("HTTP {}", status.as_u16())));
            task.abort();
        }
        assert_eq!(hits.load(Ordering::SeqCst), 0);
        sink_task.abort();
    }

    #[tokio::test]
    async fn ordinary_catalog_bounds_success_and_preserves_fallback() {
        let (base, task) = serve(
            Router::new()
                .route(
                    "/anthropic/v1/models",
                    get(|| async { (StatusCode::NOT_FOUND, "synthetic-secret") }),
                )
                .route(
                    "/v1/models",
                    get(|| async { Json(json!({"data":[{"id":"synthetic-model"}]})) }),
                ),
        )
        .await;
        assert_eq!(
            fetch_models(&format!("{base}/anthropic"), "synthetic-key", false, None)
                .await
                .unwrap()[0]
                .id,
            "synthetic-model"
        );
        task.abort();
        let (base, task) = serve(Router::new().route(
            "/v1/models",
            get(|| async { "x".repeat(8 * 1024 * 1024 + 1) }),
        ))
        .await;
        assert_eq!(
            fetch_models(&base, "synthetic-key", false, None)
                .await
                .unwrap_err(),
            "Model list too large"
        );
        task.abort();
    }

    #[test]
    fn model_endpoints_reject_embedded_secrets_before_deriving_candidates() {
        for url in [
            "file:///tmp/models",
            "https://user:synthetic@example.test/v1",
            "https://example.test/v1?key=synthetic",
            "https://example.test/v1#synthetic",
        ] {
            assert!(build_models_url_candidates(url, false, None).is_err());
            assert!(build_models_url_candidates("https://example.test", false, Some(url)).is_err());
        }
        assert!(build_models_url_candidates("http://127.0.0.1:1234/v1", false, None).is_ok());
    }
    async fn catalog(Query(query): Query<HashMap<String, String>>, headers: HeaderMap) -> Response {
        assert_eq!(headers["authorization"], "Bearer synthetic-key");
        assert_eq!(headers["x-api-key"], "synthetic-key");
        if query.get("after_id").map(String::as_str) == Some("cursor-1") {
            Json(json!({"data":[{"id":"claude-b","created_at":"2026-01-01T00:00:00Z"}],"has_more":false})).into_response()
        } else {
            Json(json!({"data":[{"id":"claude-a","created":100},{"id":"claude-a","created":100}],"has_more":true,"last_id":"cursor-1"})).into_response()
        }
    }
    #[tokio::test]
    async fn desktop_catalog_reads_all_pages_and_normalizes_dates() {
        let (base, task) = serve(Router::new().route("/v1/models", get(catalog))).await;
        let models = fetch_desktop_models(&base, "synthetic-key").await.unwrap();
        assert_eq!(models.len(), 2);
        assert_eq!(models[0].created_at, Some(100));
        assert_eq!(models[1].created_at, Some(1767225600));
        task.abort();
    }
    #[tokio::test]
    async fn desktop_catalog_rejects_cursor_loops_and_never_returns_partial_results() {
        let (base, task) = serve(Router::new().route(
            "/v1/models",
            get(|| async {
                Json(json!({"data":[{"id":"claude-a"}],"has_more":true,"last_id":"same"}))
            }),
        ))
        .await;
        assert!(fetch_desktop_models(&base, "synthetic-key")
            .await
            .unwrap_err()
            .contains("Repeated"));
        task.abort();
    }
    #[tokio::test]
    async fn desktop_catalog_does_not_follow_redirects_or_echo_error_bodies() {
        for status in [StatusCode::FOUND, StatusCode::UNAUTHORIZED] {
            let (base, task) = serve(Router::new().route(
                "/v1/models",
                get(move || async move {
                    (
                        status,
                        [("location", "http://127.0.0.1:1/stolen")],
                        "synthetic-key",
                    )
                }),
            ))
            .await;
            let error = fetch_desktop_models(&base, "synthetic-key")
                .await
                .unwrap_err();
            assert_eq!(error, format!("HTTP {}", status.as_u16()));
            assert!(!error.contains("synthetic-key"));
            task.abort();
        }
    }
    #[test]
    fn desktop_catalog_metadata_round_trips_and_legacy_fields_remain_optional() {
        let old: crate::provider::ProviderMeta = serde_json::from_value(json!({})).unwrap();
        assert!(old.claude_desktop_model_catalog.is_empty());
        let value = json!({"claudeDesktopModelCatalog":[{"id":"claude-a","createdAt":100}]});
        let meta: crate::provider::ProviderMeta = serde_json::from_value(value).unwrap();
        assert_eq!(
            serde_json::to_value(meta).unwrap()["claudeDesktopModelCatalog"][0]["createdAt"],
            100
        );
        assert_eq!(model_timestamp(Some(&json!(0))), None);
        assert_eq!(model_timestamp(Some(&json!("unknown"))), None);
    }
}
