//! HTTP代理服务器
//!
//! 基于Axum的HTTP服务器，处理代理请求
//!
//! Uses a manual hyper HTTP/1.1 accept loop with `preserve_header_case(true)` so
//! that the original header-name casing from the CLI client is captured in a
//! `HeaderCaseMap` extension.  This map is later forwarded to the upstream via
//! the hyper-based HTTP client, producing wire-level header casing identical to
//! a direct (non-proxied) CLI request.

use super::{
    failover_switch::FailoverSwitchManager, handlers, log_codes::srv as log_srv,
    provider_router::ProviderRouter, providers::gemini_shadow::GeminiShadowStore, types::*,
    ProxyError,
};
use crate::database::Database;
use axum::{
    extract::DefaultBodyLimit,
    routing::{get, post},
    Router,
};
use hyper_util::rt::TokioIo;
use std::net::SocketAddr;
use std::sync::Arc;
use tokio::sync::{oneshot, RwLock};
use tokio::task::JoinHandle;

/// 代理服务器状态（共享）
#[derive(Clone)]
pub struct ProxyState {
    pub client_auth: Arc<super::client_auth::ClientAuth>,
    #[cfg(feature = "claude-desktop-local")]
    pub local_session: Arc<super::local_session::LocalSession>,
    pub db: Arc<Database>,
    pub config: Arc<RwLock<ProxyConfig>>,
    pub status: Arc<RwLock<ProxyStatus>>,
    pub start_time: Arc<RwLock<Option<std::time::Instant>>>,
    /// 每个应用类型当前使用的 provider (app_type -> (provider_id, provider_name))
    pub current_providers: Arc<RwLock<std::collections::HashMap<String, (String, String)>>>,
    /// 共享的 ProviderRouter（持有熔断器状态，跨请求保持）
    pub provider_router: Arc<ProviderRouter>,
    /// Gemini Native shadow state，用于 thoughtSignature / tool call 回放
    pub gemini_shadow: Arc<GeminiShadowStore>,
    /// AppHandle，用于发射事件和更新托盘菜单
    pub app_handle: Option<tauri::AppHandle>,
    /// 故障转移切换管理器
    pub failover_manager: Arc<FailoverSwitchManager>,
    /// Per-process secret required by the local Codex Images API route.
    pub image_auth_token: Arc<str>,
}

/// 代理HTTP服务器
pub struct ProxyServer {
    config: ProxyConfig,
    state: ProxyState,
    shutdown_tx: Arc<RwLock<Option<oneshot::Sender<()>>>>,
    /// 服务器任务句柄，用于等待服务器实际关闭
    server_handle: Arc<RwLock<Option<JoinHandle<()>>>>,
}

impl ProxyServer {
    pub fn new(
        config: ProxyConfig,
        db: Arc<Database>,
        app_handle: Option<tauri::AppHandle>,
        image_auth_token: Arc<str>,
    ) -> Self {
        // 创建共享的 ProviderRouter（熔断器状态将跨所有请求保持）
        let provider_router = Arc::new(ProviderRouter::new(db.clone()));
        // 创建故障转移切换管理器
        let failover_manager = Arc::new(FailoverSwitchManager::new(db.clone()));

        let state = ProxyState {
            client_auth: Arc::default(),
            #[cfg(feature = "claude-desktop-local")]
            local_session: Arc::default(),
            db,
            config: Arc::new(RwLock::new(config.clone())),
            status: Arc::new(RwLock::new(ProxyStatus::default())),
            start_time: Arc::new(RwLock::new(None)),
            current_providers: Arc::new(RwLock::new(std::collections::HashMap::new())),
            provider_router,
            gemini_shadow: Arc::new(GeminiShadowStore::default()),
            app_handle,
            failover_manager,
            image_auth_token,
        };

        Self {
            config,
            state,
            shutdown_tx: Arc::new(RwLock::new(None)),
            server_handle: Arc::new(RwLock::new(None)),
        }
    }

    #[cfg(feature = "claude-desktop-local")]
    pub(crate) fn with_local_session(
        mut self,
        session: Arc<super::local_session::LocalSession>,
    ) -> Self {
        self.state.local_session = session;
        self
    }

    pub(crate) fn with_client_auth(mut self, auth: Arc<super::client_auth::ClientAuth>) -> Self {
        self.state.client_auth = auth;
        self
    }

    pub async fn start(&self) -> Result<ProxyServerInfo, ProxyError> {
        let listener = self.bind_listener().await?;
        self.start_with_listener(listener).await
    }

    /// Reserve the endpoint before any capability is published to tool files.
    pub(crate) async fn bind_listener(&self) -> Result<tokio::net::TcpListener, ProxyError> {
        // 检查是否已在运行
        if self.shutdown_tx.read().await.is_some() {
            return Err(ProxyError::AlreadyRunning);
        }

        let ip = super::client_auth::loopback_address(&self.config.listen_address)
            .map_err(ProxyError::BindFailed)?;
        let addr = SocketAddr::new(ip, self.config.listen_port);

        tokio::net::TcpListener::bind(&addr)
            .await
            .map_err(|e| ProxyError::BindFailed(e.to_string()))
    }

    /// Begin accepting only after the caller has rotated and projected credentials.
    pub(crate) async fn start_with_listener(
        &self,
        listener: tokio::net::TcpListener,
    ) -> Result<ProxyServerInfo, ProxyError> {
        if self.shutdown_tx.read().await.is_some() {
            return Err(ProxyError::AlreadyRunning);
        }
        let bound_addr = listener
            .local_addr()
            .map_err(|e| ProxyError::BindFailed(e.to_string()))?;
        let (shutdown_tx, shutdown_rx) = oneshot::channel();
        let app = self.build_router();

        log::info!("[{}] 代理服务器启动于 {bound_addr}", log_srv::STARTED);

        // 更新全局代理端口，用于系统代理检测
        crate::proxy::http_client::set_proxy_port(bound_addr.port());

        // 保存关闭句柄
        *self.shutdown_tx.write().await = Some(shutdown_tx);

        // 更新状态
        let mut status = self.state.status.write().await;
        status.running = true;
        status.address = self.config.listen_address.clone();
        status.port = bound_addr.port();
        drop(status);

        // 记录启动时间
        *self.state.start_time.write().await = Some(std::time::Instant::now());

        // 启动服务器 — 使用手动 hyper HTTP/1.1 accept loop
        // 开启 preserve_header_case 以捕获客户端请求头的原始大小写
        let state = self.state.clone();
        let handle = tokio::spawn(async move {
            let mut shutdown_rx = shutdown_rx;
            loop {
                tokio::select! {
                    result = listener.accept() => {
                        let (stream, remote_addr) = match result {
                            Ok(v) => v,
                            Err(e) => {
                                log::error!("[{SRV}] accept 失败: {e}", SRV = log_srv::ACCEPT_ERR);
                                tokio::time::sleep(std::time::Duration::from_millis(50)).await;
                                continue;
                            }
                        };

                        let app = app.clone();
                        tokio::spawn(async move {
                            // Peek raw TCP bytes to capture original header casing
                            // before hyper parses (and lowercases) the header names.
                            let original_cases = {
                                let mut peek_buf = vec![0u8; 8192];
                                match stream.peek(&mut peek_buf).await {
                                    Ok(n) => {
                                        let cases = super::hyper_client::OriginalHeaderCases::from_raw_bytes(&peek_buf[..n]);
                                        log::debug!(
                                            "[ProxyServer] Peeked {} bytes, captured {} header casings",
                                            n, cases.cases.len()
                                        );
                                        cases
                                    }
                                    Err(e) => {
                                        log::debug!("[ProxyServer] peek failed (non-fatal): {e}");
                                        super::hyper_client::OriginalHeaderCases::default()
                                    }
                                }
                            };

                            // service_fn 将 axum Router（tower::Service）桥接到 hyper
                            let service = hyper::service::service_fn(move |req: hyper::Request<hyper::body::Incoming>| {
                                let mut router = app.clone();
                                let cases = original_cases.clone();
                                async move {
                                    // 将 hyper::body::Incoming 转为 axum::body::Body，保留 extensions
                                    let (mut parts, body) = req.into_parts();

                                    // Insert our own header case map alongside hyper's internal one
                                    parts.extensions.insert(cases);
                                    // Images API carries a managed upstream credential. Its handler
                                    // verifies this TCP peer before accepting a request.
                                    parts.extensions.insert(remote_addr);

                                    let body = axum::body::Body::new(body);
                                    let axum_req = http::Request::from_parts(parts, body);
                                    <Router as tower::Service<http::Request<axum::body::Body>>>::call(&mut router, axum_req).await
                                }
                            });

                            if let Err(e) = hyper::server::conn::http1::Builder::new()
                                .preserve_header_case(true)
                                .serve_connection(TokioIo::new(stream), service)
                                .await
                            {
                                // Connection reset / broken pipe 等在代理场景下很常见，debug 级别
                                log::debug!("[{SRV}] connection error: {e}", SRV = log_srv::CONN_ERR);
                            }
                        });
                    }
                    _ = &mut shutdown_rx => {
                        break;
                    }
                }
            }

            // 服务器停止后更新状态
            state.status.write().await.running = false;
            *state.start_time.write().await = None;
        });

        // 保存服务器任务句柄
        *self.server_handle.write().await = Some(handle);

        Ok(ProxyServerInfo {
            address: self.config.listen_address.clone(),
            port: bound_addr.port(),
            started_at: chrono::Utc::now().to_rfc3339(),
        })
    }

    pub async fn stop(&self) -> Result<(), ProxyError> {
        // 1. 发送关闭信号
        if let Some(tx) = self.shutdown_tx.write().await.take() {
            let _ = tx.send(());
        } else {
            return Err(ProxyError::NotRunning);
        }

        // 2. 等待服务器任务结束（带 5 秒超时保护）
        if let Some(handle) = self.server_handle.write().await.take() {
            match tokio::time::timeout(std::time::Duration::from_secs(5), handle).await {
                Ok(Ok(())) => {
                    log::info!("[{}] 代理服务器已完全停止", log_srv::STOPPED);
                    Ok(())
                }
                Ok(Err(e)) => {
                    log::warn!("[{}] 代理服务器任务异常终止: {e}", log_srv::TASK_ERROR);
                    Err(ProxyError::StopFailed(e.to_string()))
                }
                Err(_) => {
                    log::warn!(
                        "[{}] 代理服务器停止超时（5秒），强制继续",
                        log_srv::STOP_TIMEOUT
                    );
                    Err(ProxyError::StopTimeout)
                }
            }
        } else {
            Ok(())
        }
    }

    pub async fn get_status(&self) -> ProxyStatus {
        let mut status = self.state.status.read().await.clone();

        // 计算运行时间
        if let Some(start) = *self.state.start_time.read().await {
            status.uptime_seconds = start.elapsed().as_secs();
        }

        // 从 current_providers HashMap 获取每个应用类型当前正在使用的 provider
        let current_providers = self.state.current_providers.read().await;
        status.active_targets = current_providers
            .iter()
            .map(|(app_type, (provider_id, provider_name))| ActiveTarget {
                app_type: app_type.clone(),
                provider_id: provider_id.clone(),
                provider_name: provider_name.clone(),
            })
            .collect();

        status
    }

    /// 更新某个应用类型当前“目标供应商”（用于 UI 展示 active_targets）
    ///
    /// 注意：这不代表该供应商一定已经处理过请求，而是用于“热切换/启用故障转移立即切 P1”
    /// 等场景下，让 UI 能立刻反映最新目标。
    pub async fn set_active_target(&self, app_type: &str, provider_id: &str, provider_name: &str) {
        let mut current_providers = self.state.current_providers.write().await;
        current_providers.insert(
            app_type.to_string(),
            (provider_id.to_string(), provider_name.to_string()),
        );
    }

    pub(crate) fn build_router(&self) -> Router {
        let router = Router::new();
        #[cfg(feature = "claude-desktop-local")]
        let router = router
            .route(
                "/claude-desktop-local/v1/models",
                get(handlers::handle_claude_local_models),
            )
            .route(
                "/claude-desktop-local/v1/messages",
                post(handlers::handle_claude_local_messages),
            );
        router
            // 健康检查
            .route("/health", get(handlers::health_check))
            .route("/status", get(handlers::get_status))
            .route("/v1/models", get(handlers::handle_aggregation_models))
            // Claude API (支持带前缀和不带前缀两种格式)
            .route("/v1/messages", post(handlers::handle_messages))
            .route("/claude/v1/messages", post(handlers::handle_messages))
            // Claude Desktop 3P 本地 gateway（独立 provider namespace）
            .route(
                "/claude-desktop/v1/models",
                get(handlers::handle_claude_desktop_models),
            )
            .route(
                "/claude-desktop/v1/messages",
                post(handlers::handle_claude_desktop_messages),
            )
            // OpenAI Chat Completions API (Codex CLI，支持带前缀和不带前缀)
            .route("/chat/completions", post(handlers::handle_chat_completions))
            .route(
                "/v1/chat/completions",
                post(handlers::handle_chat_completions),
            )
            .route(
                "/v1/v1/chat/completions",
                post(handlers::handle_chat_completions),
            )
            .route(
                "/codex/v1/chat/completions",
                post(handlers::handle_chat_completions),
            )
            // Codex built-in imagegen uses Images API, not Responses tools.
            .route("/images/generations", post(handlers::handle_codex_images))
            .route(
                "/v1/images/generations",
                post(handlers::handle_codex_images),
            )
            .route(
                "/v1/v1/images/generations",
                post(handlers::handle_codex_images),
            )
            .route(
                "/codex/v1/images/generations",
                post(handlers::handle_codex_images),
            )
            .route("/images/edits", post(handlers::handle_codex_images))
            .route("/v1/images/edits", post(handlers::handle_codex_images))
            .route("/v1/v1/images/edits", post(handlers::handle_codex_images))
            .route(
                "/codex/v1/images/edits",
                post(handlers::handle_codex_images),
            )
            // OpenAI Responses API (Codex CLI，支持带前缀和不带前缀)
            .route("/responses", post(handlers::handle_responses))
            .route("/v1/responses", post(handlers::handle_responses))
            .route("/v1/v1/responses", post(handlers::handle_responses))
            .route("/codex/v1/responses", post(handlers::handle_responses))
            // OpenAI Responses Compact API (Codex CLI 远程压缩，透传)
            .route(
                "/responses/compact",
                post(handlers::handle_responses_compact),
            )
            .route(
                "/v1/responses/compact",
                post(handlers::handle_responses_compact),
            )
            .route(
                "/v1/v1/responses/compact",
                post(handlers::handle_responses_compact),
            )
            .route(
                "/codex/v1/responses/compact",
                post(handlers::handle_responses_compact),
            )
            // Gemini API (支持带前缀和不带前缀)
            .route("/v1beta/*path", post(handlers::handle_gemini))
            .route("/gemini/v1beta/*path", post(handlers::handle_gemini))
            // 提高默认请求体大小限制（避免 413 Payload Too Large）
            .layer(DefaultBodyLimit::max(200 * 1024 * 1024))
            .route_layer(axum::middleware::from_fn_with_state(
                self.state.clone(),
                super::client_auth::guard,
            ))
            .with_state(self.state.clone())
    }

    /// 在不重启服务的情况下更新运行时配置
    pub async fn apply_runtime_config(&self, config: &ProxyConfig) {
        *self.state.config.write().await = config.clone();
    }

    /// 热更新熔断器配置
    ///
    /// 将新配置应用到所有已创建的熔断器实例
    pub async fn update_circuit_breaker_configs(
        &self,
        config: super::circuit_breaker::CircuitBreakerConfig,
    ) {
        self.state.provider_router.update_all_configs(config).await;
    }

    /// 重置指定 Provider 的熔断器
    pub async fn reset_provider_circuit_breaker(&self, provider_id: &str, app_type: &str) {
        self.state
            .provider_router
            .reset_provider_breaker(provider_id, app_type)
            .await;
    }
}

#[cfg(test)]
mod client_auth_tests {
    use super::*;
    use axum::{
        body::Body,
        http::{Request, StatusCode},
    };
    use tower::Service;

    fn fixture() -> (tempfile::TempDir, ProxyServer) {
        let dir = tempfile::tempdir().unwrap();
        let auth = Arc::new(super::super::client_auth::ClientAuth::isolated(
            dir.path().join("auth/credentials.json"),
        ));
        auth.load().unwrap();
        let server = ProxyServer::new(
            ProxyConfig::default(),
            Arc::new(Database::memory().unwrap()),
            None,
            Arc::from("SYNTHETIC_IMAGE_TOKEN"),
        )
        .with_client_auth(auth);
        (dir, server)
    }

    const POSTS: &[&str] = &[
        "/v1/messages",
        "/claude/v1/messages",
        "/chat/completions",
        "/v1/chat/completions",
        "/v1/v1/chat/completions",
        "/codex/v1/chat/completions",
        "/responses",
        "/v1/responses",
        "/v1/v1/responses",
        "/codex/v1/responses",
        "/responses/compact",
        "/v1/responses/compact",
        "/v1/v1/responses/compact",
        "/codex/v1/responses/compact",
        "/v1beta/models/synthetic:generateContent",
        "/gemini/v1beta/models/synthetic:streamGenerateContent",
        "/images/generations",
        "/v1/images/generations",
        "/v1/v1/images/generations",
        "/codex/v1/images/generations",
        "/images/edits",
        "/v1/images/edits",
        "/v1/v1/images/edits",
        "/codex/v1/images/edits",
        "/claude-desktop/v1/messages",
    ];

    #[tokio::test]
    async fn every_alias_rejects_missing_forged_and_legacy_credentials_before_body_or_routing() {
        let (_dir, server) = fixture();
        for (method, path) in POSTS.iter().map(|p| ("POST", *p)).chain([
            ("GET", "/status"),
            ("GET", "/health"),
            ("GET", "/v1/models"),
            ("GET", "/claude-desktop/v1/models"),
        ]) {
            for credential in [
                None,
                Some("Bearer PROXY_MANAGED"),
                Some("Bearer SYNTHETIC_FORGED"),
            ] {
                let mut builder = Request::builder()
                    .method(method)
                    .uri(path)
                    .extension("127.0.0.1:54321".parse::<SocketAddr>().unwrap());
                if let Some(value) = credential {
                    builder = builder.header("authorization", value);
                }
                // Malformed JSON must not reach body parsing or provider selection.
                let request = builder.body(Body::from("invalid-json")).unwrap();
                let response = server.build_router().call(request).await.unwrap();
                assert_eq!(
                    response.status(),
                    StatusCode::UNAUTHORIZED,
                    "{method} {path}"
                );
            }
        }
        assert_eq!(server.state.status.read().await.total_requests, 0);
        assert!(server.state.current_providers.read().await.is_empty());
    }

    #[tokio::test]
    async fn peer_browser_duplicate_and_wrong_scope_are_rejected_and_status_requires_auth() {
        let (_dir, server) = fixture();
        let token = server.state.client_auth.token("claude").unwrap();
        for (peer, header) in [
            (None, None),
            (Some("192.0.2.1:54321"), None),
            (Some("127.0.0.1:54321"), Some("origin")),
            (Some("127.0.0.1:54321"), Some("sec-fetch-site")),
        ] {
            let mut request = Request::builder()
                .uri("/status")
                .header("authorization", format!("Bearer {token}"));
            if let Some(peer) = peer {
                request = request.extension(peer.parse::<SocketAddr>().unwrap());
            }
            if let Some(header) = header {
                request = request.header(header, "synthetic");
            }
            assert_eq!(
                server
                    .build_router()
                    .call(request.body(Body::empty()).unwrap())
                    .await
                    .unwrap()
                    .status(),
                StatusCode::FORBIDDEN
            );
        }
        let request = Request::builder()
            .method("POST")
            .uri("/v1/responses")
            .extension("127.0.0.1:54321".parse::<SocketAddr>().unwrap())
            .header("authorization", format!("Bearer {token}"))
            .body(Body::from("{}"))
            .unwrap();
        assert_eq!(
            server.build_router().call(request).await.unwrap().status(),
            StatusCode::UNAUTHORIZED
        );
        for peer in ["127.0.0.1:54321", "[::1]:54321"] {
            let request = Request::builder()
                .uri("/status")
                .extension(peer.parse::<SocketAddr>().unwrap())
                .header("authorization", format!("Bearer {token}"))
                .body(Body::empty())
                .unwrap();
            assert_eq!(
                server.build_router().call(request).await.unwrap().status(),
                StatusCode::OK
            );
        }
        for query in [
            "?key=synthetic",
            "?api_key=synthetic",
            "?access_token=synthetic",
            "?%6bey=synthetic",
        ] {
            let request = Request::builder()
                .uri(format!("/status{query}"))
                .extension("127.0.0.1:54321".parse::<SocketAddr>().unwrap())
                .header("authorization", format!("Bearer {token}"))
                .body(Body::empty())
                .unwrap();
            assert_eq!(
                server.build_router().call(request).await.unwrap().status(),
                StatusCode::UNAUTHORIZED
            );
        }
        let request = Request::builder()
            .uri("/status")
            .extension("127.0.0.1:54321".parse::<SocketAddr>().unwrap())
            .header("authorization", format!("Bearer {token}"))
            .header("authorization", format!("Bearer {token}"))
            .body(Body::empty())
            .unwrap();
        assert_eq!(
            server.build_router().call(request).await.unwrap().status(),
            StatusCode::UNAUTHORIZED
        );
        server.state.client_auth.revoke(Some("claude")).unwrap();
        let request = Request::builder()
            .uri("/status")
            .extension("127.0.0.1:54321".parse::<SocketAddr>().unwrap())
            .header("authorization", format!("Bearer {token}"))
            .body(Body::empty())
            .unwrap();
        assert_eq!(
            server.build_router().call(request).await.unwrap().status(),
            StatusCode::UNAUTHORIZED
        );
    }

    #[tokio::test]
    async fn rejects_lan_bind_before_listening() {
        let (_dir, mut server) = fixture();
        for address in ["0.0.0.0", "::", "192.0.2.1"] {
            server.config.listen_address = address.into();
            server.config.listen_port = 0;
            assert!(matches!(
                server.start().await,
                Err(ProxyError::BindFailed(_))
            ));
        }
    }
}
