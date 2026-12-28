//! Manual creative providers use native HTTP without WebView CORS. This module
//! has no access to the account store and never follows credentialed redirects.
use crate::tuzi_account::creative::{CreativeChunk, creative_send_error, deliver_creative_result};
use base64::{engine::general_purpose::STANDARD, Engine};
use futures::StreamExt;
use serde::Deserialize;
use std::{
    collections::BTreeMap,
    sync::{LazyLock, Mutex},
    time::Duration,
};

const MAX_BYTES: usize = 64 * 1024 * 1024;
// The URL is already validated by prepare. Keep request and error limits unchanged.
fn success_response_limit(request: &ManualRequest) -> usize {
    let large_image = request.method == "POST"
        && reqwest::Url::parse(&request.url).is_ok_and(|url| {
            url.path().ends_with("/v1beta/models/gemini-nano-banana-3:generateContent")
        });
    if large_image { 256 * 1024 * 1024 } else { MAX_BYTES }
}

static PENDING: LazyLock<Mutex<BTreeMap<String, tokio::sync::watch::Sender<bool>>>> =
    LazyLock::new(|| Mutex::new(BTreeMap::new()));

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ManualRequest {
    request_id: String,
    url: String,
    method: String,
    headers: BTreeMap<String, String>,
    body: Option<String>,
    #[serde(default)]
    follow_media_redirects: bool,
}

fn prepare(
    request: &ManualRequest,
    client: &reqwest::Client,
) -> Result<reqwest::RequestBuilder, String> {
    if uuid::Uuid::parse_str(&request.request_id).is_err() {
        return Err("invalid_request_id".into());
    }
    let url = reqwest::Url::parse(&request.url).map_err(|_| "invalid_url")?;
    if !matches!(url.scheme(), "http" | "https")
        || url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.fragment().is_some()
        || url.as_str().contains("tuzi-account:")
        || url.query_pairs().any(|(_, v)| v.contains("tuzi-account:"))
    {
        return Err("invalid_url".into());
    }
    if !matches!(
        request.method.as_str(),
        "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD"
    ) {
        return Err("invalid_method".into());
    }
    if request.headers.len() > 64 {
        return Err("invalid_headers".into());
    }
    if request.follow_media_redirects
        && (request.method != "GET" || request.body.is_some()
            || request.headers.keys().any(|name| !name.eq_ignore_ascii_case("accept")))
    {
        return Err("invalid_media_request".into());
    }
    let mut builder = client.request(
        reqwest::Method::from_bytes(request.method.as_bytes()).map_err(|_| "invalid_method")?,
        if request.follow_media_redirects { url } else { crate::creative_attribution::apply(url, false) },
    );
    for (name, value) in &request.headers {
        let lower = name.to_ascii_lowercase();
        if matches!(
            lower.as_str(),
            "host"
                | "cookie"
                | "cookie2"
                | "origin"
                | "referer"
                | "content-length"
                | "connection"
                | "transfer-encoding"
                | "upgrade"
                | "trailer"
        ) || lower.starts_with("sec-")
            || lower.starts_with("proxy-")
            || value.contains("tuzi-account:")
            || value.len() > 16384
        {
            return Err("invalid_headers".into());
        }
        let name = reqwest::header::HeaderName::from_bytes(name.as_bytes())
            .map_err(|_| "invalid_headers")?;
        let value = reqwest::header::HeaderValue::from_str(value).map_err(|_| "invalid_headers")?;
        builder = builder.header(name, value);
    }
    if let Some(encoded) = &request.body {
        if matches!(request.method.as_str(), "GET" | "HEAD") {
            return Err("invalid_body".into());
        }
        if encoded.len() > (MAX_BYTES + 2) / 3 * 4 {
            return Err("body_too_large".into());
        }
        let bytes = STANDARD.decode(encoded).map_err(|_| "invalid_body")?;
        if bytes.len() > MAX_BYTES {
            return Err("body_too_large".into());
        }
        builder = builder.body(bytes);
    }
    Ok(builder)
}

async fn execute(
    request: ManualRequest,
    send: impl Fn(CreativeChunk) -> Result<(), String>,
) -> Result<(), String> {
    let client = reqwest::Client::builder()
        .no_proxy()
        .redirect(if request.follow_media_redirects {
            reqwest::redirect::Policy::custom(|attempt| {
                let url = attempt.url();
                if attempt.previous().len() > 5
                    || !matches!(url.scheme(), "http" | "https")
                    || !url.username().is_empty() || url.password().is_some()
                    || url.fragment().is_some()
                    || url.as_str().contains("tuzi-account:")
                    || url.query_pairs().any(|(_, value)| value.contains("tuzi-account:"))
                    || (url.scheme() == "http" && attempt.previous().iter().any(|u| u.scheme() == "https"))
                {
                    attempt.error("creative_redirect_rejected")
                } else { attempt.follow() }
            })
        } else { reqwest::redirect::Policy::none() })
        .referer(false)
        .connect_timeout(Duration::from_secs(20))
        .timeout(Duration::from_secs(600))
        .build()
        .map_err(|_| "http_unavailable")?;
    let builder = prepare(&request, &client)?;
    let response_limit = success_response_limit(&request);
    let (cancel, mut cancelled) = tokio::sync::watch::channel(false);
    {
        let mut pending = PENDING.lock().unwrap();
        if pending.len() >= 128 || pending.contains_key(&request.request_id) {
            return Err("duplicate_request".into());
        }
        pending.insert(request.request_id.clone(), cancel);
    }
    let operation = async {
        send(CreativeChunk::Ready)?;
        send(CreativeChunk::Sending)?;
        let response = builder
            .send()
            .await
            .map_err(|error| if error.is_redirect() { "creative_redirect_rejected".into() } else { creative_send_error(&error) })?;
        if response.status().is_redirection() {
            return Err("creative_redirect_rejected".into());
        }
        let status = response.status();
        // Error pages can echo provider keys; expose only the HTTP status.
        if !status.is_success() {
            send(CreativeChunk::Start {
                status: status.as_u16(),
                content_type: "application/json".into(),
                headers: BTreeMap::new(),
            })?;
            send(CreativeChunk::Data { data: STANDARD.encode(serde_json::json!({"error":{"message":format!("模型服务请求失败（HTTP {}）",status.as_u16())}}).to_string()) })?;
        } else {
            if response
                .content_length()
                .is_some_and(|n| n > response_limit as u64)
            {
                return Err("response_too_large".into());
            }
            let content_type = response
                .headers()
                .get("content-type")
                .and_then(|v| v.to_str().ok())
                .unwrap_or("application/octet-stream")
                .to_owned();
            let headers = ["x-request-id", "x-oneapi-request-id", "retry-after", "content-range", "etag"]
                .iter()
                .filter_map(|name| {
                    response
                        .headers()
                        .get(*name)
                        .and_then(|v| v.to_str().ok())
                        .map(|v| (name.to_string(), v.to_string()))
                })
                .collect();
            send(CreativeChunk::Start {
                status: status.as_u16(),
                content_type,
                headers,
            })?;
            let mut stream = response.bytes_stream();
            let mut total = 0usize;
            while let Some(chunk) = stream.next().await {
                let bytes = chunk.map_err(|_| "creative_stream_interrupted")?;
                total += bytes.len();
                if total > response_limit {
                    return Err("response_too_large".into());
                }
                send(CreativeChunk::Data {
                    data: STANDARD.encode(bytes),
                })?;
            }
        }
        send(CreativeChunk::End)
    };
    let result = tokio::select! {
        biased;
        _ = cancelled.changed() => Err("creative_cancelled_outcome_unknown".into()),
        result = operation => result,
    };
    PENDING.lock().unwrap().remove(&request.request_id);
    result
}

#[tauri::command]
pub async fn creative_manual_request(
    request: ManualRequest,
    on_chunk: tauri::ipc::Channel<CreativeChunk>,
) -> Result<(), String> {
    let result = execute(request, |chunk| {
        on_chunk.send(chunk).map_err(|_| "consumer_closed".into())
    }).await;
    deliver_creative_result(result, |chunk| on_chunk.send(chunk).map_err(|_| "consumer_closed".into()))
}

#[tauri::command]
pub fn creative_manual_cancel(request_id: String) {
    if let Some(cancel) = PENDING.lock().unwrap().get(&request_id) {
        let _ = cancel.send(true);
    }
}

#[cfg(test)]
mod tests;

/// The frontend saves boards first; refuse installation while native requests remain.
#[tauri::command]
pub fn check_update_ready(
    service: tauri::State<'_, std::sync::Arc<crate::tuzi_account::AccountService>>,
) -> Result<(), String> {
    if !PENDING.lock().unwrap().is_empty() || service.has_pending_requests() {
        return Err("仍有请求正在处理，请稍后重试更新。".into());
    }
    #[cfg(feature = "claude-local-poc")]
    {
        crate::claude_local_integration::ensure_idle()?;
        Err("P0 实验构建不支持自动安装更新，请使用独立正式版完成更新。".into())
    }
    #[cfg(not(feature = "claude-local-poc"))]
    {
        #[cfg(feature = "claude-desktop-local")]
        crate::claude_local_integration::begin_update()?;
        Ok(())
    }
}

/// Release the launch reservation if the updater returns to the running app.
#[tauri::command]
pub fn release_update_reservation() {
    #[cfg(feature = "claude-desktop-local")]
    crate::claude_local_integration::release_update();
}
