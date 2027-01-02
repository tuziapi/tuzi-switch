//! 代理服务业务逻辑层
//!
//! 提供代理服务器的启动、停止和配置管理

use crate::app_config::AppType;
use crate::config::{get_claude_settings_path, read_json_file};
use crate::database::Database;
use crate::provider::Provider;
use crate::proxy::client_auth::{self, is_local_credential, ClientAuth};
use crate::proxy::server::ProxyServer;
use crate::proxy::switch_lock::SwitchLockManager;
use crate::proxy::types::*;
use crate::services::provider::{
    build_effective_settings_with_common_config, migrate_legacy_codex_provider_for_switch,
    write_live_with_common_config,
};
use serde_json::{json, Value};
use std::str::FromStr;
use std::sync::Arc;
use tauri::Emitter;
use tokio::sync::RwLock;

/// 用于接管 Live 配置时的占位符（避免客户端提示缺少 key，同时不泄露真实 Token）
#[cfg(test)]
const PROXY_TOKEN_PLACEHOLDER: &str = "PROXY_MANAGED";

/// 代理接管模式下需要从 Claude Live 配置中移除的"模型覆盖"字段。
///
/// 原因：接管模式切换供应商时不会写回 Live 配置，如果保留这些字段，
/// Claude Code 会继续以旧模型名发起请求，导致新供应商不支持时失败。
const CLAUDE_MODEL_OVERRIDE_ENV_KEYS: [&str; 6] = [
    "ANTHROPIC_MODEL",
    "ANTHROPIC_REASONING_MODEL", // legacy: 已废弃，但旧配置可能残留
    "ANTHROPIC_DEFAULT_HAIKU_MODEL",
    "ANTHROPIC_DEFAULT_SONNET_MODEL",
    "ANTHROPIC_DEFAULT_OPUS_MODEL",
    // Legacy key (已废弃)：历史版本使用该字段区分 small/fast 模型
    "ANTHROPIC_SMALL_FAST_MODEL",
];

#[derive(Clone)]
pub struct ProxyService {
    #[cfg(feature = "claude-desktop-local")]
    pub(crate) local_session: Arc<crate::proxy::local_session::LocalSession>,
    lifecycle: Arc<tokio::sync::Mutex<()>>,
    db: Arc<Database>,
    server: Arc<RwLock<Option<ProxyServer>>>,
    image_auth_token: Arc<str>,
    client_auth: Arc<ClientAuth>,
    /// AppHandle，用于传递给 ProxyServer 以支持故障转移时的 UI 更新
    app_handle: Arc<RwLock<Option<tauri::AppHandle>>>,
    switch_locks: SwitchLockManager,
}

#[derive(Debug, Clone, Copy, Default)]
pub struct HotSwitchOutcome {
    pub logical_target_changed: bool,
}

impl ProxyService {
    pub fn new(db: Arc<Database>) -> Self {
        Self {
            #[cfg(feature = "claude-desktop-local")]
            local_session: Arc::default(),
            lifecycle: Arc::default(),
            db,
            server: Arc::new(RwLock::new(None)),
            image_auth_token: Arc::from(uuid::Uuid::new_v4().simple().to_string()),
            client_auth: Arc::default(),
            app_handle: Arc::new(RwLock::new(None)),
            switch_locks: SwitchLockManager::new(),
        }
    }

    /// 清理接管模式下 Claude Live 配置中的模型覆盖字段。
    ///
    /// 这可以避免"接管开启后切换供应商仍使用旧模型"的问题。
    /// 注意：此方法不会修改 Token/Base URL 的接管占位符，仅移除模型字段。
    pub fn cleanup_claude_model_overrides_in_live(&self) -> Result<(), String> {
        let mut config = self.read_claude_live()?;

        let Some(env) = config.get_mut("env").and_then(|v| v.as_object_mut()) else {
            return Ok(());
        };

        let mut changed = false;
        for key in CLAUDE_MODEL_OVERRIDE_ENV_KEYS {
            if env.remove(key).is_some() {
                changed = true;
            }
        }

        if changed {
            self.write_claude_live(&config)?;
        }

        Ok(())
    }

    fn apply_claude_takeover_fields(
        &self,
        config: &mut Value,
        proxy_url: &str,
    ) -> Result<(), String> {
        let token = self.client_auth.token("claude")?;
        if !config.is_object() {
            *config = json!({});
        }

        let root = config
            .as_object_mut()
            .expect("Claude config should be normalized to an object");
        let env = root.entry("env".to_string()).or_insert_with(|| json!({}));
        if !env.is_object() {
            *env = json!({});
        }

        let env = env
            .as_object_mut()
            .expect("Claude env should be normalized to an object");
        env.insert("ANTHROPIC_BASE_URL".to_string(), json!(proxy_url));

        for key in CLAUDE_MODEL_OVERRIDE_ENV_KEYS {
            env.remove(key);
        }

        let token_keys = [
            "ANTHROPIC_AUTH_TOKEN",
            "ANTHROPIC_API_KEY",
            "OPENROUTER_API_KEY",
            "OPENAI_API_KEY",
        ];

        let mut replaced_any = false;
        for key in token_keys {
            if env.contains_key(key) {
                env.insert(key.to_string(), json!(token));
                replaced_any = true;
            }
        }

        if !replaced_any {
            env.insert("ANTHROPIC_AUTH_TOKEN".to_string(), json!(token));
        }
        Ok(())
    }

    pub async fn sync_claude_live_from_provider_while_proxy_active(
        &self,
        provider: &Provider,
    ) -> Result<(), String> {
        let mut effective_settings = build_effective_settings_with_common_config(
            self.db.as_ref(),
            &AppType::Claude,
            provider,
        )
        .map_err(|e| format!("构建 claude 有效配置失败: {e}"))?;
        let (proxy_url, _) = self.build_proxy_urls().await?;

        self.apply_claude_takeover_fields(&mut effective_settings, &proxy_url)?;
        self.write_claude_live(&effective_settings)?;
        Ok(())
    }

    /// 设置 AppHandle（在应用初始化时调用）
    pub fn set_app_handle(&self, handle: tauri::AppHandle) {
        futures::executor::block_on(async {
            *self.app_handle.write().await = Some(handle);
        });
    }

    pub(crate) async fn lock_switch_for_app(
        &self,
        app_type: &str,
    ) -> tokio::sync::OwnedMutexGuard<()> {
        self.switch_locks.lock_for_app(app_type).await
    }

    pub(crate) fn has_app_handle(&self) -> bool {
        self.app_handle
            .try_read()
            .map(|handle| handle.is_some())
            .unwrap_or(false)
    }

    /// 启动代理服务器
    pub async fn start(&self) -> Result<ProxyServerInfo, String> {
        let _guard = self.lifecycle.lock().await;
        self.start_inner().await
    }

    async fn start_inner(&self) -> Result<ProxyServerInfo, String> {
        self.start_inner_with_takeover(false).await
    }

    async fn start_inner_with_takeover(
        &self,
        takeover_all: bool,
    ) -> Result<ProxyServerInfo, String> {
        let initial = self
            .db
            .get_proxy_config()
            .await
            .map_err(|e| e.to_string())?;
        client_auth::loopback_address(&initial.listen_address)?;
        self.client_auth.load()?;
        let mut global_config = self
            .db
            .get_global_proxy_config()
            .await
            .map_err(|e| e.to_string())?;
        // 2. 获取配置
        let config = self
            .db
            .get_proxy_config()
            .await
            .map_err(|e| format!("获取代理配置失败: {e}"))?;

        // 3. 若已在运行：确保持久化状态（如需要）并返回当前信息
        let running_status = match self.server.read().await.as_ref() {
            Some(server) => Some(server.get_status().await),
            None => None,
        };
        if let Some(status) = running_status {
            if takeover_all {
                self.takeover_all_inner().await?;
            }
            return Ok(ProxyServerInfo {
                address: status.address,
                port: status.port,
                // 无法精确取回首次启动时间，返回当前时间用于 UI 展示即可
                started_at: chrono::Utc::now().to_rfc3339(),
            });
        }

        // 4. 创建并启动服务器
        let app_handle = self.app_handle.read().await.clone();
        let server = ProxyServer::new(
            config.clone(),
            self.db.clone(),
            app_handle,
            self.image_auth_token.clone(),
        )
        .with_client_auth(self.client_auth.clone());
        #[cfg(feature = "claude-desktop-local")]
        let server = server.with_local_session(self.local_session.clone());
        let listener = server
            .bind_listener()
            .await
            .map_err(|e| format!("启动代理服务器失败: {e}"))?;
        // Every new listener owns its socket before fresh capabilities reach CLI files.
        self.client_auth.revoke(None)?;
        let projection = if takeover_all {
            // Preserve a real CLI key changed while the application was closed:
            // backup/sync must precede replacement by the new local capability.
            self.takeover_all_inner().await
        } else {
            self.refresh_takeover_configs().await
        };
        if let Err(error) = projection {
            let _ = self.client_auth.revoke(None);
            return Err(error);
        }
        let info = server
            .start_with_listener(listener)
            .await
            .map_err(|e| format!("启动代理服务器失败: {e}"))?;

        // Commit the global enabled flag only after migration and bind succeed.
        if !global_config.proxy_enabled {
            global_config.proxy_enabled = true;
            if let Err(error) = self.db.update_global_proxy_config(global_config).await {
                let _ = server.stop().await;
                return Err(format!("更新代理总开关失败: {error}"));
            }
        }
        // 5. 保存服务器实例
        *self.server.write().await = Some(server);

        log::info!("代理服务器已启动: {}:{}", info.address, info.port);
        Ok(info)
    }

    async fn refresh_takeover_configs(&self) -> Result<(), String> {
        for app in [AppType::Claude, AppType::Codex, AppType::Gemini] {
            let enabled = self
                .db
                .get_proxy_config_for_app(app.as_str())
                .await
                .map_err(|e| e.to_string())?
                .enabled;
            if enabled || self.detect_takeover_in_live_config_for_app(&app) {
                self.backup_live_config_strict(&app).await?;
                self.takeover_live_config_strict(&app).await?;
            }
        }
        Ok(())
    }

    /// 启动代理服务器（带 Live 配置接管）
    pub async fn start_with_takeover(&self) -> Result<ProxyServerInfo, String> {
        let _guard = self.lifecycle.lock().await;
        self.build_proxy_urls().await?;
        self.start_inner_with_takeover(true).await
    }

    async fn takeover_all_inner(&self) -> Result<(), String> {
        // 1. 备份各应用的 Live 配置
        self.backup_live_configs().await?;

        // 2. 同步 Live 配置中的 Token 到数据库（确保代理能读到最新的 Token）
        if let Err(e) = self.sync_live_to_providers().await {
            // 同步失败时尚未写入接管配置，但备份可能包含敏感信息，尽量清理
            if let Err(clean_err) = self.db.delete_all_live_backups().await {
                log::warn!("清理 Live 备份失败: {clean_err}");
            }
            return Err(e);
        }

        // 3. 在写入接管配置之前先落盘接管标志：
        //    这样即使在接管过程中断电/kill，下次启动也能检测到并自动恢复。
        if let Err(e) = self.db.set_live_takeover_active(true).await {
            if let Err(clean_err) = self.db.delete_all_live_backups().await {
                log::warn!("清理 Live 备份失败: {clean_err}");
            }
            return Err(format!("设置接管状态失败: {e}"));
        }

        // 4. 接管各应用的 Live 配置（写入代理地址，清空 Token）
        if let Err(e) = self.takeover_live_configs().await {
            // 接管失败（可能是部分写入），尝试恢复原始配置；若恢复失败则保留标志与备份，等待下次启动自动恢复。
            log::error!("接管 Live 配置失败，尝试恢复原始配置: {e}");
            match self.restore_live_configs().await {
                Ok(()) => {
                    let _ = self.db.set_live_takeover_active(false).await;
                    let _ = self.db.delete_all_live_backups().await;
                }
                Err(restore_err) => {
                    log::error!("恢复原始配置失败，将保留备份以便下次启动恢复: {restore_err}");
                }
            }
            return Err(e);
        }

        Ok(())
    }

    /// 获取各应用的接管状态（是否改写该应用的 Live 配置指向本地代理）
    pub async fn get_takeover_status(&self) -> Result<ProxyTakeoverStatus, String> {
        // 从 proxy_config.enabled 读取（优先），兼容旧的 live_backup 备份检测
        let claude_enabled = self
            .db
            .get_proxy_config_for_app("claude")
            .await
            .map(|c| c.enabled)
            .unwrap_or(false);
        let codex_enabled = self
            .db
            .get_proxy_config_for_app("codex")
            .await
            .map(|c| c.enabled)
            .unwrap_or(false);
        let gemini_enabled = self
            .db
            .get_proxy_config_for_app("gemini")
            .await
            .map(|c| c.enabled)
            .unwrap_or(false);
        // OpenCode and OpenClaw don't support proxy features, always return false
        let opencode_enabled = false;
        let openclaw_enabled = false;

        Ok(ProxyTakeoverStatus {
            claude: claude_enabled,
            codex: codex_enabled,
            gemini: gemini_enabled,
            opencode: opencode_enabled,
            openclaw: openclaw_enabled,
        })
    }

    /// 为指定应用开启/关闭 Live 接管
    ///
    /// - 开启：自动启动代理服务，仅接管当前 app 的 Live 配置
    /// - 关闭：仅恢复当前 app 的 Live 配置；若无其它接管，则自动停止代理服务
    pub async fn set_takeover_for_app(&self, app_type: &str, enabled: bool) -> Result<(), String> {
        let _guard = self.lifecycle.lock().await;
        let app = AppType::from_str(app_type).map_err(|e| format!("无效的应用类型: {e}"))?;
        let app_type_str = app.as_str();

        if enabled {
            // 1) 代理服务未运行则自动启动
            if !self.is_running().await {
                self.start_inner().await?;
            }

            // 2) 已接管则直接返回（幂等）；但如果缺少备份或占位符残留，需要重建接管
            let current_config = self
                .db
                .get_proxy_config_for_app(app_type_str)
                .await
                .map_err(|e| format!("获取 {app_type_str} 配置失败: {e}"))?;

            if current_config.enabled {
                let has_backup = match self.db.get_live_backup(app_type_str).await {
                    Ok(v) => v.is_some(),
                    Err(e) => {
                        log::warn!("读取 {app_type_str} 备份失败（将继续重建接管）: {e}");
                        false
                    }
                };
                let live_taken_over = self.detect_takeover_in_live_config_for_app(&app);

                if has_backup || live_taken_over {
                    self.takeover_live_config_strict(&app).await?;
                    return Ok(());
                }

                log::warn!(
                    "{app_type_str} 标记为已接管，但缺少备份或占位符，正在重新接管并补齐备份"
                );
            }

            // 3) 备份 Live 配置（严格：目标 app 不存在则报错）
            self.backup_live_config_strict(&app).await?;

            // 4) 同步 Live Token 到数据库（仅当前 app）
            if let Err(e) = self.sync_live_to_provider(&app).await {
                let _ = self.db.delete_live_backup(app_type_str).await;
                return Err(e);
            }

            // 5) 写入接管配置（仅当前 app）
            if let Err(e) = self.takeover_live_config_strict(&app).await {
                log::error!("{app_type_str} 接管 Live 配置失败，尝试恢复: {e}");
                match self.restore_live_config_for_app(&app).await {
                    Ok(()) => {
                        // 恢复成功才清理备份，避免失败场景下丢失唯一可回滚来源
                        let _ = self.db.delete_live_backup(app_type_str).await;
                    }
                    Err(restore_err) => {
                        log::error!(
                            "{app_type_str} 恢复 Live 配置失败，将保留备份以便下次启动恢复: {restore_err}"
                        );
                    }
                }
                return Err(e);
            }

            // 6) 设置 proxy_config.enabled = true
            let mut updated_config = self
                .db
                .get_proxy_config_for_app(app_type_str)
                .await
                .map_err(|e| format!("获取 {app_type_str} 配置失败: {e}"))?;
            updated_config.enabled = true;
            self.db
                .update_proxy_config_for_app(updated_config)
                .await
                .map_err(|e| format!("设置 {app_type_str} enabled 状态失败: {e}"))?;

            // 7) 兼容旧逻辑：写入 any-of 标志（失败不影响功能）
            let _ = self.db.set_live_takeover_active(true).await;

            // 8) Warn if the current provider is official (risk of account ban via proxy)
            if let Ok(Some(current_id)) =
                crate::settings::get_effective_current_provider(&self.db, &app)
            {
                if let Ok(Some(provider)) = self.db.get_provider_by_id(&current_id, app_type_str) {
                    if provider.category.as_deref() == Some("official") {
                        if let Some(handle) = self.app_handle.read().await.as_ref() {
                            let _ = handle.emit(
                                "proxy-official-warning",
                                serde_json::json!({
                                    "appType": app_type_str,
                                    "providerName": provider.name,
                                }),
                            );
                        }
                    }
                }
            }

            return Ok(());
        }

        // 关闭接管：检查 enabled 状态
        let current_config = self
            .db
            .get_proxy_config_for_app(app_type_str)
            .await
            .map_err(|e| format!("获取 {app_type_str} 配置失败: {e}"))?;

        if !current_config.enabled {
            return Ok(()); // 未接管，幂等返回
        }

        // Revoke before restoration; failures must not leave the old capability usable.
        self.client_auth.revoke(Some(app_type_str))?;
        // 1) 恢复 Live 配置
        self.restore_live_config_for_app_with_fallback(&app).await?;

        // 2) 删除该 app 的备份（避免长期存储敏感 Token）
        self.db
            .delete_live_backup(app_type_str)
            .await
            .map_err(|e| format!("删除 {app_type_str} Live 备份失败: {e}"))?;

        // 3) 设置 proxy_config.enabled = false
        let mut updated_config = self
            .db
            .get_proxy_config_for_app(app_type_str)
            .await
            .map_err(|e| format!("获取 {app_type_str} 配置失败: {e}"))?;
        updated_config.enabled = false;
        self.db
            .update_proxy_config_for_app(updated_config)
            .await
            .map_err(|e| format!("清除 {app_type_str} enabled 状态失败: {e}"))?;

        // 4) 清除该应用的健康状态（关闭代理时重置队列状态）
        self.db
            .clear_provider_health_for_app(app_type_str)
            .await
            .map_err(|e| format!("清除 {app_type_str} 健康状态失败: {e}"))?;

        // 5) 若无其它接管，更新旧标志，并停止代理服务
        // 检查是否还有其它 app 的 enabled = true
        let any_enabled = self
            .db
            .is_live_takeover_active()
            .await
            .map_err(|e| format!("检查接管状态失败: {e}"))?;

        if !any_enabled {
            let _ = self.db.set_live_takeover_active(false).await;

            if self.is_running().await && self.ensure_local_idle().is_ok() {
                // Keep the shared gateway alive while a Claude Desktop local session is bound.
                let _ = self.stop_inner().await;
            }
        }

        Ok(())
    }

    /// 同步 Live 配置中的 Token 到数据库
    ///
    /// 在清空 Live Token 之前调用，确保数据库中的 Provider 配置有最新的 Token。
    /// 这样代理才能从数据库读取到正确的认证信息。
    async fn sync_live_to_provider(&self, app_type: &AppType) -> Result<(), String> {
        let live_config = match app_type {
            AppType::Claude => self.read_claude_live()?,
            AppType::Codex => self.read_codex_live()?,
            AppType::Gemini => self.read_gemini_live()?,
            _ => return Err("该应用不支持代理功能".to_string()),
        };

        self.sync_live_config_to_provider(app_type, &live_config)
            .await
    }

    async fn sync_live_config_to_provider(
        &self,
        app_type: &AppType,
        live_config: &Value,
    ) -> Result<(), String> {
        match app_type {
            AppType::Claude => {
                let provider_id =
                    crate::settings::get_effective_current_provider(&self.db, &AppType::Claude)
                        .map_err(|e| format!("获取 Claude 当前供应商失败: {e}"))?;

                if let Some(provider_id) = provider_id {
                    if let Ok(Some(mut provider)) =
                        self.db.get_provider_by_id(&provider_id, "claude")
                    {
                        if let Some(env) = live_config.get("env").and_then(|v| v.as_object()) {
                            let token_pair = [
                                "ANTHROPIC_AUTH_TOKEN",
                                "ANTHROPIC_API_KEY",
                                "OPENROUTER_API_KEY",
                                "OPENAI_API_KEY",
                            ]
                            .into_iter()
                            .find_map(|key| {
                                env.get(key)
                                    .and_then(|v| v.as_str())
                                    .map(|s| (key, s.trim()))
                            })
                            .filter(|(_, token)| !token.is_empty() && !is_local_credential(token));

                            if let Some((token_key, token)) = token_pair {
                                let env_obj = provider
                                    .settings_config
                                    .get_mut("env")
                                    .and_then(|v| v.as_object_mut());

                                match env_obj {
                                    Some(obj) => {
                                        if token_key == "ANTHROPIC_AUTH_TOKEN"
                                            || token_key == "ANTHROPIC_API_KEY"
                                        {
                                            let mut updated = false;
                                            if obj.contains_key("ANTHROPIC_AUTH_TOKEN") {
                                                obj.insert(
                                                    "ANTHROPIC_AUTH_TOKEN".to_string(),
                                                    json!(token),
                                                );
                                                updated = true;
                                            }
                                            if obj.contains_key("ANTHROPIC_API_KEY") {
                                                obj.insert(
                                                    "ANTHROPIC_API_KEY".to_string(),
                                                    json!(token),
                                                );
                                                updated = true;
                                            }
                                            if !updated {
                                                obj.insert(token_key.to_string(), json!(token));
                                            }
                                        } else {
                                            obj.insert(token_key.to_string(), json!(token));
                                        }
                                    }
                                    None => {
                                        // 至少写入一份可用的 Token
                                        if provider.settings_config.is_null() {
                                            provider.settings_config = json!({});
                                        }

                                        if let Some(root) = provider.settings_config.as_object_mut()
                                        {
                                            root.insert(
                                                "env".to_string(),
                                                json!({ token_key: token }),
                                            );
                                        } else {
                                            log::warn!(
                                                "Claude provider settings_config 格式异常（非对象），跳过写入 Token (provider: {provider_id})"
                                            );
                                        }
                                    }
                                }

                                if let Err(e) = self.db.update_provider_settings_config(
                                    "claude",
                                    &provider_id,
                                    &provider.settings_config,
                                ) {
                                    log::warn!("同步 Claude Token 到数据库失败: {e}");
                                } else {
                                    log::info!(
                                        "已同步 Claude Token 到数据库 (provider: {provider_id})"
                                    );
                                }
                            }
                        }
                    }
                }
            }
            AppType::Codex => {
                let provider_id =
                    crate::settings::get_effective_current_provider(&self.db, &AppType::Codex)
                        .map_err(|e| format!("获取 Codex 当前供应商失败: {e}"))?;

                if let Some(provider_id) = provider_id {
                    if let Ok(Some(mut provider)) =
                        self.db.get_provider_by_id(&provider_id, "codex")
                    {
                        if let Some(token) = live_config
                            .get("auth")
                            .and_then(|v| v.get("OPENAI_API_KEY"))
                            .and_then(|v| v.as_str())
                            .map(|s| s.trim())
                            .filter(|s| !s.is_empty() && !is_local_credential(s))
                        {
                            if let Some(auth_obj) = provider
                                .settings_config
                                .get_mut("auth")
                                .and_then(|v| v.as_object_mut())
                            {
                                auth_obj.insert("OPENAI_API_KEY".to_string(), json!(token));
                            } else {
                                if provider.settings_config.is_null() {
                                    provider.settings_config = json!({});
                                }

                                if let Some(root) = provider.settings_config.as_object_mut() {
                                    root.insert(
                                        "auth".to_string(),
                                        json!({ "OPENAI_API_KEY": token }),
                                    );
                                } else {
                                    log::warn!(
                                        "Codex provider settings_config 格式异常（非对象），跳过写入 Token (provider: {provider_id})"
                                    );
                                }
                            }

                            if let Err(e) = self.db.update_provider_settings_config(
                                "codex",
                                &provider_id,
                                &provider.settings_config,
                            ) {
                                log::warn!("同步 Codex Token 到数据库失败: {e}");
                            } else {
                                log::info!("已同步 Codex Token 到数据库 (provider: {provider_id})");
                            }
                        }
                    }
                }
            }
            AppType::Gemini => {
                let provider_id =
                    crate::settings::get_effective_current_provider(&self.db, &AppType::Gemini)
                        .map_err(|e| format!("获取 Gemini 当前供应商失败: {e}"))?;

                if let Some(provider_id) = provider_id {
                    if let Ok(Some(mut provider)) =
                        self.db.get_provider_by_id(&provider_id, "gemini")
                    {
                        if let Some(token) = live_config
                            .get("env")
                            .and_then(|v| v.get("GEMINI_API_KEY"))
                            .and_then(|v| v.as_str())
                            .map(|s| s.trim())
                            .filter(|s| !s.is_empty() && !is_local_credential(s))
                        {
                            if let Some(env_obj) = provider
                                .settings_config
                                .get_mut("env")
                                .and_then(|v| v.as_object_mut())
                            {
                                env_obj.insert("GEMINI_API_KEY".to_string(), json!(token));
                            } else {
                                if provider.settings_config.is_null() {
                                    provider.settings_config = json!({});
                                }

                                if let Some(root) = provider.settings_config.as_object_mut() {
                                    root.insert(
                                        "env".to_string(),
                                        json!({ "GEMINI_API_KEY": token }),
                                    );
                                } else {
                                    log::warn!(
                                        "Gemini provider settings_config 格式异常（非对象），跳过写入 Token (provider: {provider_id})"
                                    );
                                }
                            }

                            if let Err(e) = self.db.update_provider_settings_config(
                                "gemini",
                                &provider_id,
                                &provider.settings_config,
                            ) {
                                log::warn!("同步 Gemini Token 到数据库失败: {e}");
                            } else {
                                log::info!(
                                    "已同步 Gemini Token 到数据库 (provider: {provider_id})"
                                );
                            }
                        }
                    }
                }
            }
            _ => {}
        }

        Ok(())
    }

    async fn sync_live_to_providers(&self) -> Result<(), String> {
        if let Ok(live_config) = self.read_claude_live() {
            self.sync_live_config_to_provider(&AppType::Claude, &live_config)
                .await?;
        }

        if let Ok(live_config) = self.read_codex_live() {
            self.sync_live_config_to_provider(&AppType::Codex, &live_config)
                .await?;
        }

        if let Ok(live_config) = self.read_gemini_live() {
            self.sync_live_config_to_provider(&AppType::Gemini, &live_config)
                .await?;
        }

        log::info!("Live 配置 Token 同步完成");
        Ok(())
    }

    /// 停止代理服务器
    pub async fn stop(&self) -> Result<(), String> {
        let _guard = self.lifecycle.lock().await;
        self.ensure_local_idle()?;
        self.stop_inner().await
    }

    fn ensure_local_idle(&self) -> Result<(), String> {
        #[cfg(feature = "claude-desktop-local")]
        if self.local_session.active() {
            return Err("请先退出 Claude 并停止兼容会话，再关闭或修改网关".into());
        }
        Ok(())
    }

    #[cfg(feature = "claude-desktop-local")]
    pub(crate) async fn bind_local(
        &self,
        provider: Provider,
    ) -> Result<(ProxyServerInfo, String), String> {
        let _guard = self.lifecycle.lock().await;
        self.ensure_local_idle()?;
        let config = self
            .db
            .get_proxy_config()
            .await
            .map_err(|e| e.to_string())?;
        if config.listen_address != "127.0.0.1" {
            return Err("兼容模式要求兔子网关仅监听 127.0.0.1".into());
        }
        let info = self.start_inner().await?;
        if info.address != "127.0.0.1" {
            return Err("正在运行的网关不是本机回环地址".into());
        }
        let token = self.local_session.bind(provider)?;
        Ok((info, token))
    }

    #[cfg(feature = "claude-desktop-local")]
    pub(crate) async fn release_local(&self) {
        let _guard = self.lifecycle.lock().await;
        self.local_session.clear();
    }

    async fn stop_inner(&self) -> Result<(), String> {
        if let Some(server) = self.server.write().await.take() {
            server
                .stop()
                .await
                .map_err(|e| format!("停止代理服务器失败: {e}"))?;

            // 停止时设置 proxy_enabled = false
            let mut global_config = self
                .db
                .get_global_proxy_config()
                .await
                .map_err(|e| format!("获取全局代理配置失败: {e}"))?;

            if global_config.proxy_enabled {
                global_config.proxy_enabled = false;
                if let Err(e) = self.db.update_global_proxy_config(global_config).await {
                    log::warn!("更新代理总开关失败: {e}");
                }
            }

            log::info!("代理服务器已停止");
            Ok(())
        } else {
            Err("代理服务器未运行".to_string())
        }
    }

    /// 停止代理服务器（恢复 Live 配置，用户手动关闭时使用）
    ///
    /// 会清除 settings 表中的代理状态，下次启动不会自动恢复。
    pub async fn stop_with_restore(&self) -> Result<(), String> {
        let _guard = self.lifecycle.lock().await;
        self.ensure_local_idle()?;
        // 1. 停止代理服务器（即使未运行也继续执行恢复逻辑）
        if let Err(e) = self.stop_inner().await {
            log::warn!("停止代理服务器失败（将继续恢复 Live 配置）: {e}");
        }

        self.client_auth.revoke(None)?;
        // 2. 恢复原始 Live 配置
        self.restore_live_configs().await?;

        // 3. 清除 proxy_config 表中的接管状态（兼容旧版）
        self.db
            .set_live_takeover_active(false)
            .await
            .map_err(|e| format!("清除接管状态失败: {e}"))?;

        // 4. 清除所有应用的 enabled 状态（用户手动关闭，不需要下次自动恢复）
        for app_type in ["claude", "codex", "gemini"] {
            if let Ok(mut config) = self.db.get_proxy_config_for_app(app_type).await {
                if config.enabled {
                    config.enabled = false;
                    if let Err(e) = self.db.update_proxy_config_for_app(config).await {
                        log::warn!("清除 {app_type} enabled 状态失败: {e}");
                    }
                }
            }
        }

        // 5. 删除备份
        self.db
            .delete_all_live_backups()
            .await
            .map_err(|e| format!("删除备份失败: {e}"))?;

        // 6. 重置健康状态（让健康徽章恢复为正常）
        self.db
            .clear_all_provider_health()
            .await
            .map_err(|e| format!("重置健康状态失败: {e}"))?;

        // 注意：不清除故障转移队列和开关状态，保留供下次开启代理时使用
        log::info!("代理已停止，Live 配置已恢复");
        Ok(())
    }

    /// 停止代理服务器（恢复 Live 配置，但保留 settings 表中的代理状态）
    ///
    /// 用于程序正常退出时，保留代理状态以便下次启动时自动恢复
    pub async fn stop_with_restore_keep_state(&self) -> Result<(), String> {
        let _guard = self.lifecycle.lock().await;
        self.ensure_local_idle()?;
        // 1. 停止代理服务器（即使未运行也继续执行恢复逻辑）
        if let Err(e) = self.stop_inner().await {
            log::warn!("停止代理服务器失败（将继续恢复 Live 配置）: {e}");
        }

        // 2. 恢复原始 Live 配置
        self.restore_live_configs().await?;

        // 3. 更新 proxy_config 表中的 live_takeover_active 标志（兼容旧版）
        //    注意：保留 proxy_config.enabled 状态，下次启动时自动恢复
        if let Ok(mut config) = self.db.get_proxy_config().await {
            config.live_takeover_active = false;
            let _ = self.db.update_proxy_config(config).await;
        }

        // 4. 删除备份（Live 配置已恢复，备份不再需要）
        self.db
            .delete_all_live_backups()
            .await
            .map_err(|e| format!("删除备份失败: {e}"))?;

        // 5. 重置健康状态
        self.db
            .clear_all_provider_health()
            .await
            .map_err(|e| format!("重置健康状态失败: {e}"))?;

        log::info!("代理已停止，Live 配置已恢复（保留代理状态，下次启动将自动恢复）");
        Ok(())
    }

    /// 备份各应用的 Live 配置
    async fn backup_live_configs(&self) -> Result<(), String> {
        for app in [AppType::Claude, AppType::Codex, AppType::Gemini] {
            let exists = match app {
                AppType::Claude => get_claude_settings_path().exists(),
                AppType::Codex => {
                    crate::codex_config::get_codex_auth_path().exists()
                        || crate::codex_config::get_codex_config_path().exists()
                }
                _ => crate::gemini_config::get_gemini_env_path().exists(),
            };
            if exists {
                self.backup_live_config_strict(&app).await?;
            }
        }
        Ok(())
    }

    async fn backup_live_config_strict(&self, app: &AppType) -> Result<(), String> {
        if self.detect_takeover_in_live_config_for_app(app) {
            // Do not put a local capability into SQLite/export/WebDAV or overwrite originals.
            if self
                .db
                .get_live_backup(app.as_str())
                .await
                .map_err(|e| e.to_string())?
                .is_some()
            {
                return Ok(());
            }
            self.restore_live_config_for_app_with_fallback(app).await?;
        }
        let config = match app {
            AppType::Claude => self.read_claude_live()?,
            AppType::Codex => self.read_codex_live()?,
            AppType::Gemini => self.read_gemini_live()?,
            _ => return Err("该应用不支持代理功能".into()),
        };
        self.db
            .save_live_backup(
                app.as_str(),
                &serde_json::to_string(&config).map_err(|e| e.to_string())?,
            )
            .await
            .map_err(|e| e.to_string())
    }

    /// 构造写入 Live 的代理地址（处理 0.0.0.0 / IPv6 等特殊情况）
    async fn build_proxy_urls(&self) -> Result<(String, String), String> {
        let config = self
            .db
            .get_proxy_config()
            .await
            .map_err(|e| format!("获取代理配置失败: {e}"))?;

        let ip = client_auth::loopback_address(&config.listen_address)?;
        let connect_host_for_url = match ip {
            std::net::IpAddr::V4(ip) => ip.to_string(),
            std::net::IpAddr::V6(ip) => format!("[{ip}]"),
        };

        let proxy_origin = format!("http://{}:{}", connect_host_for_url, config.listen_port);
        let proxy_url = proxy_origin.clone();
        let proxy_codex_base_url = format!("{}/v1", proxy_origin.trim_end_matches('/'));

        Ok((proxy_url, proxy_codex_base_url))
    }

    /// 接管各应用的 Live 配置（写入代理地址）
    ///
    /// 代理服务器的路由已经根据 API 端点自动区分应用类型：
    /// - `/v1/messages` → Claude
    /// - `/v1/chat/completions`, `/v1/responses` → Codex
    /// - `/v1beta/*` → Gemini
    ///
    /// 因此不需要在 URL 中添加应用前缀。
    async fn takeover_live_configs(&self) -> Result<(), String> {
        for app in [AppType::Claude, AppType::Codex, AppType::Gemini] {
            self.takeover_live_config_best_effort(&app).await?;
        }
        Ok(())
    }

    async fn takeover_live_config_strict(&self, app_type: &AppType) -> Result<(), String> {
        let (proxy_url, codex_url) = self.build_proxy_urls().await?;
        match app_type {
            AppType::Claude => {
                let mut live = self.read_claude_live()?;
                self.apply_claude_takeover_fields(&mut live, &proxy_url)?;
                self.write_claude_live(&live)
            }
            AppType::Codex => {
                let mut live = self.read_codex_live()?;
                let token = self.client_auth.token("codex")?;
                live["auth"]["OPENAI_API_KEY"] = json!(token);
                let config = live.get("config").and_then(Value::as_str).unwrap_or("");
                // Routing uses the card's local model list, never an external catalog.
                let current = crate::settings::get_effective_current_provider(&self.db, app_type)
                    .map_err(|e| e.to_string())?;
                let provider = current
                    .as_deref()
                    .map(|id| self.db.get_provider_by_id(id, "codex"))
                    .transpose()
                    .map_err(|e| e.to_string())?
                    .flatten();
                let config = if let Some(provider) = provider {
                    let mut settings = provider.settings_config;
                    if let Some(catalog) = settings
                        .get_mut("modelCatalog")
                        .and_then(Value::as_object_mut)
                    {
                        catalog.remove("useRemoteCatalogUrl");
                    }
                    crate::codex_config::prepare_codex_config_text_with_model_catalog(
                        &settings, config,
                    )
                    .map_err(|e| e.to_string())?
                } else {
                    config.to_string()
                };
                let config = Self::update_toml_base_url(&config, &codex_url);
                let config = crate::codex_config::set_codex_local_proxy_auth(&config, &token)
                    .map_err(|e| e.to_string())?;
                let config = crate::codex_config::set_active_codex_http_header(
                    &config,
                    crate::proxy::codex_images::IMAGE_AUTH_HEADER,
                    self.image_auth_token.as_ref(),
                )
                .map_err(|e| e.to_string())?;
                live["config"] = json!(config);
                self.write_codex_live(&live)
            }
            AppType::Gemini => {
                let mut live = self.read_gemini_live()?;
                live["env"]["GOOGLE_GEMINI_BASE_URL"] = json!(proxy_url);
                live["env"]["GEMINI_API_KEY"] = json!(self.client_auth.token("gemini")?);
                self.write_gemini_live(&live)
            }
            _ => Err("该应用不支持代理功能".into()),
        }
    }

    async fn takeover_live_config_best_effort(&self, app: &AppType) -> Result<(), String> {
        let exists = match app {
            AppType::Claude => get_claude_settings_path().exists(),
            AppType::Codex => {
                crate::codex_config::get_codex_auth_path().exists()
                    || crate::codex_config::get_codex_config_path().exists()
            }
            AppType::Gemini => crate::gemini_config::get_gemini_env_path().exists(),
            _ => return Err("该应用不支持代理功能".into()),
        };
        if exists {
            self.takeover_live_config_strict(app).await?;
        }
        Ok(())
    }

    /// 恢复指定应用的 Live 配置（若无备份则不做任何操作）
    async fn restore_live_config_for_app(&self, app_type: &AppType) -> Result<(), String> {
        let _guard = self.switch_locks.lock_for_app(app_type.as_str()).await;
        self.restore_live_config_for_app_inner(app_type).await
    }

    async fn restore_live_config_for_app_inner(&self, app_type: &AppType) -> Result<(), String> {
        crate::aggregation::restore_before_route_exit(app_type.as_str())?;
        match app_type {
            AppType::Claude => {
                if let Ok(Some(backup)) = self.db.get_live_backup("claude").await {
                    let config: Value = serde_json::from_str(&backup.original_config)
                        .map_err(|e| format!("解析 Claude 备份失败: {e}"))?;
                    self.write_claude_live(&config)?;
                    log::info!("Claude Live 配置已恢复");
                }
            }
            AppType::Codex => {
                if let Ok(Some(backup)) = self.db.get_live_backup("codex").await {
                    let mut config: Value = serde_json::from_str(&backup.original_config)
                        .map_err(|e| format!("解析 Codex 备份失败: {e}"))?;
                    self.prepare_codex_restore_snapshot(&mut config)?;
                    self.write_codex_live(&config)?;
                    log::info!("Codex Live 配置已恢复");
                }
            }
            AppType::Gemini => {
                if let Ok(Some(backup)) = self.db.get_live_backup("gemini").await {
                    let config: Value = serde_json::from_str(&backup.original_config)
                        .map_err(|e| format!("解析 Gemini 备份失败: {e}"))?;
                    self.write_gemini_live(&config)?;
                    log::info!("Gemini Live 配置已恢复");
                }
            }
            _ => {}
        }

        Ok(())
    }

    fn prepare_codex_restore_snapshot(&self, config: &mut Value) -> Result<(), String> {
        // Hot-switch backups contain card settings and need projection on every
        // restore path. Raw Live snapshots have no modelCatalog and stay intact.
        if config.get("modelCatalog").is_some() {
            let text = config.get("config").and_then(Value::as_str).unwrap_or("");
            config["config"] = json!(
                crate::codex_config::prepare_codex_config_text_with_model_catalog(config, text)
                    .map_err(|e| e.to_string())?
            );
        }
        self.preserve_codex_oauth_login_on_restore(config);
        Ok(())
    }

    /// 恢复原始 Live 配置
    async fn restore_live_configs(&self) -> Result<(), String> {
        let mut errors = Vec::new();

        for app_type in [AppType::Claude, AppType::Codex, AppType::Gemini] {
            if let Err(e) = self
                .restore_live_config_for_app_with_fallback(&app_type)
                .await
            {
                errors.push(e);
            }
        }

        if errors.is_empty() {
            Ok(())
        } else {
            Err(errors.join("；"))
        }
    }

    async fn restore_live_config_for_app_with_fallback(
        &self,
        app_type: &AppType,
    ) -> Result<(), String> {
        let _guard = self.switch_locks.lock_for_app(app_type.as_str()).await;
        self.restore_live_config_for_app_with_fallback_inner(app_type)
            .await
    }

    async fn restore_live_config_for_app_with_fallback_inner(
        &self,
        app_type: &AppType,
    ) -> Result<(), String> {
        crate::aggregation::restore_before_route_exit(app_type.as_str())?;
        let app_type_str = app_type.as_str();

        // 1) 优先从 Live 备份恢复（这是"原始 Live"的唯一可靠来源）
        let backup = self
            .db
            .get_live_backup(app_type_str)
            .await
            .map_err(|e| format!("获取 {app_type_str} Live 备份失败: {e}"))?;
        if let Some(backup) = backup {
            let mut config: Value = serde_json::from_str(&backup.original_config)
                .map_err(|e| format!("解析 {app_type_str} 备份失败: {e}"))?;
            if matches!(app_type, AppType::Codex) {
                self.prepare_codex_restore_snapshot(&mut config)?;
            }
            self.write_live_config_for_app(app_type, &config)?;
            log::info!("{app_type_str} Live 配置已从备份恢复");
            return Ok(());
        }

        // 2) 兜底：备份缺失，但 Live 仍包含接管占位符（异常退出/历史 bug 场景）
        if !self.detect_takeover_in_live_config_for_app(app_type) {
            return Ok(());
        }

        // 2.1) 优先从 SSOT（当前供应商）重建 Live（比"清理字段"更可用）
        match self.restore_live_from_ssot_for_app(app_type) {
            Ok(true) => {
                log::info!("{app_type_str} Live 配置已从 SSOT 恢复（无备份兜底）");
                return Ok(());
            }
            Ok(false) => {
                log::warn!(
                    "{app_type_str} Live 备份缺失，且无法从 SSOT 恢复，将尝试清理接管占位符"
                );
            }
            Err(e) => {
                log::error!(
                    "{app_type_str} Live 备份缺失，SSOT 恢复失败，将尝试清理接管占位符: {e}"
                );
            }
        }

        // 2.2) 最后兜底：尽力清理占位符与本地代理地址，避免长期卡在代理占位符状态
        self.cleanup_takeover_placeholders_in_live_for_app(app_type)?;
        log::info!("{app_type_str} Live 接管占位符已清理（无备份兜底）");
        Ok(())
    }

    fn write_live_config_for_app(&self, app_type: &AppType, config: &Value) -> Result<(), String> {
        match app_type {
            AppType::Claude => self.write_claude_live(config),
            AppType::Codex => self.write_codex_live(config),
            AppType::Gemini => self.write_gemini_live(config),
            _ => Err("该应用不支持代理功能".to_string()),
        }
    }

    pub fn detect_takeover_in_live_config_for_app(&self, app_type: &AppType) -> bool {
        match app_type {
            AppType::Claude => match self.read_claude_live() {
                Ok(config) => Self::is_claude_live_taken_over(&config),
                Err(_) => false,
            },
            AppType::Codex => match self.read_codex_live() {
                Ok(config) => Self::is_codex_live_taken_over(&config),
                Err(_) => false,
            },
            AppType::Gemini => match self.read_gemini_live() {
                Ok(config) => Self::is_gemini_live_taken_over(&config),
                Err(_) => false,
            },
            _ => false,
        }
    }

    pub(crate) async fn codex_live_takeover_matches_current_proxy(&self) -> Result<bool, String> {
        let (_, expected_base_url) = self.build_proxy_urls().await?;
        let live = self.read_codex_live()?;
        if !Self::is_codex_live_taken_over(&live) {
            return Ok(false);
        }
        let Some(config_text) = live.get("config").and_then(Value::as_str) else {
            return Ok(false);
        };
        let Ok(document) = toml::from_str::<toml::Value>(config_text) else {
            return Ok(false);
        };
        let Some(provider_id) = document
            .get("model_provider")
            .and_then(toml::Value::as_str)
            .map(str::trim)
            .filter(|value| !value.is_empty())
        else {
            return Ok(false);
        };
        let Some(provider) = document
            .get("model_providers")
            .and_then(|providers| providers.get(provider_id))
            .and_then(toml::Value::as_table)
        else {
            return Ok(false);
        };
        let base_url_matches = provider
            .get("base_url")
            .and_then(toml::Value::as_str)
            .is_some_and(|value| {
                value.trim_end_matches('/') == expected_base_url.trim_end_matches('/')
            });
        let image_token_matches = provider
            .get("http_headers")
            .and_then(toml::Value::as_table)
            .and_then(|headers| {
                headers.iter().find_map(|(name, value)| {
                    name.eq_ignore_ascii_case(crate::proxy::codex_images::IMAGE_AUTH_HEADER)
                        .then(|| value.as_str())
                        .flatten()
                })
            })
            .is_some_and(|value| value == self.image_auth_token.as_ref());
        let auth_matches = live
            .pointer("/auth/OPENAI_API_KEY")
            .and_then(Value::as_str)
            .is_some_and(|token| self.client_auth.accepts("codex", token));
        Ok(base_url_matches && image_token_matches && auth_matches)
    }

    /// 当 Live 备份缺失时，尝试用 SSOT（当前供应商）写回 Live，以解除占位符接管。
    ///
    /// 返回值：
    /// - Ok(true)：已成功写回
    /// - Ok(false)：缺少当前供应商/供应商不存在，无法写回
    fn restore_live_from_ssot_for_app(&self, app_type: &AppType) -> Result<bool, String> {
        let current_id = crate::settings::get_effective_current_provider(&self.db, app_type)
            .map_err(|e| format!("获取 {app_type:?} 当前供应商失败: {e}"))?;

        let Some(current_id) = current_id else {
            return Ok(false);
        };

        let providers = self
            .db
            .get_all_providers(app_type.as_str())
            .map_err(|e| format!("读取 {app_type:?} 供应商列表失败: {e}"))?;

        let Some(provider) = providers.get(&current_id) else {
            return Ok(false);
        };

        write_live_with_common_config(self.db.as_ref(), app_type, provider)
            .map_err(|e| format!("写入 {app_type:?} Live 配置失败: {e}"))?;

        if matches!(app_type, AppType::Codex) {
            // Provider writes preserve auth.json. Finish recovery by removing
            // only the local proxy key, leaving the current login untouched.
            let mut live = self.read_codex_live()?;
            if let Some(auth) = live.get_mut("auth") {
                if Self::remove_codex_local_auth_key(auth) {
                    self.write_codex_live(&json!({"auth": auth}))?;
                }
            }
        }

        Ok(true)
    }

    fn cleanup_takeover_placeholders_in_live_for_app(
        &self,
        app_type: &AppType,
    ) -> Result<(), String> {
        match app_type {
            AppType::Claude => self.cleanup_claude_takeover_placeholders_in_live(),
            AppType::Codex => self.cleanup_codex_takeover_placeholders_in_live(),
            AppType::Gemini => self.cleanup_gemini_takeover_placeholders_in_live(),
            _ => Ok(()),
        }
    }

    fn is_local_proxy_url(url: &str) -> bool {
        let url = url.trim();
        if !url.starts_with("http://") {
            return false;
        }
        let rest = &url["http://".len()..];
        rest.starts_with("127.0.0.1")
            || rest.starts_with("localhost")
            || rest.starts_with("0.0.0.0")
            || rest.starts_with("[::1]")
            || rest.starts_with("[::]")
            || rest.starts_with("::1")
            || rest.starts_with("::")
    }

    fn cleanup_claude_takeover_placeholders_in_live(&self) -> Result<(), String> {
        let mut config = self.read_claude_live()?;

        let Some(env) = config.get_mut("env").and_then(|v| v.as_object_mut()) else {
            return Ok(());
        };

        for key in [
            "ANTHROPIC_AUTH_TOKEN",
            "ANTHROPIC_API_KEY",
            "OPENROUTER_API_KEY",
            "OPENAI_API_KEY",
        ] {
            if env
                .get(key)
                .and_then(|v| v.as_str())
                .is_some_and(is_local_credential)
            {
                env.remove(key);
            }
        }

        if env
            .get("ANTHROPIC_BASE_URL")
            .and_then(|v| v.as_str())
            .map(Self::is_local_proxy_url)
            .unwrap_or(false)
        {
            env.remove("ANTHROPIC_BASE_URL");
        }

        self.write_claude_live(&config)?;
        Ok(())
    }

    fn cleanup_codex_takeover_placeholders_in_live(&self) -> Result<(), String> {
        let mut config = self.read_codex_live()?;

        if let Some(auth) = config.get_mut("auth") {
            Self::remove_codex_local_auth_key(auth);
        }

        if let Some(cfg_str) = config.get("config").and_then(|v| v.as_str()) {
            let updated = Self::remove_local_toml_base_url(cfg_str);
            let updated = crate::codex_config::remove_codex_live_only_provider_fields(&updated)
                .map_err(|_| "无法清理 Codex 本地代理凭据")?;
            let updated = crate::codex_config::remove_active_codex_http_header(
                &updated,
                crate::proxy::codex_images::IMAGE_AUTH_HEADER,
            )
            .map_err(|error| format!("清理 Codex 图片鉴权头失败: {error}"))?;
            config["config"] = json!(updated);
        }

        self.write_codex_live(&config)?;
        Ok(())
    }

    /// Remove local proxy base_url from TOML（委托给 codex_config 共享实现）
    fn remove_local_toml_base_url(toml_str: &str) -> String {
        crate::codex_config::remove_codex_toml_base_url_if(toml_str, Self::is_local_proxy_url)
    }

    fn cleanup_gemini_takeover_placeholders_in_live(&self) -> Result<(), String> {
        let mut config = self.read_gemini_live()?;

        let Some(env) = config.get_mut("env").and_then(|v| v.as_object_mut()) else {
            return Ok(());
        };

        if env
            .get("GEMINI_API_KEY")
            .and_then(|v| v.as_str())
            .is_some_and(is_local_credential)
        {
            env.remove("GEMINI_API_KEY");
        }

        if env
            .get("GOOGLE_GEMINI_BASE_URL")
            .and_then(|v| v.as_str())
            .map(Self::is_local_proxy_url)
            .unwrap_or(false)
        {
            env.remove("GOOGLE_GEMINI_BASE_URL");
        }

        self.write_gemini_live(&config)?;
        Ok(())
    }

    /// 检查是否处于 Live 接管模式
    pub async fn is_takeover_active(&self) -> Result<bool, String> {
        let status = self.get_takeover_status().await?;
        Ok(status.claude || status.codex || status.gemini)
    }

    /// 从异常退出中恢复（启动时调用）
    ///
    /// 检测到 Live 备份残留时调用此方法。
    /// 会恢复 Live 配置、清除接管标志、删除备份。
    pub async fn recover_from_crash(&self) -> Result<(), String> {
        // 1. 恢复 Live 配置
        self.restore_live_configs().await?;

        // 2. 清除接管标志
        self.db
            .set_live_takeover_active(false)
            .await
            .map_err(|e| format!("清除接管状态失败: {e}"))?;

        // 3. 删除备份
        self.db
            .delete_all_live_backups()
            .await
            .map_err(|e| format!("删除备份失败: {e}"))?;

        log::info!("已从异常退出中恢复 Live 配置");
        Ok(())
    }

    /// 检测 Live 配置是否处于"被接管"的残留状态
    ///
    /// 用于兜底处理：当数据库备份缺失但 Live 文件已经写成代理占位符时，
    /// 启动流程可以据此触发恢复逻辑。
    pub fn detect_takeover_in_live_configs(&self) -> bool {
        if let Ok(config) = self.read_claude_live() {
            if Self::is_claude_live_taken_over(&config) {
                return true;
            }
        }

        if let Ok(config) = self.read_codex_live() {
            if Self::is_codex_live_taken_over(&config) {
                return true;
            }
        }

        if let Ok(config) = self.read_gemini_live() {
            if Self::is_gemini_live_taken_over(&config) {
                return true;
            }
        }

        false
    }

    fn is_claude_live_taken_over(config: &Value) -> bool {
        let env = match config.get("env").and_then(|v| v.as_object()) {
            Some(env) => env,
            None => return false,
        };

        for key in [
            "ANTHROPIC_AUTH_TOKEN",
            "ANTHROPIC_API_KEY",
            "OPENROUTER_API_KEY",
            "OPENAI_API_KEY",
        ] {
            if env
                .get(key)
                .and_then(|v| v.as_str())
                .is_some_and(is_local_credential)
            {
                return true;
            }
        }

        false
    }

    fn is_codex_live_taken_over(config: &Value) -> bool {
        config
            .pointer("/auth/OPENAI_API_KEY")
            .and_then(Value::as_str)
            .is_some_and(is_local_credential)
            || config
                .get("config")
                .and_then(Value::as_str)
                .and_then(crate::codex_config::extract_codex_experimental_bearer_token)
                .is_some_and(|token| is_local_credential(&token))
    }

    fn remove_codex_local_auth_key(auth: &mut Value) -> bool {
        let has_proxy_key = auth
            .get("OPENAI_API_KEY")
            .and_then(Value::as_str)
            .is_some_and(is_local_credential);
        if has_proxy_key {
            if let Some(auth) = auth.as_object_mut() {
                auth.remove("OPENAI_API_KEY");
            }
        }
        has_proxy_key
    }

    fn preserve_codex_oauth_login_on_restore(&self, target: &mut Value) {
        let Ok(live) = self.read_codex_live() else {
            return;
        };
        let Some(mut live_auth) = live.get("auth").cloned() else {
            return;
        };
        if !crate::codex_config::codex_auth_has_credential_login_material(&live_auth) {
            return;
        }
        // Takeover adds a local API key alongside the existing login. Keep the
        // latest login (it may have refreshed), but never keep the proxy key.
        let has_proxy_key = Self::remove_codex_local_auth_key(&mut live_auth);

        let Some(target_obj) = target.as_object_mut() else {
            return;
        };

        if let Some(config_text) = target_obj
            .get("config")
            .and_then(Value::as_str)
            .map(str::to_string)
        {
            let provider_auth = target_obj.get("auth").cloned().unwrap_or_else(|| json!({}));
            match crate::codex_config::prepare_codex_provider_live_config(
                &provider_auth,
                &config_text,
            ) {
                Ok(live_config) => {
                    target_obj.insert("config".to_string(), json!(live_config));
                }
                Err(error) => {
                    log::warn!(
                        "Codex 恢复：备份 API key 降级进 config 失败，仅跳过 auth 覆盖: {error}"
                    );
                }
            }
        }
        if has_proxy_key {
            target_obj.insert("auth".to_string(), live_auth);
        } else {
            target_obj.remove("auth");
        }
        log::info!("Codex 恢复：保留当前 ChatGPT 登录并清除接管凭据");
    }

    fn is_gemini_live_taken_over(config: &Value) -> bool {
        let env = match config.get("env").and_then(|v| v.as_object()) {
            Some(env) => env,
            None => return false,
        };
        env.get("GEMINI_API_KEY")
            .and_then(|v| v.as_str())
            .is_some_and(is_local_credential)
    }

    /// 从供应商配置更新 Live 备份（用于代理模式下的热切换）
    ///
    /// 与 backup_live_configs() 不同，此方法从供应商的 settings_config 生成备份，
    /// 而不是从 Live 文件读取（因为 Live 文件已被代理接管）。
    pub async fn update_live_backup_from_provider(
        &self,
        app_type: &str,
        provider: &Provider,
    ) -> Result<(), String> {
        let _guard = self.switch_locks.lock_for_app(app_type).await;
        self.update_live_backup_from_provider_inner(app_type, provider, true)
            .await
    }

    /// 从供应商配置更新 Live 备份，但不复用当前 Codex history bucket。
    ///
    /// 仅用于关闭 Codex 统一历史时恢复 provider 自身的 model_provider。
    pub async fn update_live_backup_from_provider_exact(
        &self,
        app_type: &str,
        provider: &Provider,
    ) -> Result<(), String> {
        let _guard = self.switch_locks.lock_for_app(app_type).await;
        self.update_live_backup_from_provider_inner(app_type, provider, false)
            .await
    }

    /// 仅供已持有 per-app 切换锁的调用方使用。
    async fn update_live_backup_from_provider_inner(
        &self,
        app_type: &str,
        provider: &Provider,
        normalize_codex_history_bucket: bool,
    ) -> Result<(), String> {
        let app_type_enum =
            AppType::from_str(app_type).map_err(|_| format!("未知的应用类型: {app_type}"))?;
        if matches!(app_type_enum, AppType::Codex)
            && normalize_codex_history_bucket
            && crate::settings::unify_codex_session_history()
        {
            if crate::services::tuzi_provider::account_backup_active() {
                // Provider commands already run on a blocking thread. Keep writes
                // on that thread so the transaction's file journal observes them.
                crate::codex_history_migration::ensure_codex_history_anchor()
                    .map_err(|error| format!("无法确定 Codex 统一会话桶: {error}"))?;
            } else {
                tauri::async_runtime::spawn_blocking(
                    crate::codex_history_migration::ensure_codex_history_anchor,
                )
                .await
                .map_err(|error| format!("解析 Codex 统一会话桶任务失败: {error}"))?
                .map_err(|error| format!("无法确定 Codex 统一会话桶: {error}"))?;
            }
        }
        let mut effective_settings =
            build_effective_settings_with_common_config(self.db.as_ref(), &app_type_enum, provider)
                .map_err(|e| format!("构建 {app_type} 有效配置失败: {e}"))?;

        if matches!(app_type_enum, AppType::Codex) {
            let existing_backup_value = self
                .db
                .get_live_backup(app_type)
                .await
                .map_err(|e| format!("读取 {app_type} 现有备份失败: {e}"))?
                .map(|backup| {
                    serde_json::from_str::<Value>(&backup.original_config)
                        .map_err(|e| format!("解析 {app_type} 现有备份失败: {e}"))
                })
                .transpose()?;

            if let Some(existing_value) = existing_backup_value.as_ref() {
                Self::preserve_codex_mcp_servers_in_backup(
                    &mut effective_settings,
                    existing_value,
                )?;
            }

            if normalize_codex_history_bucket {
                let anchor_config_text = existing_backup_value
                    .as_ref()
                    .and_then(|value| value.get("config"))
                    .and_then(|value| value.as_str());
                crate::codex_config::normalize_codex_settings_config_model_provider(
                    &mut effective_settings,
                    anchor_config_text,
                )
                .map_err(|e| format!("归一化 Codex restore backup 失败: {e}"))?;
            }
        }

        let backup_json = match app_type_enum {
            AppType::Claude => serde_json::to_string(&effective_settings)
                .map_err(|e| format!("序列化 Claude 配置失败: {e}"))?,
            AppType::Codex => serde_json::to_string(&effective_settings)
                .map_err(|e| format!("序列化 Codex 配置失败: {e}"))?,
            AppType::Gemini => {
                // Gemini takeover 仅修改 .env；settings.json（含 mcpServers）保持原样。
                let env_backup = if let Some(env) = effective_settings.get("env") {
                    json!({ "env": env })
                } else {
                    json!({ "env": {} })
                };
                serde_json::to_string(&env_backup)
                    .map_err(|e| format!("序列化 Gemini 配置失败: {e}"))?
            }
            _ => return Err(format!("未知的应用类型: {app_type}")),
        };

        self.db
            .save_live_backup(app_type, &backup_json)
            .await
            .map_err(|e| format!("更新 {app_type} 备份失败: {e}"))?;

        log::info!("已更新 {app_type} Live 备份（热切换）");
        Ok(())
    }

    pub async fn hot_switch_provider(
        &self,
        app_type: &str,
        provider_id: &str,
    ) -> Result<HotSwitchOutcome, String> {
        let _guard = self.switch_locks.lock_for_app(app_type).await;

        self.hot_switch_provider_inner(app_type, provider_id).await
    }

    pub(crate) async fn hot_switch_provider_inner(
        &self,
        app_type: &str,
        provider_id: &str,
    ) -> Result<HotSwitchOutcome, String> {
        crate::aggregation::ensure_inactive(app_type)?;
        let app_type_enum =
            AppType::from_str(app_type).map_err(|_| format!("无效的应用类型: {app_type}"))?;
        let mut provider = self
            .db
            .get_provider_by_id(provider_id, app_type)
            .map_err(|e| format!("读取供应商失败: {e}"))?
            .ok_or_else(|| format!("供应商不存在: {provider_id}"))?;

        if matches!(app_type_enum, AppType::Codex) {
            provider = migrate_legacy_codex_provider_for_switch(self.db.as_ref(), &provider)
                .map_err(|e| format!("迁移 Codex 供应商凭据失败: {e}"))?;
        }

        // Defense-in-depth: block official providers during proxy takeover
        if provider.category.as_deref() == Some("official") {
            return Err(
                "代理接管模式下不能切换到官方供应商 (Cannot switch to official provider during proxy takeover)"
                    .to_string(),
            );
        }

        let logical_target_changed =
            crate::settings::get_effective_current_provider(&self.db, &app_type_enum)
                .map_err(|e| format!("读取当前供应商失败: {e}"))?
                .as_deref()
                != Some(provider_id);

        let has_backup = self
            .db
            .get_live_backup(app_type_enum.as_str())
            .await
            .map_err(|e| format!("读取 {app_type} 备份失败: {e}"))?
            .is_some();
        let live_taken_over = self.detect_takeover_in_live_config_for_app(&app_type_enum);
        let should_sync_backup = has_backup || live_taken_over;

        self.db
            .set_current_provider(app_type_enum.as_str(), provider_id)
            .map_err(|e| format!("更新当前供应商失败: {e}"))?;
        crate::settings::set_current_provider(&app_type_enum, Some(provider_id))
            .map_err(|e| format!("更新本地当前供应商失败: {e}"))?;

        if should_sync_backup {
            self.update_live_backup_from_provider_inner(app_type, &provider, true)
                .await?;

            if matches!(app_type_enum, AppType::Claude) {
                self.sync_claude_live_from_provider_while_proxy_active(&provider)
                    .await?;
                if let Err(e) = self.cleanup_claude_model_overrides_in_live() {
                    log::warn!("清理 Claude Live 模型字段失败（不影响热切换结果）: {e}");
                }
            }
            if matches!(app_type_enum, AppType::Codex) && live_taken_over {
                self.takeover_live_config_strict(&AppType::Codex).await?;
            }
        }

        if let Some(server) = self.server.read().await.as_ref() {
            server
                .set_active_target(app_type_enum.as_str(), &provider.id, &provider.name)
                .await;
        }

        Ok(HotSwitchOutcome {
            logical_target_changed,
        })
    }

    #[cfg(test)]
    async fn lock_switch_for_test(&self, app_type: &str) -> tokio::sync::OwnedMutexGuard<()> {
        self.switch_locks.lock_for_app(app_type).await
    }

    fn preserve_codex_mcp_servers_in_backup(
        target_settings: &mut Value,
        existing_backup: &Value,
    ) -> Result<(), String> {
        let target_obj = target_settings
            .as_object_mut()
            .ok_or_else(|| "Codex 备份必须是 JSON 对象".to_string())?;

        let target_config = target_obj
            .get("config")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let mut target_doc = if target_config.trim().is_empty() {
            toml_edit::DocumentMut::new()
        } else {
            target_config
                .parse::<toml_edit::DocumentMut>()
                .map_err(|e| format!("解析新的 Codex config.toml 失败: {e}"))?
        };

        let existing_config = existing_backup
            .get("config")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        if existing_config.trim().is_empty() {
            target_obj.insert("config".to_string(), json!(target_doc.to_string()));
            return Ok(());
        }

        let existing_doc = existing_config
            .parse::<toml_edit::DocumentMut>()
            .map_err(|e| format!("解析现有 Codex 备份失败: {e}"))?;

        if let Some(existing_mcp_servers) = existing_doc.get("mcp_servers") {
            match target_doc.get_mut("mcp_servers") {
                Some(target_mcp_servers) => {
                    if let (Some(target_table), Some(existing_table)) = (
                        target_mcp_servers.as_table_like_mut(),
                        existing_mcp_servers.as_table_like(),
                    ) {
                        for (server_id, server_item) in existing_table.iter() {
                            if target_table.get(server_id).is_none() {
                                target_table.insert(server_id, server_item.clone());
                            }
                        }
                    } else {
                        log::warn!(
                            "Codex config contains a non-table mcp_servers section; skipping backup MCP merge"
                        );
                    }
                }
                None => {
                    target_doc["mcp_servers"] = existing_mcp_servers.clone();
                }
            }
        }

        target_obj.insert("config".to_string(), json!(target_doc.to_string()));
        Ok(())
    }

    /// 代理模式下切换供应商（热切换，不写 Live）
    pub async fn switch_proxy_target(
        &self,
        app_type: &str,
        provider_id: &str,
    ) -> Result<(), String> {
        let outcome = self.hot_switch_provider(app_type, provider_id).await?;

        if outcome.logical_target_changed {
            log::info!("代理模式：已切换 {app_type} 的目标供应商为 {provider_id}");
        } else {
            log::debug!("代理模式：{app_type} 已对齐到目标供应商 {provider_id}");
        }
        Ok(())
    }

    // ==================== Live 配置读写辅助方法 ====================

    /// 更新 TOML 字符串中的 base_url（委托给 codex_config 共享实现）
    fn update_toml_base_url(toml_str: &str, new_url: &str) -> String {
        crate::codex_config::update_codex_toml_field(toml_str, "base_url", new_url)
            .unwrap_or_else(|_| toml_str.to_string())
    }

    fn read_claude_live(&self) -> Result<Value, String> {
        let path = get_claude_settings_path();
        if !path.exists() {
            return Err("Claude 配置文件不存在".to_string());
        }

        let mut value: Value =
            read_json_file(&path).map_err(|e| format!("读取 Claude 配置失败: {e}"))?;

        if value.is_null() {
            value = json!({});
        }

        if !value.is_object() {
            let kind = match &value {
                Value::Null => "null",
                Value::Bool(_) => "boolean",
                Value::Number(_) => "number",
                Value::String(_) => "string",
                Value::Array(_) => "array",
                Value::Object(_) => "object",
            };
            return Err(format!(
                "Claude 配置文件格式错误：根节点必须是 JSON 对象（当前为 {kind}），路径: {}",
                path.display()
            ));
        }

        Ok(value)
    }

    fn write_claude_live(&self, config: &Value) -> Result<(), String> {
        let path = get_claude_settings_path();
        let settings = crate::services::provider::sanitize_claude_settings_for_live(config);
        let bytes = serde_json::to_vec_pretty(&settings).map_err(|_| "无法序列化 Claude 配置")?;
        client_auth::write_private(&path, &bytes)
    }

    fn read_codex_live(&self) -> Result<Value, String> {
        use crate::codex_config::{get_codex_auth_path, get_codex_config_path};

        let auth_path = get_codex_auth_path();
        let config_path = get_codex_config_path();
        // Third-party env_key providers intentionally leave the official-login
        // file absent. Only a missing file is empty auth; malformed or unreadable
        // existing auth must still fail instead of silently replacing a login.
        let auth_exists = auth_path
            .try_exists()
            .map_err(|e| format!("检查 Codex auth 失败: {e}"))?;
        let auth: Value = if auth_exists {
            read_json_file(&auth_path).map_err(|e| format!("读取 Codex auth 失败: {e}"))?
        } else if config_path
            .try_exists()
            .map_err(|e| format!("检查 Codex config 失败: {e}"))?
        {
            json!({})
        } else {
            return Err("Codex 配置不存在".to_string());
        };

        let config_str = if config_path.exists() {
            std::fs::read_to_string(&config_path)
                .map_err(|e| format!("读取 Codex config 失败: {e}"))?
        } else {
            String::new()
        };

        Ok(json!({
            "auth": auth,
            "config": config_str
        }))
    }

    fn write_codex_live(&self, config: &Value) -> Result<(), String> {
        use crate::codex_config::{
            get_codex_auth_path, get_codex_config_path, write_codex_live_atomic,
        };

        let auth = config.get("auth");
        let config_str = config.get("config").and_then(|v| v.as_str());

        // Proxy restore writes saved live backups verbatim. Provider-driven writes go
        // through write_live_with_common_config(), which normalizes Codex provider ids.
        match (auth, config_str) {
            (Some(auth), Some(cfg)) => write_codex_live_atomic(auth, Some(cfg))
                .map_err(|e| format!("写入 Codex 配置失败: {e}"))?,
            (Some(auth), None) => {
                let auth_path = get_codex_auth_path();
                client_auth::write_private(
                    &auth_path,
                    &serde_json::to_vec_pretty(auth).map_err(|_| "无法序列化 Codex 配置")?,
                )?;
            }
            (None, Some(cfg)) => {
                let config_path = get_codex_config_path();
                client_auth::write_private(&config_path, cfg.as_bytes())?;
            }
            (None, None) => {}
        }

        Ok(())
    }

    fn read_gemini_live(&self) -> Result<Value, String> {
        use crate::gemini_config::{env_to_json, get_gemini_env_path, read_gemini_env};

        let env_path = get_gemini_env_path();
        if !env_path.exists() {
            return Err("Gemini .env 文件不存在".to_string());
        }

        let env_map = read_gemini_env().map_err(|e| format!("读取 Gemini env 失败: {e}"))?;
        Ok(env_to_json(&env_map))
    }

    fn write_gemini_live(&self, config: &Value) -> Result<(), String> {
        use crate::gemini_config::{get_gemini_env_path, json_to_env, serialize_env_file};

        let env_map = json_to_env(config).map_err(|e| format!("转换 Gemini 配置失败: {e}"))?;
        client_auth::write_private(
            &get_gemini_env_path(),
            serialize_env_file(&env_map).as_bytes(),
        )?;
        Ok(())
    }

    // ==================== 原有方法 ====================

    /// 获取服务器状态
    pub async fn get_status(&self) -> Result<ProxyStatus, String> {
        if let Some(server) = self.server.read().await.as_ref() {
            Ok(server.get_status().await)
        } else {
            // 服务器未运行时返回默认状态
            Ok(ProxyStatus {
                running: false,
                ..Default::default()
            })
        }
    }

    /// 获取代理配置
    pub async fn get_config(&self) -> Result<ProxyConfig, String> {
        self.db
            .get_proxy_config()
            .await
            .map_err(|e| format!("获取代理配置失败: {e}"))
    }

    /// 更新代理配置
    pub async fn update_config(&self, config: &ProxyConfig) -> Result<(), String> {
        client_auth::loopback_address(&config.listen_address)?;
        let _guard = self.lifecycle.lock().await;
        self.ensure_local_idle()?;
        let previous = self
            .db
            .get_proxy_config()
            .await
            .map_err(|e| format!("获取代理配置失败: {e}"))?;
        let mut new_config = config.clone();
        new_config.live_takeover_active = previous.live_takeover_active;
        let mut server_guard = self.server.write().await;
        let require_restart = server_guard.is_some()
            && (new_config.listen_address != previous.listen_address
                || new_config.listen_port != previous.listen_port);

        // Reserve the replacement endpoint before changing DB, files or the live server.
        let replacement = if require_restart {
            let server = ProxyServer::new(
                new_config.clone(),
                self.db.clone(),
                self.app_handle.read().await.clone(),
                self.image_auth_token.clone(),
            )
            .with_client_auth(self.client_auth.clone());
            #[cfg(feature = "claude-desktop-local")]
            let server = server.with_local_session(self.local_session.clone());
            let listener = server
                .bind_listener()
                .await
                .map_err(|e| format!("重启代理服务器失败: {e}"))?;
            Some((server, listener))
        } else {
            None
        };
        self.db
            .update_proxy_config(new_config.clone())
            .await
            .map_err(|e| format!("保存代理配置失败: {e}"))?;

        if let Some((server, listener)) = replacement {
            let previous_server = server_guard.take();
            // Hot switching takes a per-tool lock before reading self.server.
            // Never hold the server lock while restoring/projecting tool files.
            drop(server_guard);
            if let Some(previous_server) = previous_server {
                previous_server
                    .stop()
                    .await
                    .map_err(|e| format!("重启前停止代理服务器失败: {e}"))?;
            }
            // Fresh lifecycle even within one application process. The socket remains
            // bound throughout projection; no endpoint can accept the old capability.
            self.client_auth.revoke(None)?;
            if let Err(error) = self.refresh_takeover_configs().await {
                let _ = self.client_auth.revoke(None);
                return Err(error);
            }
            server
                .start_with_listener(listener)
                .await
                .map_err(|e| format!("重启代理服务器失败: {e}"))?;
            *self.server.write().await = Some(server);
            log::info!("代理配置与工具凭据已更新，服务器已自动重启");
        } else if let Some(server) = server_guard.as_ref() {
            server.apply_runtime_config(&new_config).await;
        }
        Ok(())
    }

    /// 检查服务器是否正在运行
    pub async fn is_running(&self) -> bool {
        self.server.read().await.is_some()
    }

    /// 热更新熔断器配置
    ///
    /// 如果代理服务器正在运行，将新配置应用到所有已创建的熔断器实例
    pub async fn update_circuit_breaker_configs(
        &self,
        config: crate::proxy::CircuitBreakerConfig,
    ) -> Result<(), String> {
        if let Some(server) = self.server.read().await.as_ref() {
            server.update_circuit_breaker_configs(config).await;
            log::info!("已热更新运行中的熔断器配置");
        } else {
            log::debug!("代理服务器未运行，熔断器配置将在下次启动时生效");
        }
        Ok(())
    }

    /// 重置指定 Provider 的熔断器
    ///
    /// 如果代理服务器正在运行，立即重置内存中的熔断器状态
    pub async fn reset_provider_circuit_breaker(
        &self,
        provider_id: &str,
        app_type: &str,
    ) -> Result<(), String> {
        if let Some(server) = self.server.read().await.as_ref() {
            server
                .reset_provider_circuit_breaker(provider_id, app_type)
                .await;
            log::info!("已重置 Provider {provider_id} (app: {app_type}) 的熔断器");
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::provider::ProviderMeta;
    use serial_test::serial;
    use std::env;
    use tempfile::TempDir;

    struct TempHome {
        #[allow(dead_code)]
        dir: TempDir,
        original_home: Option<String>,
        original_userprofile: Option<String>,
        original_test_home: Option<String>,
    }

    impl TempHome {
        fn new() -> Self {
            let dir = TempDir::new().expect("failed to create temp home");
            let original_home = env::var("HOME").ok();
            let original_userprofile = env::var("USERPROFILE").ok();
            let original_test_home = env::var("CC_SWITCH_TEST_HOME").ok();

            env::set_var("HOME", dir.path());
            env::set_var("USERPROFILE", dir.path());
            env::set_var("CC_SWITCH_TEST_HOME", dir.path());

            Self {
                dir,
                original_home,
                original_userprofile,
                original_test_home,
            }
        }
    }

    impl Drop for TempHome {
        fn drop(&mut self) {
            match &self.original_home {
                Some(value) => env::set_var("HOME", value),
                None => env::remove_var("HOME"),
            }

            match &self.original_userprofile {
                Some(value) => env::set_var("USERPROFILE", value),
                None => env::remove_var("USERPROFILE"),
            }

            match &self.original_test_home {
                Some(value) => env::set_var("CC_SWITCH_TEST_HOME", value),
                None => env::remove_var("CC_SWITCH_TEST_HOME"),
            }
        }
    }

    #[tokio::test]
    #[serial]
    async fn remote_catalog_direct_takeover_hot_switch_and_restore_preserve_credentials_and_metadata(
    ) {
        exercise_remote_catalog_restore("rollback").await;
    }

    #[tokio::test]
    #[serial]
    async fn remote_catalog_hot_switch_then_disable_takeover_restores_directory() {
        exercise_remote_catalog_restore("disable").await;
    }

    #[tokio::test]
    #[serial]
    async fn remote_catalog_hot_switch_then_stop_restores_directory() {
        exercise_remote_catalog_restore("stop").await;
    }

    #[tokio::test]
    #[serial]
    async fn remote_catalog_hot_switch_then_exit_restores_directory() {
        exercise_remote_catalog_restore("exit").await;
    }

    #[tokio::test]
    #[serial]
    async fn remote_catalog_hot_switch_then_crash_recovery_restores_directory() {
        exercise_remote_catalog_restore("crash").await;
    }

    #[tokio::test]
    #[serial]
    async fn remote_catalog_missing_backup_restores_directory_and_cleans_local_auth() {
        exercise_remote_catalog_restore("ssot").await;
        exercise_remote_catalog_restore("ssot-no-login").await;
    }

    #[tokio::test]
    #[serial]
    async fn fresh_env_backed_codex_can_enter_takeover_without_official_login() {
        let _home = TempHome::new();
        crate::settings::reload_settings().unwrap();
        let db = Arc::new(Database::memory().unwrap());
        let service = ProxyService::new(db.clone());
        let config = "model_provider=\"synthetic\"\nmodel=\"synthetic-model\"\n[model_providers.synthetic]\nname=\"Synthetic\"\nbase_url=\"http://127.0.0.1:54321/v1\"\nenv_key=\"SYNTHETIC_FRESH_CODEX_KEY\"\nwire_api=\"responses\"\n";
        let provider = Provider::with_id(
            "synthetic-review".into(),
            "Synthetic review".into(),
            json!({"auth":{"OPENAI_API_KEY":"SYNTHETIC_REVIEW_ONLY"},"config":config,"modelCatalog":{"useRemoteCatalogUrl":true,"models":[]}}),
            None,
        );
        db.save_provider("codex", &provider).unwrap();
        db.set_current_provider("codex", &provider.id).unwrap();
        crate::settings::set_current_provider(&AppType::Codex, Some(&provider.id)).unwrap();
        crate::codex_config::write_managed_env_key(
            "SYNTHETIC_FRESH_CODEX_KEY",
            "SYNTHETIC_REVIEW_ONLY",
        )
        .unwrap();
        write_live_with_common_config(db.as_ref(), &AppType::Codex, &provider).unwrap();
        assert!(
            !crate::codex_config::get_codex_auth_path().exists(),
            "Third-party selection must preserve absent official auth"
        );
        assert!(crate::codex_config::get_codex_config_path().exists());
        let direct = service.read_codex_live().unwrap();
        // Both whole-app and per-tool paths must discover config-only providers.
        service.backup_live_configs().await.unwrap();
        assert!(db.get_live_backup("codex").await.unwrap().is_some());
        service
            .takeover_live_config_best_effort(&AppType::Codex)
            .await
            .unwrap();
        assert!(ProxyService::is_codex_live_taken_over(
            &service.read_codex_live().unwrap()
        ));
        service
            .restore_live_config_for_app_with_fallback(&AppType::Codex)
            .await
            .unwrap();
        assert_eq!(service.read_codex_live().unwrap(), direct);
        assert!(!service
            .read_codex_live()
            .unwrap()
            .to_string()
            .contains("tuzi-local-v1-"));
        service
            .backup_live_config_strict(&AppType::Codex)
            .await
            .expect("Fresh valid third-party config must support takeover backup");
    }

    #[tokio::test]
    #[serial]
    async fn codex_live_missing_auth_does_not_hide_existing_auth_errors() {
        let _home = TempHome::new();
        crate::settings::reload_settings().unwrap();
        let service = ProxyService::new(Arc::new(Database::memory().unwrap()));
        assert!(service.read_codex_live().is_err());
        let path = crate::codex_config::get_codex_config_path();
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, "model=\"synthetic\"\n").unwrap();
        assert_eq!(service.read_codex_live().unwrap()["auth"], json!({}));
        let auth_path = crate::codex_config::get_codex_auth_path();
        std::fs::write(&auth_path, "invalid synthetic JSON").unwrap();
        assert!(service.read_codex_live().is_err());
        std::fs::remove_file(&auth_path).unwrap();
        std::fs::create_dir(&auth_path).unwrap();
        assert!(service.read_codex_live().is_err());
    }

    async fn exercise_remote_catalog_restore(exit_path: &str) {
        let _home = TempHome::new();
        crate::settings::reload_settings().unwrap();
        let db = Arc::new(Database::memory().unwrap());
        let service = ProxyService::new(db.clone());
        let official_auth = if exit_path == "ssot-no-login" {
            json!({})
        } else {
            json!({"tokens":{"refresh_token":"SYNTHETIC_OFFICIAL_LOGIN"}})
        };
        crate::codex_config::write_codex_live_atomic(&official_auth, None).unwrap();
        let cache_path = crate::codex_config::get_codex_config_path()
            .parent()
            .unwrap()
            .join("models_cache.json");
        crate::config::write_json_file(&cache_path, &json!({"models":[{"slug":"gpt-5.5","display_name":"Synthetic template","input_modalities":["text"],"supported_reasoning_levels":[],"default_reasoning_level":"medium"}]})).unwrap();
        let make_provider = |id: &str| {
            let config = format!("model_provider=\"synthetic\"\nmodel=\"synthetic-model\"\n[model_providers.synthetic]\nname=\"Synthetic\"\nbase_url=\"https://{id}.invalid/v1\"\nenv_key=\"SYNTHETIC_REMOTE_ENV\"\nwire_api=\"responses\"\nrequires_openai_auth=false\n");
            Provider::with_id(
                id.into(),
                format!("Synthetic {id}"),
                json!({"auth":{},"config":config,"modelCatalog":{"useRemoteCatalogUrl":true,"models":[{"model":format!("synthetic-{id}")}],"futureMetadata":"keep"}}),
                None,
            )
        };
        crate::codex_config::write_managed_env_key(
            "SYNTHETIC_REMOTE_ENV",
            "SYNTHETIC_PROVIDER_KEY",
        )
        .unwrap();
        let first = make_provider("a");
        db.save_provider("codex", &first).unwrap();
        db.set_current_provider("codex", "a").unwrap();
        crate::settings::set_current_provider(&AppType::Codex, Some("a")).unwrap();
        write_live_with_common_config(db.as_ref(), &AppType::Codex, &first).unwrap();
        let direct = service.read_codex_live().unwrap();
        assert_eq!(direct["auth"], official_auth);
        assert!(direct["config"]
            .as_str()
            .unwrap()
            .contains("https://a.invalid/v1/models?format=codex"));
        assert!(!direct["config"]
            .as_str()
            .unwrap()
            .contains("SYNTHETIC_PROVIDER_KEY"));
        service
            .backup_live_config_strict(&AppType::Codex)
            .await
            .unwrap();
        service
            .takeover_live_config_strict(&AppType::Codex)
            .await
            .unwrap();
        let taken = service.read_codex_live().unwrap();
        assert!(!taken["config"]
            .as_str()
            .unwrap()
            .contains("model_catalog_url"));
        service
            .restore_live_config_for_app_inner(&AppType::Codex)
            .await
            .unwrap();
        assert!(service.read_codex_live().unwrap()["config"]
            .as_str()
            .unwrap()
            .contains("https://a.invalid/v1/models?format=codex"));
        service
            .takeover_live_config_strict(&AppType::Codex)
            .await
            .unwrap();

        let second = make_provider("b");
        db.save_provider("codex", &second).unwrap();
        service
            .hot_switch_provider_inner("codex", "b")
            .await
            .unwrap();
        let catalog: Value =
            read_json_file(&crate::codex_config::get_codex_model_catalog_path()).unwrap();
        assert_eq!(catalog["models"][0]["slug"], "synthetic-b");
        assert!(!service.read_codex_live().unwrap()["config"]
            .as_str()
            .unwrap()
            .contains("model_catalog_url"));
        let backup = db.get_live_backup("codex").await.unwrap().unwrap();
        assert!(!backup.original_config.contains("SYNTHETIC_PROVIDER_KEY"));
        assert!(!backup.original_config.contains("model_catalog_url"));
        let mut proxy_config = db.get_proxy_config_for_app("codex").await.unwrap();
        proxy_config.enabled = true;
        db.update_proxy_config_for_app(proxy_config).await.unwrap();
        match exit_path {
            "rollback" => service
                .restore_live_config_for_app(&AppType::Codex)
                .await
                .unwrap(),
            "disable" => service.set_takeover_for_app("codex", false).await.unwrap(),
            "stop" => service.stop_with_restore().await.unwrap(),
            "exit" => service.stop_with_restore_keep_state().await.unwrap(),
            "crash" => service.recover_from_crash().await.unwrap(),
            "ssot" | "ssot-no-login" => {
                db.delete_all_live_backups().await.unwrap();
                service
                    .restore_live_config_for_app_with_fallback(&AppType::Codex)
                    .await
                    .unwrap();
            }
            _ => panic!("unknown test restore path"),
        }
        let restored = service.read_codex_live().unwrap();
        assert_eq!(restored["auth"], official_auth);
        assert!(restored["config"]
            .as_str()
            .unwrap()
            .contains("https://b.invalid/v1/models?format=codex"));
        assert!(!restored["config"]
            .as_str()
            .unwrap()
            .contains("https://a.invalid"));
        assert_eq!(
            crate::codex_config::read_managed_env_key("SYNTHETIC_REMOTE_ENV").as_deref(),
            Some("SYNTHETIC_PROVIDER_KEY")
        );
        let mut backfilled = restored;
        crate::codex_config::restore_codex_settings_for_backfill(
            &mut backfilled,
            &second.settings_config,
            false,
        )
        .unwrap();
        assert_eq!(
            backfilled["modelCatalog"],
            second.settings_config["modelCatalog"]
        );
        assert!(!backfilled["config"]
            .as_str()
            .unwrap()
            .contains("model_catalog_url"));
    }

    #[tokio::test]
    #[serial]
    async fn remote_catalog_restore_preserves_raw_legacy_snapshots() {
        let _home = TempHome::new();
        crate::settings::reload_settings().unwrap();
        let db = Arc::new(Database::memory().unwrap());
        let service = ProxyService::new(db);
        for config in [
            "# Keep custom local catalog\nmodel_catalog_json = \"/synthetic/manual.json\"\nmodel = \"manual-model\"\n",
            "# Keep custom remote catalog\nmodel_provider = \"manual\"\n[model_providers.manual]\nbase_url = \"https://synthetic.invalid/v1\"\nmodel_catalog_url = \"https://synthetic.invalid/custom-models\"\n",
        ] {
            let original = json!({"auth":{"OPENAI_API_KEY":"SYNTHETIC_LEGACY_KEY"},"config":config});
            for fallback in [false, true] {
                service.write_codex_live(&original).unwrap();
                service.backup_live_config_strict(&AppType::Codex).await.unwrap();
                service.write_codex_live(&json!({"auth":{},"config":"# Temporary proxy state\n"})).unwrap();
                if fallback {
                    service.restore_live_config_for_app_with_fallback(&AppType::Codex).await.unwrap();
                } else {
                    service.restore_live_config_for_app(&AppType::Codex).await.unwrap();
                }
                assert_eq!(service.read_codex_live().unwrap(), original);
            }
        }
    }

    #[tokio::test]
    #[serial]
    async fn local_auth_migrates_all_tools_without_importing_capabilities_and_revokes_on_exit() {
        let _home = TempHome::new();
        let db = Arc::new(Database::memory().unwrap());
        let service = ProxyService::new(db.clone());
        let original_claude = json!({"env":{"ANTHROPIC_API_KEY":"SYNTHETIC_CLAUDE_KEY"}});
        let original_codex = json!({"auth":{"OPENAI_API_KEY":"SYNTHETIC_CODEX_KEY"},"config":"model_provider = \"synthetic\"\n[model_providers.synthetic]\nbase_url = \"https://synthetic.invalid/v1\"\nenv_key = \"SYNTHETIC_ENV\"\nwire_api = \"responses\"\n"});
        let original_gemini = json!({"env":{"GEMINI_API_KEY":"SYNTHETIC_GEMINI_KEY"}});
        service.write_claude_live(&original_claude).unwrap();
        service.write_codex_live(&original_codex).unwrap();
        service.write_gemini_live(&original_gemini).unwrap();
        for (app, original) in [
            (AppType::Claude, &original_claude),
            (AppType::Codex, &original_codex),
            (AppType::Gemini, &original_gemini),
        ] {
            let provider = Provider::with_id(
                "synthetic".into(),
                "Synthetic".into(),
                original.clone(),
                None,
            );
            db.save_provider(app.as_str(), &provider).unwrap();
            db.set_current_provider(app.as_str(), "synthetic").unwrap();
            crate::settings::set_current_provider(&app, Some("synthetic")).unwrap();
            service.backup_live_config_strict(&app).await.unwrap();
            service.takeover_live_config_strict(&app).await.unwrap();
            assert!(service.detect_takeover_in_live_config_for_app(&app));
            service.sync_live_to_provider(&app).await.unwrap();
            service.backup_live_config_strict(&app).await.unwrap();
            let stored = db
                .get_provider_by_id("synthetic", app.as_str())
                .unwrap()
                .unwrap();
            assert_eq!(&stored.settings_config, original);
            let backup = db.get_live_backup(app.as_str()).await.unwrap().unwrap();
            assert!(!backup.original_config.contains(client_auth::TOKEN_PREFIX));
        }
        let codex = service.read_codex_live().unwrap();
        let mut oauth_during_takeover = codex.clone();
        oauth_during_takeover["auth"] = json!({"tokens":{"refresh_token":"SYNTHETIC_REFRESH"}});
        assert!(ProxyService::is_codex_live_taken_over(
            &oauth_during_takeover
        ));
        let doc: toml::Value = toml::from_str(codex["config"].as_str().unwrap()).unwrap();
        let provider = &doc["model_providers"]["synthetic"];
        assert!(provider.get("env_key").is_none());
        assert_eq!(provider["requires_openai_auth"].as_bool(), Some(false));
        assert_eq!(
            provider["experimental_bearer_token"].as_str(),
            Some(service.client_auth.token("codex").unwrap().as_str())
        );
        let claude = service.read_claude_live().unwrap();
        let token = claude["env"]["ANTHROPIC_API_KEY"]
            .as_str()
            .unwrap()
            .to_string();
        let restarted = ProxyService::new(db.clone());
        assert_eq!(restarted.client_auth.token("claude").unwrap(), token);
        let mut config = db.get_proxy_config_for_app("claude").await.unwrap();
        config.enabled = true;
        db.update_proxy_config_for_app(config).await.unwrap();
        service.set_takeover_for_app("claude", false).await.unwrap();
        assert!(!service.client_auth.accepts("claude", &token));
        assert_eq!(service.read_claude_live().unwrap(), original_claude);
        service.restore_live_configs().await.unwrap();
        assert!(!service.detect_takeover_in_live_configs());
    }

    #[tokio::test]
    #[serial]
    async fn local_auth_tcp_blocks_unauthorized_requests_and_forwards_only_provider_key() {
        use axum::{routing::post, Json, Router};
        use std::sync::atomic::{AtomicUsize, Ordering};
        let _home = TempHome::new();
        struct RestoreNetwork(Vec<(&'static str, Option<std::ffi::OsString>)>);
        impl Drop for RestoreNetwork {
            fn drop(&mut self) {
                for (name, value) in &self.0 {
                    if let Some(value) = value {
                        std::env::set_var(name, value);
                    } else {
                        std::env::remove_var(name);
                    }
                }
                let _ = crate::proxy::http_client::init(None);
            }
        }
        let _network = RestoreNetwork(
            ["NO_PROXY", "no_proxy"]
                .into_iter()
                .map(|name| (name, std::env::var_os(name)))
                .collect(),
        );
        std::env::set_var("NO_PROXY", "127.0.0.1,localhost,::1");
        std::env::set_var("no_proxy", "127.0.0.1,localhost,::1");
        crate::proxy::http_client::init(None).unwrap();
        let count = Arc::new(AtomicUsize::new(0));
        let seen = count.clone();
        let upstream = Router::new().route("/v1/messages", post(move |headers: axum::http::HeaderMap, Json(body): Json<Value>| {
            let seen = seen.clone();
            async move {
                assert_eq!(headers.get("authorization").unwrap(), "Bearer SYNTHETIC_UPSTREAM_KEY");
                assert!(!headers.values().any(|v| v.to_str().unwrap_or("").contains(client_auth::TOKEN_PREFIX)));
                seen.fetch_add(1, Ordering::SeqCst);
                if body["stream"] == true {
                    ([("content-type", "text/event-stream")], "event: message_start\ndata: {\"type\":\"message_start\",\"message\":{\"id\":\"synthetic\",\"type\":\"message\",\"role\":\"assistant\",\"model\":\"synthetic\",\"content\":[],\"usage\":{\"input_tokens\":1,\"output_tokens\":0}}}\n\nevent: message_stop\ndata: {\"type\":\"message_stop\"}\n\n".to_string())
                } else {
                    ([("content-type", "application/json")], json!({"id":"synthetic","type":"message","role":"assistant","model":"synthetic","content":[{"type":"text","text":"SYNTHETIC_OK"}],"stop_reason":"end_turn","usage":{"input_tokens":1,"output_tokens":1}}).to_string())
                }
            }
        }));
        let other_count = count.clone();
        let upstream = upstream.route("/*path", post(move |uri: axum::http::Uri, headers: axum::http::HeaderMap, Json(_body): Json<Value>| {
            let count = other_count.clone();
            async move {
                assert!(!headers.values().any(|v| v.to_str().unwrap_or("").contains(client_auth::TOKEN_PREFIX)));
                count.fetch_add(1, Ordering::SeqCst);
                if uri.path().contains("v1beta") {
                    assert_eq!(headers.get("x-goog-api-key").unwrap(), "SYNTHETIC_GEMINI_KEY");
                    Json(json!({"candidates":[{"content":{"parts":[{"text":"SYNTHETIC_OTHER_OK"}],"role":"model"},"finishReason":"STOP"}],"usageMetadata":{"promptTokenCount":1,"candidatesTokenCount":1,"totalTokenCount":2}}))
                } else {
                    assert_eq!(headers.get("authorization").unwrap(), "Bearer SYNTHETIC_CODEX_KEY");
                    Json(json!({"id":"synthetic","object":"response","model":"synthetic","output":[{"type":"message","role":"assistant","content":[{"type":"output_text","text":"SYNTHETIC_OTHER_OK"}]}],"choices":[{"index":0,"message":{"role":"assistant","content":"SYNTHETIC_OTHER_OK"},"finish_reason":"stop"}],"usage":{"input_tokens":1,"output_tokens":1,"prompt_tokens":1,"completion_tokens":1}}))
                }
            }
        }));
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let upstream_task = tokio::spawn(async move {
            axum::serve(listener, upstream).await.unwrap();
        });
        let db = Arc::new(Database::memory().unwrap());
        let provider = Provider::with_id(
            "synthetic".into(),
            "Synthetic".into(),
            json!({"env":{"ANTHROPIC_BASE_URL":format!("http://{address}"),"ANTHROPIC_AUTH_TOKEN":"SYNTHETIC_UPSTREAM_KEY"}}),
            None,
        );
        db.save_provider("claude", &provider).unwrap();
        db.set_current_provider("claude", "synthetic").unwrap();
        crate::settings::set_current_provider(&AppType::Claude, Some("synthetic")).unwrap();
        for (app, settings) in [
            (
                "codex",
                json!({"auth":{"OPENAI_API_KEY":"SYNTHETIC_CODEX_KEY"},"config":format!("model_provider = \"synthetic\"\n[model_providers.synthetic]\nbase_url = \"http://{address}/v1\"\nwire_api = \"responses\"\n")}),
            ),
            (
                "gemini",
                json!({"env":{"GOOGLE_GEMINI_BASE_URL":format!("http://{address}"),"GEMINI_API_KEY":"SYNTHETIC_GEMINI_KEY"}}),
            ),
        ] {
            db.save_provider(
                app,
                &Provider::with_id("synthetic".into(), "Synthetic".into(), settings, None),
            )
            .unwrap();
            db.set_current_provider(app, "synthetic").unwrap();
            crate::settings::set_current_provider(
                &AppType::from_str(app).unwrap(),
                Some("synthetic"),
            )
            .unwrap();
        }
        let auth = Arc::new(ClientAuth::default());
        let token = auth.token("claude").unwrap();
        let config = ProxyConfig {
            listen_port: 0,
            ..Default::default()
        };
        let server = ProxyServer::new(config, db.clone(), None, Arc::from("SYNTHETIC_IMAGE_TOKEN"))
            .with_client_auth(auth.clone());
        let info = server.start().await.unwrap();
        let client = reqwest::Client::builder().no_proxy().build().unwrap();
        let url = format!("http://127.0.0.1:{}/v1/messages", info.port);
        for credential in [None, Some("PROXY_MANAGED"), Some("SYNTHETIC_FORGED")] {
            let mut request = client
                .post(&url)
                .json(&json!({"model":"synthetic","max_tokens":16,"messages":[]}));
            if let Some(token) = credential {
                request = request.bearer_auth(token);
            }
            assert_eq!(
                request.send().await.unwrap().status(),
                reqwest::StatusCode::UNAUTHORIZED
            );
        }
        assert_eq!(count.load(Ordering::SeqCst), 0);
        for stream in [false, true] {
            let response = client.post(&url).bearer_auth(&token).json(&json!({"model":"synthetic","max_tokens":16,"messages":[{"role":"user","content":"synthetic"}],"stream":stream})).send().await.unwrap();
            assert_eq!(response.status(), reqwest::StatusCode::OK);
            let body = response.text().await.unwrap();
            assert!(body.contains(if stream {
                "message_stop"
            } else {
                "SYNTHETIC_OK"
            }));
        }
        assert_eq!(count.load(Ordering::SeqCst), 2);
        for (app, path, body) in [
            (
                "codex",
                "/v1/chat/completions",
                json!({"model":"synthetic","messages":[{"role":"user","content":"synthetic"}]}),
            ),
            (
                "codex",
                "/v1/responses",
                json!({"model":"synthetic","input":"synthetic"}),
            ),
            (
                "codex",
                "/v1/responses/compact",
                json!({"model":"synthetic","input":[]}),
            ),
            (
                "gemini",
                "/v1beta/models/synthetic:generateContent",
                json!({"contents":[{"parts":[{"text":"synthetic"}]}]}),
            ),
        ] {
            let url = format!("http://127.0.0.1:{}{path}", info.port);
            let no_auth = client.post(&url).json(&body).send().await.unwrap();
            assert_eq!(no_auth.status(), reqwest::StatusCode::UNAUTHORIZED);
            let token = auth.token(app).unwrap();
            let request = client.post(&url).json(&body);
            let request = if app == "gemini" {
                request.header("x-goog-api-key", token)
            } else {
                request.bearer_auth(token)
            };
            let response = request.send().await.unwrap();
            let status = response.status();
            let response_body = response.text().await.unwrap();
            assert_eq!(status, reqwest::StatusCode::OK, "{path}: {response_body}");
            assert!(response_body.contains("SYNTHETIC_OTHER_OK"));
        }
        assert_eq!(count.load(Ordering::SeqCst), 6);
        server.stop().await.unwrap();
        upstream_task.abort();
    }

    #[test]
    fn update_toml_base_url_updates_active_model_provider_base_url() {
        let input = r#"
model_provider = "any"
model = "gpt-5.1-codex"
disable_response_storage = true

[model_providers.any]
name = "any"
base_url = "https://anyrouter.top/v1"
wire_api = "responses"
requires_openai_auth = false
"#;

        let new_url = "http://127.0.0.1:5000/v1";
        let output = ProxyService::update_toml_base_url(input, new_url);

        let parsed: toml::Value =
            toml::from_str(&output).expect("updated config should be valid TOML");

        let base_url = parsed
            .get("model_providers")
            .and_then(|v| v.get("any"))
            .and_then(|v| v.get("base_url"))
            .and_then(|v| v.as_str())
            .expect("model_providers.any.base_url should exist");

        assert_eq!(base_url, new_url);
        assert!(
            parsed.get("base_url").is_none(),
            "should not write top-level base_url"
        );

        let wire_api = parsed
            .get("model_providers")
            .and_then(|v| v.get("any"))
            .and_then(|v| v.get("wire_api"))
            .and_then(|v| v.as_str())
            .expect("model_providers.any.wire_api should exist");
        assert_eq!(wire_api, "responses");
    }

    #[tokio::test]
    #[serial]
    async fn codex_fallback_cleanup_removes_stale_image_token_without_backup_or_ssot() {
        let _home = TempHome::new();
        crate::settings::reload_settings().expect("reload settings");
        let mut settings = crate::settings::get_settings();
        settings.codex_config_dir = Some(
            _home
                .dir
                .path()
                .join("isolated-codex")
                .to_string_lossy()
                .into_owned(),
        );
        settings.current_provider_codex = None;
        crate::settings::update_settings(settings).expect("isolate Codex home");

        let db = Arc::new(Database::memory().expect("init db"));
        db.clear_current_provider("codex")
            .expect("clear default Codex provider");
        let service = ProxyService::new(db);
        service
            .write_codex_live(&json!({
                "auth": {
                    "OPENAI_API_KEY": PROXY_TOKEN_PLACEHOLDER
                },
                "config": r#"model_provider = "vendor"

[model_providers.vendor]
base_url = "http://127.0.0.1:15721/v1"
http_headers = { X-Tuzi-Image-Token = "stale-token", X-User-Header = "keep" }
"#
            }))
            .expect("seed taken-over Codex live config");

        service
            .restore_live_config_for_app_with_fallback(&AppType::Codex)
            .await
            .expect("fallback cleanup");

        let live = service.read_codex_live().expect("read cleaned live config");
        assert!(
            live.get("auth")
                .and_then(|auth| auth.get("OPENAI_API_KEY"))
                .is_none(),
            "cleaned live config: {live}"
        );
        let parsed: toml::Value = toml::from_str(
            live.get("config")
                .and_then(Value::as_str)
                .expect("config text"),
        )
        .expect("valid TOML");
        let provider = parsed
            .get("model_providers")
            .and_then(|providers| providers.get("vendor"))
            .expect("vendor provider");
        assert!(provider.get("base_url").is_none());
        let headers = provider
            .get("http_headers")
            .and_then(toml::Value::as_table)
            .expect("user headers retained");
        assert!(headers.get("X-Tuzi-Image-Token").is_none());
        assert_eq!(
            headers.get("X-User-Header").and_then(toml::Value::as_str),
            Some("keep")
        );
    }

    #[test]
    fn update_toml_base_url_falls_back_to_top_level_base_url() {
        let input = r#"
model = "gpt-5.1-codex"
"#;

        let new_url = "http://127.0.0.1:5000/v1";
        let output = ProxyService::update_toml_base_url(input, new_url);

        let parsed: toml::Value =
            toml::from_str(&output).expect("updated config should be valid TOML");

        let base_url = parsed
            .get("base_url")
            .and_then(|v| v.as_str())
            .expect("base_url should exist");

        assert_eq!(base_url, new_url);
    }

    #[tokio::test]
    #[serial]
    async fn sync_claude_token_does_not_add_anthropic_api_key() {
        let _home = TempHome::new();
        crate::settings::reload_settings().expect("reload settings");

        let db = Arc::new(Database::memory().expect("init db"));
        let service = ProxyService::new(db.clone());

        let provider = Provider::with_id(
            "p1".to_string(),
            "P1".to_string(),
            json!({
                "env": {
                    "ANTHROPIC_BASE_URL": "https://api.anthropic.com",
                    "ANTHROPIC_AUTH_TOKEN": "stale"
                }
            }),
            None,
        );
        db.save_provider("claude", &provider)
            .expect("save provider");
        db.set_current_provider("claude", "p1")
            .expect("set current provider");

        let live_config = json!({
            "env": {
                "ANTHROPIC_AUTH_TOKEN": "fresh"
            }
        });

        service
            .sync_live_config_to_provider(&AppType::Claude, &live_config)
            .await
            .expect("sync");

        let updated = db
            .get_provider_by_id("p1", "claude")
            .expect("get provider")
            .expect("provider exists");
        let env = updated
            .settings_config
            .get("env")
            .and_then(|v| v.as_object())
            .expect("env object");

        assert_eq!(
            env.get("ANTHROPIC_AUTH_TOKEN").and_then(|v| v.as_str()),
            Some("fresh")
        );
        assert!(
            !env.contains_key("ANTHROPIC_API_KEY"),
            "should not add ANTHROPIC_API_KEY when absent"
        );
    }

    #[tokio::test]
    #[serial]
    async fn sync_claude_token_respects_existing_api_key_field() {
        let _home = TempHome::new();
        crate::settings::reload_settings().expect("reload settings");

        let db = Arc::new(Database::memory().expect("init db"));
        let service = ProxyService::new(db.clone());

        let provider = Provider::with_id(
            "p1".to_string(),
            "P1".to_string(),
            json!({
                "env": {
                    "ANTHROPIC_BASE_URL": "https://api.anthropic.com",
                    "ANTHROPIC_API_KEY": "stale"
                }
            }),
            None,
        );
        db.save_provider("claude", &provider)
            .expect("save provider");
        db.set_current_provider("claude", "p1")
            .expect("set current provider");

        let live_config = json!({
            "env": {
                "ANTHROPIC_AUTH_TOKEN": "fresh"
            }
        });

        service
            .sync_live_config_to_provider(&AppType::Claude, &live_config)
            .await
            .expect("sync");

        let updated = db
            .get_provider_by_id("p1", "claude")
            .expect("get provider")
            .expect("provider exists");
        let env = updated
            .settings_config
            .get("env")
            .and_then(|v| v.as_object())
            .expect("env object");

        assert_eq!(
            env.get("ANTHROPIC_API_KEY").and_then(|v| v.as_str()),
            Some("fresh")
        );
        assert!(
            !env.contains_key("ANTHROPIC_AUTH_TOKEN"),
            "should not add ANTHROPIC_AUTH_TOKEN when absent"
        );
    }

    #[tokio::test]
    #[serial]
    async fn switch_proxy_target_updates_live_backup_when_taken_over() {
        let _home = TempHome::new();
        crate::settings::reload_settings().expect("reload settings");

        let db = Arc::new(Database::memory().expect("init db"));
        let service = ProxyService::new(db.clone());

        let provider_a = Provider::with_id(
            "a".to_string(),
            "A".to_string(),
            json!({
                "env": {
                    "ANTHROPIC_API_KEY": "a-key"
                }
            }),
            None,
        );
        let provider_b = Provider::with_id(
            "b".to_string(),
            "B".to_string(),
            json!({
                "env": {
                    "ANTHROPIC_API_KEY": "b-key"
                }
            }),
            None,
        );
        db.save_provider("claude", &provider_a)
            .expect("save provider a");
        db.save_provider("claude", &provider_b)
            .expect("save provider b");
        db.set_current_provider("claude", "a")
            .expect("set current provider");

        // 模拟"已接管"状态：存在 Live 备份（内容不重要，会被热切换更新）
        db.save_live_backup("claude", "{\"env\":{}}")
            .await
            .expect("seed live backup");

        service
            .switch_proxy_target("claude", "b")
            .await
            .expect("switch proxy target");

        // 断言：本地 settings 的 current provider 已同步
        assert_eq!(
            crate::settings::get_current_provider(&AppType::Claude).as_deref(),
            Some("b")
        );

        // 断言：Live 备份已更新为目标供应商配置（用于 stop_with_restore 恢复）
        let backup = db
            .get_live_backup("claude")
            .await
            .expect("get live backup")
            .expect("backup exists");
        let expected = serde_json::to_string(&provider_b.settings_config).expect("serialize");
        assert_eq!(backup.original_config, expected);
    }

    #[tokio::test]
    #[serial]
    async fn hot_switch_provider_updates_claude_live_while_preserving_takeover_fields() {
        let _home = TempHome::new();
        crate::settings::reload_settings().expect("reload settings");

        let db = Arc::new(Database::memory().expect("init db"));
        let service = ProxyService::new(db.clone());

        let provider_a = Provider::with_id(
            "a".to_string(),
            "A".to_string(),
            json!({
                "env": {
                    "ANTHROPIC_API_KEY": "a-key",
                    "ANTHROPIC_BASE_URL": "https://api.a.example",
                    "ANTHROPIC_MODEL": "claude-old"
                },
                "permissions": { "allow": ["Bash"] }
            }),
            None,
        );
        let provider_b = Provider::with_id(
            "b".to_string(),
            "B".to_string(),
            json!({
                "env": {
                    "ANTHROPIC_API_KEY": "b-key",
                    "ANTHROPIC_BASE_URL": "https://api.b.example",
                    "ANTHROPIC_MODEL": "claude-new"
                },
                "permissions": { "allow": ["Read"] }
            }),
            None,
        );

        db.save_provider("claude", &provider_a)
            .expect("save provider a");
        db.save_provider("claude", &provider_b)
            .expect("save provider b");
        db.set_current_provider("claude", "a")
            .expect("set current provider");
        crate::settings::set_current_provider(&AppType::Claude, Some("a"))
            .expect("set local current provider");
        db.save_live_backup(
            "claude",
            &serde_json::to_string(&provider_a.settings_config).expect("serialize provider a"),
        )
        .await
        .expect("seed live backup");
        service
            .write_claude_live(&json!({
                "env": {
                    "ANTHROPIC_BASE_URL": "http://127.0.0.1:15721",
                    "ANTHROPIC_API_KEY": PROXY_TOKEN_PLACEHOLDER,
                    "ANTHROPIC_MODEL": "stale-model"
                },
                "permissions": { "allow": ["Bash"] }
            }))
            .expect("seed taken-over live file");

        service
            .hot_switch_provider("claude", "b")
            .await
            .expect("hot switch provider");

        let live = service.read_claude_live().expect("read live config");
        assert_eq!(
            live.get("permissions"),
            provider_b.settings_config.get("permissions"),
            "provider-derived live settings should be refreshed"
        );
        assert_eq!(
            live.get("env")
                .and_then(|env| env.get("ANTHROPIC_API_KEY"))
                .and_then(|v| v.as_str()),
            Some(service.client_auth.token("claude").unwrap().as_str()),
            "takeover capability should be refreshed"
        );
        assert_eq!(
            live.get("env")
                .and_then(|env| env.get("ANTHROPIC_BASE_URL"))
                .and_then(|v| v.as_str()),
            Some("http://127.0.0.1:15721"),
            "takeover proxy URL should remain active"
        );
        assert!(
            live.get("env")
                .and_then(|env| env.get("ANTHROPIC_MODEL"))
                .is_none(),
            "Claude model override fields should be removed in takeover mode"
        );

        let backup = db
            .get_live_backup("claude")
            .await
            .expect("get live backup")
            .expect("backup exists");
        let expected = serde_json::to_string(&provider_b.settings_config).expect("serialize");
        assert_eq!(backup.original_config, expected);
    }

    #[tokio::test]
    #[serial]
    async fn hot_switch_provider_serializes_same_app_switches() {
        use tokio::time::{sleep, Duration};

        let _home = TempHome::new();
        crate::settings::reload_settings().expect("reload settings");

        let db = Arc::new(Database::memory().expect("init db"));
        let service = ProxyService::new(db.clone());

        let provider_a = Provider::with_id(
            "a".to_string(),
            "A".to_string(),
            json!({ "env": { "ANTHROPIC_API_KEY": "a-key" } }),
            None,
        );
        let provider_b = Provider::with_id(
            "b".to_string(),
            "B".to_string(),
            json!({ "env": { "ANTHROPIC_API_KEY": "b-key" } }),
            None,
        );
        let provider_c = Provider::with_id(
            "c".to_string(),
            "C".to_string(),
            json!({ "env": { "ANTHROPIC_API_KEY": "c-key" } }),
            None,
        );

        db.save_provider("claude", &provider_a)
            .expect("save provider a");
        db.save_provider("claude", &provider_b)
            .expect("save provider b");
        db.save_provider("claude", &provider_c)
            .expect("save provider c");
        db.set_current_provider("claude", "a")
            .expect("set current provider");
        crate::settings::set_current_provider(&AppType::Claude, Some("a"))
            .expect("set local current provider");
        db.save_live_backup("claude", "{\"env\":{}}")
            .await
            .expect("seed live backup");

        let guard = service.lock_switch_for_test("claude").await;
        let service_for_b = service.clone();
        let service_for_c = service.clone();

        let switch_b = tokio::spawn(async move {
            service_for_b
                .hot_switch_provider("claude", "b")
                .await
                .expect("switch to b")
        });
        sleep(Duration::from_millis(20)).await;
        let switch_c = tokio::spawn(async move {
            service_for_c
                .hot_switch_provider("claude", "c")
                .await
                .expect("switch to c")
        });

        sleep(Duration::from_millis(20)).await;
        drop(guard);

        let outcome_b = switch_b.await.expect("join switch b");
        let outcome_c = switch_c.await.expect("join switch c");
        assert!(outcome_b.logical_target_changed);
        assert!(outcome_c.logical_target_changed);

        assert_eq!(
            crate::settings::get_effective_current_provider(&db, &AppType::Claude)
                .expect("effective current"),
            Some("c".to_string())
        );
        assert_eq!(
            crate::settings::get_current_provider(&AppType::Claude).as_deref(),
            Some("c")
        );
        assert_eq!(
            db.get_current_provider("claude").expect("db current"),
            Some("c".to_string())
        );

        let backup = db
            .get_live_backup("claude")
            .await
            .expect("get live backup")
            .expect("backup exists");
        let expected = serde_json::to_string(&provider_c.settings_config).expect("serialize");
        assert_eq!(backup.original_config, expected);
    }

    #[tokio::test]
    #[serial]
    async fn restore_waits_for_hot_switch_and_restores_latest_backup() {
        use tokio::time::{sleep, Duration};

        let _home = TempHome::new();
        crate::settings::reload_settings().expect("reload settings");

        let db = Arc::new(Database::memory().expect("init db"));
        let service = ProxyService::new(db.clone());

        let provider_a = Provider::with_id(
            "a".to_string(),
            "A".to_string(),
            json!({ "env": { "ANTHROPIC_API_KEY": "a-key" } }),
            None,
        );
        let provider_b = Provider::with_id(
            "b".to_string(),
            "B".to_string(),
            json!({ "env": { "ANTHROPIC_API_KEY": "b-key" } }),
            None,
        );

        db.save_provider("claude", &provider_a)
            .expect("save provider a");
        db.save_provider("claude", &provider_b)
            .expect("save provider b");
        db.set_current_provider("claude", "a")
            .expect("set current provider");
        crate::settings::set_current_provider(&AppType::Claude, Some("a"))
            .expect("set local current provider");
        db.save_live_backup(
            "claude",
            &serde_json::to_string(&provider_a.settings_config).expect("serialize provider a"),
        )
        .await
        .expect("seed live backup");
        service
            .write_claude_live(&json!({ "env": { "ANTHROPIC_API_KEY": "stale" } }))
            .expect("seed live file");

        let guard = service.lock_switch_for_test("claude").await;
        let service_for_switch = service.clone();
        let service_for_restore = service.clone();

        let switch_to_b = tokio::spawn(async move {
            service_for_switch
                .hot_switch_provider("claude", "b")
                .await
                .expect("switch to b")
        });
        sleep(Duration::from_millis(20)).await;
        let restore = tokio::spawn(async move {
            service_for_restore
                .restore_live_config_for_app_with_fallback(&AppType::Claude)
                .await
                .expect("restore claude live")
        });

        sleep(Duration::from_millis(20)).await;
        drop(guard);

        let outcome = switch_to_b.await.expect("join switch");
        restore.await.expect("join restore");
        assert!(outcome.logical_target_changed);

        assert_eq!(
            crate::settings::get_effective_current_provider(&db, &AppType::Claude)
                .expect("effective current"),
            Some("b".to_string())
        );

        let backup = db
            .get_live_backup("claude")
            .await
            .expect("get live backup")
            .expect("backup exists");
        let expected = serde_json::to_string(&provider_b.settings_config).expect("serialize");
        assert_eq!(backup.original_config, expected);
        assert_eq!(
            service.read_claude_live().expect("read live"),
            provider_b.settings_config
        );
    }

    #[tokio::test]
    #[serial]
    async fn update_live_backup_from_provider_applies_claude_common_config() {
        let _home = TempHome::new();
        crate::settings::reload_settings().expect("reload settings");

        let db = Arc::new(Database::memory().expect("init db"));
        db.set_config_snippet(
            "claude",
            Some(
                serde_json::json!({
                    "includeCoAuthoredBy": false
                })
                .to_string(),
            ),
        )
        .expect("set common config snippet");

        let service = ProxyService::new(db.clone());

        let mut provider = Provider::with_id(
            "p1".to_string(),
            "P1".to_string(),
            json!({
                "env": {
                    "ANTHROPIC_AUTH_TOKEN": "token",
                    "ANTHROPIC_BASE_URL": "https://claude.example"
                }
            }),
            None,
        );
        provider.meta = Some(ProviderMeta {
            common_config_enabled: Some(true),
            ..Default::default()
        });

        service
            .update_live_backup_from_provider("claude", &provider)
            .await
            .expect("update live backup");

        let backup = db
            .get_live_backup("claude")
            .await
            .expect("get live backup")
            .expect("backup exists");
        let stored: Value =
            serde_json::from_str(&backup.original_config).expect("parse backup json");

        assert_eq!(
            stored.get("includeCoAuthoredBy").and_then(|v| v.as_bool()),
            Some(false),
            "common config should be applied into Claude restore backup"
        );
    }

    #[tokio::test]
    #[serial]
    async fn update_live_backup_from_provider_applies_codex_common_config() {
        let _home = TempHome::new();
        crate::settings::reload_settings().expect("reload settings");

        let db = Arc::new(Database::memory().expect("init db"));
        db.set_config_snippet(
            "codex",
            Some("disable_response_storage = true\n".to_string()),
        )
        .expect("set common config snippet");

        let service = ProxyService::new(db.clone());

        let mut provider = Provider::with_id(
            "p1".to_string(),
            "P1".to_string(),
            json!({
                "auth": {
                    "OPENAI_API_KEY": "token"
                },
                "config": r#"model_provider = "any"
model = "gpt-5"

[model_providers.any]
base_url = "https://codex.example/v1"
"#
            }),
            None,
        );
        provider.meta = Some(ProviderMeta {
            common_config_enabled: Some(true),
            ..Default::default()
        });

        service
            .update_live_backup_from_provider("codex", &provider)
            .await
            .expect("update live backup");

        let backup = db
            .get_live_backup("codex")
            .await
            .expect("get live backup")
            .expect("backup exists");
        let stored: Value =
            serde_json::from_str(&backup.original_config).expect("parse backup json");
        let config = stored
            .get("config")
            .and_then(|v| v.as_str())
            .expect("config string");

        assert!(
            config.contains("disable_response_storage = true"),
            "common config should be applied into Codex restore backup"
        );
    }

    #[tokio::test]
    #[serial]
    async fn update_live_backup_from_provider_preserves_codex_mcp_servers() {
        let _home = TempHome::new();
        crate::settings::reload_settings().expect("reload settings");

        let db = Arc::new(Database::memory().expect("init db"));
        let service = ProxyService::new(db.clone());

        db.save_live_backup(
            "codex",
            &serde_json::to_string(&json!({
                "auth": {
                    "OPENAI_API_KEY": "old-token"
                },
                "config": r#"model_provider = "any"
model = "gpt-4"

[model_providers.any]
base_url = "https://old.example/v1"

[mcp_servers.echo]
command = "npx"
args = ["echo-server"]
"#
            }))
            .expect("serialize seed backup"),
        )
        .await
        .expect("seed live backup");

        let provider = Provider::with_id(
            "p2".to_string(),
            "P2".to_string(),
            json!({
                "auth": {
                    "OPENAI_API_KEY": "new-token"
                },
                "config": r#"model_provider = "any"
model = "gpt-5"

[model_providers.any]
base_url = "https://new.example/v1"
"#
            }),
            None,
        );

        service
            .update_live_backup_from_provider("codex", &provider)
            .await
            .expect("update live backup");

        let backup = db
            .get_live_backup("codex")
            .await
            .expect("get live backup")
            .expect("backup exists");
        let stored: Value =
            serde_json::from_str(&backup.original_config).expect("parse backup json");
        let config = stored
            .get("config")
            .and_then(|v| v.as_str())
            .expect("config string");

        assert!(
            config.contains("[mcp_servers.echo]"),
            "existing Codex MCP section should survive proxy hot-switch backup update"
        );
        assert!(
            config.contains("https://new.example/v1"),
            "provider-specific base_url should still update to the new provider"
        );
    }

    #[tokio::test]
    #[serial]
    async fn hot_switch_codex_provider_keeps_model_provider_stable_in_backup_and_restore() {
        let _home = TempHome::new();
        crate::settings::reload_settings().expect("reload settings");

        let db = Arc::new(Database::memory().expect("init db"));
        let service = ProxyService::new(db.clone());

        let provider_a = Provider::with_id(
            "a".to_string(),
            "RightCode".to_string(),
            json!({
                "auth": {
                    "OPENAI_API_KEY": "rightcode-key"
                },
                "config": r#"model_provider = "rightcode"
model = "gpt-5.4"

[model_providers.rightcode]
name = "RightCode"
base_url = "https://rightcode.example/v1"
wire_api = "responses"
requires_openai_auth = false
"#
            }),
            None,
        );
        let provider_b = Provider::with_id(
            "b".to_string(),
            "AiHubMix".to_string(),
            json!({
                "auth": {
                    "OPENAI_API_KEY": "aihubmix-key"
                },
                "config": r#"model_provider = "aihubmix"
model = "gpt-5.4"

[model_providers.aihubmix]
name = "AiHubMix"
base_url = "https://aihubmix.example/v1"
wire_api = "responses"
requires_openai_auth = false
"#
            }),
            None,
        );

        db.save_provider("codex", &provider_a)
            .expect("save provider a");
        db.save_provider("codex", &provider_b)
            .expect("save provider b");
        db.set_current_provider("codex", "a")
            .expect("set current provider");
        crate::settings::set_current_provider(&AppType::Codex, Some("a"))
            .expect("set local current provider");
        db.save_live_backup(
            "codex",
            &serde_json::to_string(&provider_a.settings_config).expect("serialize provider a"),
        )
        .await
        .expect("seed live backup");
        service
            .write_codex_live(&json!({
                "auth": {
                    "OPENAI_API_KEY": PROXY_TOKEN_PLACEHOLDER
                },
                "config": r#"model_provider = "rightcode"
model = "gpt-5.4"

[model_providers.rightcode]
name = "RightCode"
base_url = "http://127.0.0.1:15721/v1"
wire_api = "responses"
requires_openai_auth = false
"#
            }))
            .expect("seed taken-over Codex live config");

        service
            .hot_switch_provider("codex", "b")
            .await
            .expect("hot switch Codex provider");

        let migrated = db
            .get_provider_by_id("b", "codex")
            .expect("read migrated provider")
            .expect("migrated provider exists");
        let migrated_env_key = migrated
            .settings_config
            .get("config")
            .and_then(Value::as_str)
            .and_then(crate::codex_config::extract_codex_env_key)
            .expect("hot switch should migrate the provider env key");
        assert_eq!(
            crate::codex_config::read_managed_env_key(&migrated_env_key).as_deref(),
            Some("aihubmix-key")
        );

        let backup = db
            .get_live_backup("codex")
            .await
            .expect("get live backup")
            .expect("backup exists");
        let stored: Value =
            serde_json::from_str(&backup.original_config).expect("parse backup json");
        let backup_config = stored
            .get("config")
            .and_then(|v| v.as_str())
            .expect("backup config string");
        let parsed_backup: toml::Value =
            toml::from_str(backup_config).expect("parse backup config");
        assert_eq!(
            parsed_backup.get("model_provider").and_then(|v| v.as_str()),
            Some("rightcode"),
            "provider-derived restore backup should retain stable Codex model_provider"
        );
        let backup_model_providers = parsed_backup
            .get("model_providers")
            .and_then(|v| v.as_table())
            .expect("backup model_providers");
        assert!(backup_model_providers.get("aihubmix").is_none());
        assert_eq!(
            backup_model_providers
                .get("rightcode")
                .and_then(|v| v.get("base_url"))
                .and_then(|v| v.as_str()),
            Some("https://aihubmix.example/v1"),
            "stable provider id should point at the hot-switched provider endpoint"
        );

        service
            .restore_live_config_for_app_with_fallback(&AppType::Codex)
            .await
            .expect("restore Codex live config");

        let live = service.read_codex_live().expect("read Codex live config");
        let live_config = live
            .get("config")
            .and_then(|v| v.as_str())
            .expect("live config string");
        let parsed_live: toml::Value = toml::from_str(live_config).expect("parse live config");
        assert_eq!(
            parsed_live.get("model_provider").and_then(|v| v.as_str()),
            Some("rightcode"),
            "restored Codex live config should not switch history buckets"
        );
        assert_eq!(
            live.get("auth")
                .and_then(|auth| auth.get("OPENAI_API_KEY"))
                .and_then(|v| v.as_str()),
            Some("aihubmix-key"),
            "restore should still use the hot-switched provider auth"
        );
    }

    #[tokio::test]
    #[serial]
    async fn update_live_backup_from_provider_keeps_new_codex_mcp_entries_on_conflict() {
        let _home = TempHome::new();
        crate::settings::reload_settings().expect("reload settings");

        let db = Arc::new(Database::memory().expect("init db"));
        let service = ProxyService::new(db.clone());

        db.save_live_backup(
            "codex",
            &serde_json::to_string(&json!({
                "auth": {
                    "OPENAI_API_KEY": "old-token"
                },
                "config": r#"[mcp_servers.shared]
command = "old-command"

[mcp_servers.legacy]
command = "legacy-command"
"#
            }))
            .expect("serialize seed backup"),
        )
        .await
        .expect("seed live backup");

        let provider = Provider::with_id(
            "p2".to_string(),
            "P2".to_string(),
            json!({
                "auth": {
                    "OPENAI_API_KEY": "new-token"
                },
                "config": r#"[mcp_servers.shared]
command = "new-command"

[mcp_servers.latest]
command = "latest-command"
"#
            }),
            None,
        );

        service
            .update_live_backup_from_provider("codex", &provider)
            .await
            .expect("update live backup");

        let backup = db
            .get_live_backup("codex")
            .await
            .expect("get live backup")
            .expect("backup exists");
        let stored: Value =
            serde_json::from_str(&backup.original_config).expect("parse backup json");
        let config = stored
            .get("config")
            .and_then(|v| v.as_str())
            .expect("config string");
        let parsed: toml::Value = toml::from_str(config).expect("parse merged codex config");

        let mcp_servers = parsed
            .get("mcp_servers")
            .expect("mcp_servers should be present");
        assert_eq!(
            mcp_servers
                .get("shared")
                .and_then(|v| v.get("command"))
                .and_then(|v| v.as_str()),
            Some("new-command"),
            "new provider/common-config MCP definition should win on conflict"
        );
        assert_eq!(
            mcp_servers
                .get("legacy")
                .and_then(|v| v.get("command"))
                .and_then(|v| v.as_str()),
            Some("legacy-command"),
            "backup-only MCP entries should still be preserved"
        );
        assert_eq!(
            mcp_servers
                .get("latest")
                .and_then(|v| v.get("command"))
                .and_then(|v| v.as_str()),
            Some("latest-command"),
            "new MCP entries should remain in the restore backup"
        );
    }

    #[tokio::test]
    #[serial]
    async fn restore_keeps_live_codex_oauth_login_and_restores_backup_config() {
        let _home = TempHome::new();
        crate::settings::reload_settings().expect("reload settings");

        let db = Arc::new(Database::memory().expect("init db"));
        let service = ProxyService::new(db.clone());
        db.save_live_backup(
            "codex",
            &serde_json::to_string(&json!({
                "auth": { "OPENAI_API_KEY": "sk-third-party" },
                "config": r#"model_provider = "any"

[model_providers.any]
base_url = "https://third.example/v1"
env_key = "TUZI_TEST_CODEX_API_KEY"
wire_api = "responses"
requires_openai_auth = false
"#
            }))
            .expect("serialize backup"),
        )
        .await
        .expect("seed backup");
        crate::codex_config::write_codex_live_atomic(
            &json!({
                "auth_mode": "chatgpt",
                "OPENAI_API_KEY": null,
                "tokens": { "refresh_token": "live-refresh-token" }
            }),
            Some("model_provider = \"any\"\n"),
        )
        .expect("seed live Codex files");

        service
            .restore_live_config_for_app_with_fallback(&AppType::Codex)
            .await
            .expect("restore Codex");

        let live = service.read_codex_live().expect("read live Codex");
        assert_eq!(
            live.pointer("/auth/tokens/refresh_token")
                .and_then(Value::as_str),
            Some("live-refresh-token")
        );
        let config = live
            .get("config")
            .and_then(Value::as_str)
            .expect("restored config");
        assert!(config.contains("https://third.example/v1"));
        assert!(config.contains("TUZI_TEST_CODEX_API_KEY"));
        assert!(
            !config.contains("sk-third-party"),
            "provider credentials must not be exposed in config.toml"
        );
    }

    #[tokio::test]
    #[serial]
    async fn restore_preserves_refreshed_codex_login_without_retaining_proxy_credentials() {
        let _home = TempHome::new();
        crate::settings::reload_settings().unwrap();
        let db = Arc::new(Database::memory().unwrap());
        let service = ProxyService::new(db.clone());
        let latest_auth = json!({
            "auth_mode": "chatgpt",
            "tokens": {"refresh_token": "SYNTHETIC_NEW_LOGIN"},
            "last_refresh": "SYNTHETIC_REFRESH_MARK"
        });
        let config = "model_provider = \"synthetic\"\n";
        for proxy_key in [
            PROXY_TOKEN_PLACEHOLDER.to_string(),
            service.client_auth.token("codex").unwrap(),
        ] {
            for fallback in [false, true] {
                db.save_live_backup(
                    "codex",
                    &json!({
                        "auth": {"tokens": {"refresh_token": "SYNTHETIC_OLD_LOGIN"}},
                        "config": config
                    })
                    .to_string(),
                )
                .await
                .unwrap();
                let mut taken_auth = latest_auth.clone();
                taken_auth["OPENAI_API_KEY"] = json!(proxy_key);
                service
                    .write_codex_live(&json!({"auth": taken_auth, "config": config}))
                    .unwrap();
                if fallback {
                    service
                        .restore_live_config_for_app_with_fallback(&AppType::Codex)
                        .await
                        .unwrap();
                } else {
                    service
                        .restore_live_config_for_app(&AppType::Codex)
                        .await
                        .unwrap();
                }
                let restored = service.read_codex_live().unwrap();
                assert_eq!(restored["auth"], latest_auth);
                assert!(!ProxyService::is_codex_live_taken_over(&restored));
            }
        }
    }

    #[tokio::test]
    #[serial]
    async fn restore_replaces_proxy_placeholder_with_backup_auth() {
        let _home = TempHome::new();
        crate::settings::reload_settings().expect("reload settings");

        let db = Arc::new(Database::memory().expect("init db"));
        let service = ProxyService::new(db.clone());
        db.save_live_backup(
            "codex",
            &serde_json::to_string(&json!({
                "auth": { "OPENAI_API_KEY": "sk-restored" },
                "config": "model_provider = \"any\"\n"
            }))
            .expect("serialize backup"),
        )
        .await
        .expect("seed backup");
        crate::codex_config::write_codex_live_atomic(
            &json!({ "OPENAI_API_KEY": PROXY_TOKEN_PLACEHOLDER }),
            Some("model_provider = \"any\"\n"),
        )
        .expect("seed takeover state");

        service
            .restore_live_config_for_app_with_fallback(&AppType::Codex)
            .await
            .expect("restore Codex");

        let live = service.read_codex_live().expect("read live Codex");
        assert_eq!(
            live.pointer("/auth/OPENAI_API_KEY").and_then(Value::as_str),
            Some("sk-restored")
        );
    }
    // Independent release review: synthetic lifecycle invariants only.
    #[tokio::test]
    #[serial]
    async fn reviewer_restart_must_not_accept_previous_listener_capability() {
        let _home = TempHome::new();
        crate::settings::reload_settings().unwrap();
        let db = Arc::new(Database::memory().unwrap());
        let reserved = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = reserved.local_addr().unwrap().port();
        drop(reserved);
        let mut config = db.get_proxy_config().await.unwrap();
        config.listen_address = "127.0.0.1".into();
        config.listen_port = port;
        db.update_proxy_config(config).await.unwrap();
        let first = ProxyService::new(db.clone());
        first.start().await.unwrap();
        let previous = first.client_auth.token("claude").unwrap();
        first.stop().await.unwrap();
        drop(first);
        let restarted = ProxyService::new(db);
        restarted.start().await.unwrap();
        let reused = restarted.client_auth.accepts("claude", &previous);
        restarted.stop_with_restore().await.unwrap();
        assert!(
            !reused,
            "new listener lifecycle must reject the previous listener capability"
        );
    }

    #[tokio::test]
    #[serial]
    async fn reviewer_bind_failure_must_not_publish_cli_capability() {
        let _home = TempHome::new();
        crate::settings::reload_settings().unwrap();
        let db = Arc::new(Database::memory().unwrap());
        // Deliberately reserve the candidate endpoint to exercise normal bind failure.
        let reserved = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let mut config = db.get_proxy_config().await.unwrap();
        config.listen_address = "127.0.0.1".into();
        config.listen_port = reserved.local_addr().unwrap().port();
        db.update_proxy_config(config).await.unwrap();
        let original = json!({"env":{"ANTHROPIC_API_KEY":"SYNTHETIC_ORIGINAL_KEY","ANTHROPIC_BASE_URL":"https://synthetic.invalid"}});
        let provider = Provider::with_id(
            "synthetic".into(),
            "Synthetic".into(),
            original.clone(),
            None,
        );
        db.save_provider("claude", &provider).unwrap();
        db.set_current_provider("claude", "synthetic").unwrap();
        crate::settings::set_current_provider(&AppType::Claude, Some("synthetic")).unwrap();
        let mut app_config = db.get_proxy_config_for_app("claude").await.unwrap();
        app_config.enabled = true;
        db.update_proxy_config_for_app(app_config).await.unwrap();
        let service = ProxyService::new(db);
        service.write_claude_live(&original).unwrap();
        let error = service
            .start()
            .await
            .expect_err("reserved endpoint must prevent listener startup");
        assert!(error.contains("启动代理服务器失败"));
        let changed = service.read_claude_live().unwrap() != original;
        assert!(
            !changed,
            "bind failure must leave CLI configuration unchanged"
        );
        assert!(service.start_with_takeover().await.is_err());
        assert_eq!(service.read_claude_live().unwrap(), original);
    }
    #[tokio::test]
    #[serial]
    async fn listener_reconfiguration_preserves_failed_bind_and_rotates_successful_bind() {
        let _home = TempHome::new();
        crate::settings::reload_settings().unwrap();
        let db = Arc::new(Database::memory().unwrap());
        let reserved = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let mut config = db.get_proxy_config().await.unwrap();
        config.listen_address = "127.0.0.1".into();
        config.listen_port = reserved.local_addr().unwrap().port();
        drop(reserved);
        db.update_proxy_config(config.clone()).await.unwrap();
        let service = ProxyService::new(db.clone());
        let original = json!({"env":{"ANTHROPIC_API_KEY":"SYNTHETIC_PROVIDER_KEY"}});
        let provider = Provider::with_id(
            "synthetic".into(),
            "Synthetic".into(),
            original.clone(),
            None,
        );
        db.save_provider("claude", &provider).unwrap();
        db.set_current_provider("claude", "synthetic").unwrap();
        crate::settings::set_current_provider(&AppType::Claude, Some("synthetic")).unwrap();
        service.write_claude_live(&original).unwrap();
        service.set_takeover_for_app("claude", true).await.unwrap();
        let previous_token = service.client_auth.token("claude").unwrap();
        let previous_live = service.read_claude_live().unwrap();
        // Idempotent start must keep a running client's capability.
        service.start().await.unwrap();
        assert!(service.client_auth.accepts("claude", &previous_token));
        let occupied = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let mut next = config.clone();
        next.listen_port = occupied.local_addr().unwrap().port();
        assert!(service.update_config(&next).await.is_err());
        assert_eq!(service.read_claude_live().unwrap(), previous_live);
        assert_eq!(
            db.get_proxy_config().await.unwrap().listen_port,
            config.listen_port
        );
        assert_eq!(service.get_status().await.unwrap().port, config.listen_port);
        assert!(service.client_auth.accepts("claude", &previous_token));
        drop(occupied);
        service.update_config(&next).await.unwrap();
        assert!(!service.client_auth.accepts("claude", &previous_token));
        let current = service.client_auth.token("claude").unwrap();
        let live = service.read_claude_live().unwrap();
        assert!(live.to_string().contains(&current));
        assert!(live.to_string().contains(&next.listen_port.to_string()));
        let http = reqwest::Client::builder().no_proxy().build().unwrap();
        for (token, expected) in [(&previous_token, 401), (&current, 200)] {
            let response = http
                .get(format!("http://127.0.0.1:{}/status", next.listen_port))
                .bearer_auth(token)
                .send()
                .await
                .unwrap();
            assert_eq!(response.status().as_u16(), expected);
        }
        service.stop_with_restore().await.unwrap();
        assert_eq!(service.read_claude_live().unwrap(), original);
    }
    #[tokio::test]
    #[serial]
    async fn whole_takeover_syncs_real_cli_key_before_publishing_capability() {
        let _home = TempHome::new();
        crate::settings::reload_settings().unwrap();
        let db = Arc::new(Database::memory().unwrap());
        let reserved = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let mut config = db.get_proxy_config().await.unwrap();
        config.listen_address = "127.0.0.1".into();
        config.listen_port = reserved.local_addr().unwrap().port();
        drop(reserved);
        db.update_proxy_config(config).await.unwrap();
        let service = ProxyService::new(db.clone());
        let original = json!({"env":{"ANTHROPIC_API_KEY":"SYNTHETIC_OLD_KEY"}});
        let updated = json!({"env":{"ANTHROPIC_API_KEY":"SYNTHETIC_NEW_KEY"}});
        db.save_provider(
            "claude",
            &Provider::with_id("synthetic".into(), "Synthetic".into(), original, None),
        )
        .unwrap();
        db.set_current_provider("claude", "synthetic").unwrap();
        crate::settings::set_current_provider(&AppType::Claude, Some("synthetic")).unwrap();
        let mut app_config = db.get_proxy_config_for_app("claude").await.unwrap();
        app_config.enabled = true;
        db.update_proxy_config_for_app(app_config).await.unwrap();
        service.write_claude_live(&updated).unwrap();
        service.start_with_takeover().await.unwrap();
        let stored = db
            .get_provider_by_id("synthetic", "claude")
            .unwrap()
            .unwrap();
        assert_eq!(stored.settings_config, updated);
        let live = service.read_claude_live().unwrap();
        assert!(live
            .to_string()
            .contains(&service.client_auth.token("claude").unwrap()));
        service.stop_with_restore().await.unwrap();
        assert_eq!(service.read_claude_live().unwrap(), updated);
    }
}
