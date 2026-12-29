use super::*;
use axum::{
    body::Bytes,
    http::{HeaderMap, Uri},
    response::{IntoResponse, Response},
    Router,
};
use std::sync::Arc;

async fn server() -> (String, tokio::task::JoinHandle<()>) {
    async fn endpoint(uri: Uri, headers: HeaderMap, bytes: Bytes) -> Response {
        assert_eq!(headers["authorization"], "Bearer sk-synthetic-manual");
        assert!(!headers.contains_key("new-api-user"));
        match uri.path() {
            "/range" => {
                assert_eq!(headers["range"], "bytes=0-3");
                (axum::http::StatusCode::PARTIAL_CONTENT,
                    [("content-type", "video/mp4"), ("content-range", "bytes 0-3/8"), ("etag", "synthetic")], "ABCD").into_response()
            }
            "/redirect" => (axum::http::StatusCode::FOUND, [("location", "/must-not-follow")]).into_response(),
            "/error" => (axum::http::StatusCode::UNAUTHORIZED, "sk-synthetic-manual").into_response(),
            "/wait" => {
                std::future::pending::<()>().await;
                unreachable!()
            }
            "/must-not-follow" => panic!("redirect was followed"),
            _ => (
                [
                    ("content-type", "application/octet-stream"),
                    ("x-request-id", "synthetic-request"),
                ],
                bytes,
            )
                .into_response(),
        }
    }
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let task = tokio::spawn(async move {
        axum::serve(listener, Router::new().fallback(endpoint))
            .await
            .unwrap()
    });
    (url, task)
}
fn request(url: &str) -> ManualRequest {
    ManualRequest {
        request_id: uuid::Uuid::new_v4().to_string(),
        url: url.into(),
        method: "POST".into(),
        headers: BTreeMap::from([("authorization".into(), "Bearer sk-synthetic-manual".into())]),
        body: Some(STANDARD.encode([0, 1, 255, 128])),
        follow_media_redirects: false,
    }
}

#[tokio::test]
async fn native_binary_request_stream_and_error_redaction() {
    let (url, server) = server().await;
    for (path, status) in [("/echo", 200), ("/error", 401)] {
        let chunks = Mutex::new(Vec::new());
        execute(request(&format!("{url}{path}")), |c| {
            chunks.lock().unwrap().push(c);
            Ok(())
        })
        .await
        .unwrap();
        let chunks = chunks.lock().unwrap();
        assert!(matches!(chunks.first(), Some(CreativeChunk::Ready)));
        assert!(matches!(chunks.get(1), Some(CreativeChunk::Sending)));
        assert!(chunks
            .iter()
            .any(|c| matches!(c, CreativeChunk::Start {status: s, ..} if *s == status)));
        assert!(matches!(chunks.last(), Some(CreativeChunk::End)));
        let bytes: Vec<_> = chunks
            .iter()
            .flat_map(|c| match c {
                CreativeChunk::Data { data } => STANDARD.decode(data).unwrap(),
                _ => vec![],
            })
            .collect();
        if status == 200 {
            assert_eq!(bytes, [0, 1, 255, 128]);
        } else {
            assert!(!String::from_utf8(bytes).unwrap().contains("sk-synthetic"));
        }
    }
    server.abort();
}

#[tokio::test]
async fn native_redirect_is_never_followed_and_cancel_releases_pending_request() {
    let (url, server) = server().await;
    assert_eq!(
        execute(request(&format!("{url}/redirect")), |_| Ok(()))
            .await
            .unwrap_err(),
        "creative_redirect_rejected"
    );
    let req = request(&format!("{url}/wait"));
    let id = req.request_id.clone();
    let ready = Arc::new(tokio::sync::Notify::new());
    let notify = ready.clone();
    let task = tokio::spawn(async move {
        execute(req, |c| {
            if matches!(c, CreativeChunk::Ready) {
                notify.notify_one();
            }
            Ok(())
        })
        .await
    });
    ready.notified().await;
    creative_manual_cancel(id.clone());
    assert_eq!(
        tokio::time::timeout(Duration::from_secs(2), task)
            .await
            .unwrap()
            .unwrap()
            .unwrap_err(),
        "creative_cancelled_outcome_unknown"
    );
    assert!(!PENDING.lock().unwrap().contains_key(&id));
    server.abort();
}

#[test]
fn rejects_local_files_credentials_references_and_header_injection() {
    let client = reqwest::Client::new();
    for url in [
        "file:///etc/passwd",
        "https://user:pass@example.invalid/",
        "https://example.invalid/?key=tuzi-account%3Asecret",
        "https://example.invalid/#fragment",
    ] {
        assert!(prepare(&request(url), &client).is_err());
    }
    for (name, value) in [
        ("authorization", "Bearer tuzi-account:ref"),
        ("host", "other.invalid"),
        ("x-api-key", "secret\r\nInjected: yes"),
    ] {
        let mut req = request("http://127.0.0.1/v1/models");
        req.headers.insert(name.into(), value.into());
        assert!(prepare(&req, &client).is_err());
    }
}


#[test]
fn ordered_failure_delivery_preserves_native_error_contract() {
    let seen = Mutex::new(Vec::new());
    deliver_creative_result(Err("creative_stream_interrupted".into()), |chunk| {
        seen.lock().unwrap().push(chunk);
        Ok(())
    }).unwrap();
    assert!(matches!(seen.lock().unwrap().first(), Some(CreativeChunk::Error {code}) if code == "creative_stream_interrupted"));
    assert_eq!(deliver_creative_result(Err("creative_outcome_unknown".into()), |_| Err("consumer_closed".into())), Err("consumer_closed".into()));
}

#[tokio::test]
async fn connection_failure_is_distinct_from_unknown_response() {
    let listener=tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url=format!("http://{}",listener.local_addr().unwrap());
    drop(listener);
    assert_eq!(execute(request(&url), |_| Ok(())).await.unwrap_err(), "creative_connection_failed");
}

#[test]
fn media_redirect_opt_in_requires_credential_free_bodyless_get() {
    let client = reqwest::Client::new();
    let mut req = request("https://cdn.example.invalid/image?sig=a+b%2F&expires=123");
    req.follow_media_redirects = true;
    assert!(prepare(&req, &client).is_err());
    req.method = "GET".into(); req.body = None;
    assert!(prepare(&req, &client).is_err());
    req.headers.clear();
    req.headers.insert("Accept".into(), "image/*".into());
    assert_eq!(prepare(&req, &client).unwrap().build().unwrap().url().as_str(), req.url);
    for header in ["authorization", "x-api-key", "cookie", "x-request-id"] {
        req.headers.insert(header.into(), "synthetic".into());
        assert!(prepare(&req, &client).is_err());
        req.headers.remove(header);
    }
    // Existing callers without the new opt-in retain the no-redirect contract.
    let legacy = serde_json::json!({"requestId": uuid::Uuid::new_v4().to_string(), "url":"https://example.invalid", "method":"GET", "headers":{}, "body":null});
    assert!(!serde_json::from_value::<ManualRequest>(legacy).unwrap().follow_media_redirects);
}

#[tokio::test]
async fn media_get_follows_cdn_redirects_without_credentials_and_bounds_loops() {
    async fn endpoint(uri: Uri, headers: HeaderMap) -> Response {
        for key in ["authorization", "x-api-key", "cookie", "referer"] { assert!(!headers.contains_key(key)); }
        match uri.path() {
            "/start" => (axum::http::StatusCode::FOUND, [("location", "/image?sig=a+b%2F")]).into_response(),
            "/loop" => (axum::http::StatusCode::TEMPORARY_REDIRECT, [("location", "/loop")]).into_response(),
            "/unsafe" => (axum::http::StatusCode::FOUND, [("location", "http://user:pass@example.invalid/image")]).into_response(),
            _ => {
                assert_eq!(uri.query(), Some("sig=a+b%2F"));
                ([("content-type", "application/octet-stream")], vec![137_u8,80,78,71,13,10,26,10]).into_response()
            }
        }
    }
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let server = tokio::spawn(async move { axum::serve(listener, Router::new().fallback(endpoint)).await.unwrap() });
    for path in ["/start", "/loop", "/unsafe"] {
        let mut req = request(&format!("{base}{path}"));
        req.method = "GET".into(); req.body = None; req.headers = BTreeMap::from([("accept".into(), "image/*".into())]);
        req.follow_media_redirects = true;
        let chunks = Mutex::new(Vec::new());
        let result = execute(req, |c| { chunks.lock().unwrap().push(c); Ok(()) }).await;
        if path == "/start" {
            result.unwrap();
            let bytes: Vec<_> = chunks.lock().unwrap().iter().flat_map(|c| match c { CreativeChunk::Data { data } => STANDARD.decode(data).unwrap(), _ => vec![] }).collect();
            assert_eq!(bytes, [137,80,78,71,13,10,26,10]);
        } else { assert_eq!(result.unwrap_err(), "creative_redirect_rejected"); }
    }
    server.abort();
}

#[test]
fn native_manual_request_uses_desktop_attribution_and_preserves_body() {
    let input = request("https://api.tu-zi.com/v1/images/generations?ch=1&%63h=2&sig=a+b%2F");
    let output = prepare(&input, &reqwest::Client::new()).unwrap().build().unwrap();
    assert_eq!(output.url().query().unwrap(), format!("sig=a+b%2F&ch={}",crate::creative_attribution::channel()));
    assert_eq!(output.body().unwrap().as_bytes().unwrap(), [0,1,255,128]);
    assert_eq!(output.headers()["authorization"], "Bearer sk-synthetic-manual");
}

#[tokio::test]
async fn native_video_range_request_retains_response_headers() {
    let (url, server) = server().await;
    let mut req = request(&format!("{url}/range"));
    req.method = "GET".into(); req.body = None;
    req.headers.insert("Range".into(), "bytes=0-3".into());
    let chunks = Mutex::new(Vec::new());
    execute(req, |c| { chunks.lock().unwrap().push(c); Ok(()) }).await.unwrap();
    assert!(chunks.lock().unwrap().iter().any(|c| matches!(c,
        CreativeChunk::Start { status: 206, headers, .. }
        if headers.get("content-range").map(String::as_str) == Some("bytes 0-3/8")
        && headers.get("etag").map(String::as_str) == Some("synthetic"))));
    server.abort();
}

#[test]
fn large_response_allowance_is_only_for_exact_non_streaming_banana3() {
    for (path, method, expected) in [
        ("/v1beta/models/gemini-nano-banana-3:generateContent", "POST", 256),
        ("/proxy/v1beta/models/gemini-nano-banana-3:generateContent?trace=1", "POST", 256),
        ("/v1beta/models/gemini-nano-banana-3:streamGenerateContent", "POST", 64),
        ("/v1beta/models/gemini-nano-banana-3-preview:generateContent", "POST", 64),
        ("/v1beta/models/gemini-nano-banana-3:generateContent", "GET", 64),
        ("/v1/images/generations", "POST", 64),
    ] {
        let mut req = request(&format!("https://synthetic.invalid{path}"));
        req.method = method.into();
        assert_eq!(success_response_limit(&req), expected * 1024 * 1024);
    }
}

#[tokio::test]
async fn large_banana_response_streams_beyond_64_mib_but_other_models_stop() {
    async fn endpoint() -> Response {
        // No content length: exercise cumulative stream accounting as well.
        let chunks = futures::stream::iter((0..65).map(|_| Ok::<_, std::io::Error>(vec![42u8; 1024 * 1024])));
        axum::body::Body::from_stream(chunks).into_response()
    }
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let server = tokio::spawn(async move { axum::serve(listener, Router::new().fallback(endpoint)).await.unwrap() });
    for (model, allowed) in [("gemini-nano-banana-3", true), ("gemini-nano-banana-2.1", false)] {
        let total = Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let measured = total.clone();
        let result = execute(request(&format!("{base}/v1beta/models/{model}:generateContent")), move |chunk| {
            if let CreativeChunk::Data { data } = chunk { measured.fetch_add(STANDARD.decode(data).unwrap().len(), std::sync::atomic::Ordering::Relaxed); }
            Ok(())
        }).await;
        let total = total.load(std::sync::atomic::Ordering::Relaxed);
        if allowed { result.unwrap(); assert_eq!(total, 65 * 1024 * 1024); }
        else { assert_eq!(result.unwrap_err(), "response_too_large"); assert!(total <= 64 * 1024 * 1024); }
    }
    server.abort();
}
