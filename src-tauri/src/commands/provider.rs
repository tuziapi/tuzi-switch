use indexmap::IndexMap;
use tauri::{Emitter, Manager, State};

use crate::app_config::AppType;
use crate::commands::copilot::CopilotAuthState;
use crate::error::AppError;
use crate::provider::{ClaudeDesktopMode, Provider};
use crate::services::{
    EndpointLatency, ProviderService, ProviderSortUpdate, SpeedtestService, SwitchResult,
};
use crate::store::AppState;
use std::str::FromStr;

// 常量定义
const TEMPLATE_TYPE_GITHUB_COPILOT: &str = "github_copilot";
const TEMPLATE_TYPE_TOKEN_PLAN: &str = "token_plan";
const TEMPLATE_TYPE_BALANCE: &str = "balance";
const COPILOT_UNIT_PREMIUM: &str = "requests";

/// 获取所有供应商
#[tauri::command]
pub async fn get_providers(
    app_handle: tauri::AppHandle,
    app: String,
) -> Result<IndexMap<String, Provider>, String> {
    let app_type = AppType::from_str(&app).map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        let state = app_handle
            .try_state::<AppState>()
            .ok_or_else(|| "应用状态不可用".to_string())?;
        ProviderService::list(state.inner(), app_type).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("供应商读取任务执行失败: {e}"))?
}

#[tauri::command]
pub fn get_current_provider(state: State<'_, AppState>, app: String) -> Result<String, String> {
    let app_type = AppType::from_str(&app).map_err(|e| e.to_string())?;
    ProviderService::current(state.inner(), app_type).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn add_provider(
    app_handle: tauri::AppHandle,
    app: String,
    provider: Provider,
    #[allow(non_snake_case)] addToLive: Option<bool>,
) -> Result<bool, String> {
    let app_type = AppType::from_str(&app).map_err(|e| e.to_string())?;
    let add_to_live = addToLive.unwrap_or(true);
    tauri::async_runtime::spawn_blocking(move || {
        let state = app_handle
            .try_state::<AppState>()
            .ok_or_else(|| "应用状态不可用".to_string())?;
        ProviderService::add(state.inner(), app_type, provider, add_to_live)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("供应商添加任务执行失败: {e}"))?
}

#[tauri::command]
pub async fn update_provider(
    app_handle: tauri::AppHandle,
    app: String,
    provider: Provider,
    #[allow(non_snake_case)] originalId: Option<String>,
) -> Result<bool, String> {
    let app_type = AppType::from_str(&app).map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        let state = app_handle
            .try_state::<AppState>()
            .ok_or_else(|| "应用状态不可用".to_string())?;
        ProviderService::update(state.inner(), app_type, originalId.as_deref(), provider)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("供应商更新任务执行失败: {e}"))?
}

#[tauri::command]
pub fn delete_provider(
    state: State<'_, AppState>,
    app: String,
    id: String,
) -> Result<bool, String> {
    let app_type = AppType::from_str(&app).map_err(|e| e.to_string())?;
    ProviderService::delete(state.inner(), app_type, &id)
        .map(|_| true)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn remove_provider_from_live_config(
    state: tauri::State<'_, AppState>,
    app: String,
    id: String,
) -> Result<bool, String> {
    let app_type = AppType::from_str(&app).map_err(|e| e.to_string())?;
    ProviderService::remove_from_live_config(state.inner(), app_type, &id)
        .map(|_| true)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn clear_provider_live_config(
    state: tauri::State<'_, AppState>,
    app: String,
    id: String,
) -> Result<bool, String> {
    let app_type = AppType::from_str(&app).map_err(|e| e.to_string())?;
    ProviderService::clear_live_config(state.inner(), app_type, &id)
        .map(|_| true)
        .map_err(|e| e.to_string())
}

#[cfg_attr(not(feature = "test-hooks"), doc(hidden))]
pub fn clear_provider_live_config_test_hook(
    state: &AppState,
    app_type: AppType,
    id: &str,
) -> Result<bool, AppError> {
    ProviderService::clear_live_config(state, app_type, id).map(|_| true)
}

fn switch_provider_internal(
    state: &AppState,
    app_type: AppType,
    id: &str,
) -> Result<SwitchResult, AppError> {
    ProviderService::switch(state, app_type, id)
}

#[cfg_attr(not(feature = "test-hooks"), doc(hidden))]
pub fn switch_provider_test_hook(
    state: &AppState,
    app_type: AppType,
    id: &str,
) -> Result<SwitchResult, AppError> {
    switch_provider_internal(state, app_type, id)
}

#[tauri::command]
pub async fn switch_provider(
    app_handle: tauri::AppHandle,
    app: String,
    id: String,
) -> Result<SwitchResult, String> {
    let app_type = AppType::from_str(&app).map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        let state = app_handle
            .try_state::<AppState>()
            .ok_or_else(|| "应用状态不可用".to_string())?;
        switch_provider_internal(state.inner(), app_type, &id).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("供应商切换任务执行失败: {e}"))?
}

fn import_default_config_internal(state: &AppState, app_type: AppType) -> Result<bool, AppError> {
    let imported = ProviderService::import_default_config(state, app_type.clone())?;

    if imported {
        // Extract common config snippet (mirrors old startup logic in lib.rs)
        if state
            .db
            .should_auto_extract_config_snippet(app_type.as_str())?
        {
            match ProviderService::extract_common_config_snippet(state, app_type.clone()) {
                Ok(snippet) if !snippet.is_empty() && snippet != "{}" => {
                    let _ = state
                        .db
                        .set_config_snippet(app_type.as_str(), Some(snippet));
                    let _ = state
                        .db
                        .set_config_snippet_cleared(app_type.as_str(), false);
                }
                _ => {}
            }
        }

        ProviderService::migrate_legacy_common_config_usage_if_needed(state, app_type.clone())?;
    }

    Ok(imported)
}

#[cfg_attr(not(feature = "test-hooks"), doc(hidden))]
pub fn import_default_config_test_hook(
    state: &AppState,
    app_type: AppType,
) -> Result<bool, AppError> {
    import_default_config_internal(state, app_type)
}

#[tauri::command]
pub fn import_default_config(state: State<'_, AppState>, app: String) -> Result<bool, String> {
    let app_type = AppType::from_str(&app).map_err(|e| e.to_string())?;
    import_default_config_internal(&state, app_type).map_err(Into::into)
}

#[tauri::command]
pub async fn get_claude_desktop_status(
    state: State<'_, AppState>,
) -> Result<crate::claude_desktop_config::ClaudeDesktopStatus, String> {
    let proxy_running = state.proxy_service.is_running().await;
    crate::claude_desktop_config::get_status(state.db.as_ref(), proxy_running)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_claude_desktop_default_routes(
) -> Vec<crate::claude_desktop_config::ClaudeDesktopDefaultRoute> {
    crate::claude_desktop_config::default_proxy_routes()
}

#[tauri::command]
pub fn import_claude_desktop_providers_from_claude(
    state: State<'_, AppState>,
) -> Result<usize, String> {
    let claude_providers = state
        .db
        .get_all_providers(AppType::Claude.as_str())
        .map_err(|e| e.to_string())?;
    let existing_ids = state
        .db
        .get_provider_ids(AppType::ClaudeDesktop.as_str())
        .map_err(|e| e.to_string())?;

    let mut imported = 0usize;
    for provider in claude_providers.values() {
        if existing_ids.contains(&provider.id) {
            continue;
        }

        if matches!(
            provider
                .meta
                .as_ref()
                .and_then(|meta| meta.provider_type.as_deref()),
            Some("github_copilot") | Some("codex_oauth")
        ) {
            continue;
        }

        let mut desktop_provider = provider.clone();
        desktop_provider.in_failover_queue = false;
        let meta = desktop_provider.meta.get_or_insert_with(Default::default);

        if crate::claude_desktop_config::is_compatible_direct_provider(provider)
            && claude_provider_models_are_claude_safe(provider)
        {
            meta.claude_desktop_mode = Some(ClaudeDesktopMode::Direct);
        } else if let Some(routes) = suggested_claude_desktop_routes(provider) {
            meta.claude_desktop_mode = Some(ClaudeDesktopMode::Proxy);
            meta.claude_desktop_model_routes = routes;
        } else {
            continue;
        }

        state
            .db
            .save_provider(AppType::ClaudeDesktop.as_str(), &desktop_provider)
            .map_err(|e| e.to_string())?;
        imported += 1;
    }

    Ok(imported)
}

fn claude_provider_models_are_claude_safe(provider: &Provider) -> bool {
    let Some(env) = provider
        .settings_config
        .get("env")
        .and_then(|value| value.as_object())
    else {
        return true;
    };

    [
        "ANTHROPIC_MODEL",
        "ANTHROPIC_DEFAULT_HAIKU_MODEL",
        "ANTHROPIC_DEFAULT_SONNET_MODEL",
        "ANTHROPIC_DEFAULT_OPUS_MODEL",
    ]
    .into_iter()
    .filter_map(|key| env.get(key).and_then(|value| value.as_str()))
    .map(str::trim)
    .filter(|value| !value.is_empty())
    .all(crate::claude_desktop_config::is_claude_safe_model_id)
}

fn suggested_claude_desktop_routes(
    provider: &Provider,
) -> Option<std::collections::HashMap<String, crate::provider::ClaudeDesktopModelRoute>> {
    let env = provider
        .settings_config
        .get("env")
        .and_then(|value| value.as_object())?;
    let mut routes = std::collections::HashMap::new();

    fn add_route(
        routes: &mut std::collections::HashMap<String, crate::provider::ClaudeDesktopModelRoute>,
        env: &serde_json::Map<String, serde_json::Value>,
        route_id: &str,
        env_key: &str,
        display_name: &str,
    ) {
        if let Some(model) = env
            .get(env_key)
            .and_then(|value| value.as_str())
            .map(str::trim)
            .filter(|value| !value.is_empty())
        {
            routes.insert(
                route_id.to_string(),
                crate::provider::ClaudeDesktopModelRoute {
                    model: model.to_string(),
                    display_name: Some(display_name.to_string()),
                    supports_1m: Some(true),
                },
            );
        }
    }

    for spec in crate::claude_desktop_config::DEFAULT_PROXY_ROUTES {
        add_route(
            &mut routes,
            env,
            spec.route_id,
            spec.env_key,
            spec.display_name,
        );
    }

    let primary_route = crate::claude_desktop_config::DEFAULT_PROXY_ROUTES[0];
    if !routes.contains_key(primary_route.route_id) {
        add_route(
            &mut routes,
            env,
            primary_route.route_id,
            "ANTHROPIC_MODEL",
            primary_route.display_name,
        );
    }

    (!routes.is_empty()).then_some(routes)
}

#[allow(non_snake_case)]
#[tauri::command]
pub async fn queryProviderUsage(
    app_handle: tauri::AppHandle,
    state: State<'_, AppState>,
    copilot_state: State<'_, CopilotAuthState>,
    #[allow(non_snake_case)] providerId: String, // 使用 camelCase 匹配前端
    app: String,
) -> Result<crate::provider::UsageResult, String> {
    let app_type = AppType::from_str(&app).map_err(|e| e.to_string())?;
    // inner 可能以两种形式失败：
    //   1) 返回 Ok(UsageResult { success: false, .. }) —— 业务失败（401、脚本报错等）
    //   2) 返回 Err(String) —— RPC/DB/Copilot fetch_usage 等 transport 层失败
    // 两种都要把"失败"写进 UsageCache 并刷新托盘，让 format_script_summary 的
    // success 守卫生效、suffix 自然消失，避免旧 success 快照长期滞留。
    // 同时保持原始 Err 返回给前端 React Query 的 onError 回调，不吞错误。
    let inner =
        query_provider_usage_inner(&state, &copilot_state, app_type.clone(), &providerId).await;
    let snapshot = match &inner {
        Ok(r) => r.clone(),
        Err(err_msg) => crate::provider::UsageResult {
            success: false,
            data: None,
            error: Some(err_msg.clone()),
        },
    };
    let payload = serde_json::json!({
        "kind": "script",
        "appType": app_type.as_str(),
        "providerId": &providerId,
        "data": &snapshot,
    });
    if let Err(e) = app_handle.emit("usage-cache-updated", payload) {
        log::error!("emit usage-cache-updated (script) 失败: {e}");
    }
    state.usage_cache.put_script(app_type, providerId, snapshot);
    crate::tray::schedule_tray_refresh(&app_handle);
    inner
}

async fn query_provider_usage_inner(
    state: &AppState,
    copilot_state: &CopilotAuthState,
    app_type: AppType,
    provider_id: &str,
) -> Result<crate::provider::UsageResult, String> {
    // 从数据库读取供应商信息，检查特殊模板类型
    let providers = state
        .db
        .get_all_providers(app_type.as_str())
        .map_err(|e| format!("Failed to get providers: {e}"))?;
    let provider = providers.get(provider_id);
    let usage_script = provider
        .and_then(|p| p.meta.as_ref())
        .and_then(|m| m.usage_script.as_ref());
    let template_type = usage_script
        .and_then(|s| s.template_type.as_deref())
        .unwrap_or("");

    // ── GitHub Copilot 专用路径 ──
    if template_type == TEMPLATE_TYPE_GITHUB_COPILOT {
        let copilot_account_id = provider
            .and_then(|p| p.meta.as_ref())
            .and_then(|m| m.managed_account_id_for(TEMPLATE_TYPE_GITHUB_COPILOT));

        let auth_manager = copilot_state.0.read().await;
        let usage = match copilot_account_id.as_deref() {
            Some(account_id) => auth_manager
                .fetch_usage_for_account(account_id)
                .await
                .map_err(|e| format!("Failed to fetch Copilot usage: {e}"))?,
            None => auth_manager
                .fetch_usage()
                .await
                .map_err(|e| format!("Failed to fetch Copilot usage: {e}"))?,
        };
        let premium = &usage.quota_snapshots.premium_interactions;
        let used = premium.entitlement - premium.remaining;

        return Ok(crate::provider::UsageResult {
            success: true,
            data: Some(vec![crate::provider::UsageData {
                plan_name: Some(usage.copilot_plan),
                remaining: Some(premium.remaining as f64),
                total: Some(premium.entitlement as f64),
                used: Some(used as f64),
                unit: Some(COPILOT_UNIT_PREMIUM.to_string()),
                is_valid: Some(true),
                invalid_message: None,
                extra: Some(format!("Reset: {}", usage.quota_reset_date)),
            }]),
            error: None,
        });
    }

    // ── Coding Plan 专用路径 ──
    if template_type == TEMPLATE_TYPE_TOKEN_PLAN {
        // 从供应商配置中提取 API Key 和 Base URL
        let settings_config = provider
            .map(|p| &p.settings_config)
            .cloned()
            .unwrap_or_default();
        let env = settings_config.get("env");
        let base_url = env
            .and_then(|e| e.get("ANTHROPIC_BASE_URL"))
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let api_key = env
            .and_then(|e| {
                e.get("ANTHROPIC_AUTH_TOKEN")
                    .or_else(|| e.get("ANTHROPIC_API_KEY"))
            })
            .and_then(|v| v.as_str())
            .unwrap_or("");

        let quota = crate::services::coding_plan::get_coding_plan_quota(base_url, api_key)
            .await
            .map_err(|e| format!("Failed to query coding plan: {e}"))?;

        // 将 SubscriptionQuota 转换为 UsageResult
        if !quota.success {
            return Ok(crate::provider::UsageResult {
                success: false,
                data: None,
                error: quota.error,
            });
        }

        let data: Vec<crate::provider::UsageData> = quota
            .tiers
            .iter()
            .map(|tier| {
                let total = 100.0;
                let used = tier.utilization;
                let remaining = total - used;
                crate::provider::UsageData {
                    plan_name: Some(tier.name.clone()),
                    remaining: Some(remaining),
                    total: Some(total),
                    used: Some(used),
                    unit: Some("%".to_string()),
                    is_valid: Some(true),
                    invalid_message: None,
                    extra: tier.resets_at.clone(),
                }
            })
            .collect();

        return Ok(crate::provider::UsageResult {
            success: true,
            data: if data.is_empty() { None } else { Some(data) },
            error: None,
        });
    }

    // ── 官方余额查询路径 ──
    if template_type == TEMPLATE_TYPE_BALANCE {
        let settings_config = provider
            .map(|p| &p.settings_config)
            .cloned()
            .unwrap_or_default();
        let env = settings_config.get("env");
        let base_url = env
            .and_then(|e| e.get("ANTHROPIC_BASE_URL"))
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let api_key = env
            .and_then(|e| {
                e.get("ANTHROPIC_AUTH_TOKEN")
                    .or_else(|| e.get("ANTHROPIC_API_KEY"))
            })
            .and_then(|v| v.as_str())
            .unwrap_or("");

        return crate::services::balance::get_balance(base_url, api_key)
            .await
            .map_err(|e| format!("Failed to query balance: {e}"));
    }

    // ── 通用 JS 脚本路径 ──
    ProviderService::query_usage(state, app_type, provider_id)
        .await
        .map_err(|e| e.to_string())
}

#[allow(non_snake_case)]
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn testUsageScript(
    state: State<'_, AppState>,
    #[allow(non_snake_case)] providerId: String,
    app: String,
    #[allow(non_snake_case)] scriptCode: String,
    timeout: Option<u64>,
    #[allow(non_snake_case)] apiKey: Option<String>,
    #[allow(non_snake_case)] baseUrl: Option<String>,
    #[allow(non_snake_case)] accessToken: Option<String>,
    #[allow(non_snake_case)] userId: Option<String>,
    #[allow(non_snake_case)] templateType: Option<String>,
) -> Result<crate::provider::UsageResult, String> {
    let app_type = AppType::from_str(&app).map_err(|e| e.to_string())?;
    ProviderService::test_usage_script(
        state.inner(),
        app_type,
        &providerId,
        &scriptCode,
        timeout.unwrap_or(10),
        apiKey.as_deref(),
        baseUrl.as_deref(),
        accessToken.as_deref(),
        userId.as_deref(),
        templateType.as_deref(),
    )
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn read_live_provider_settings(app: String) -> Result<serde_json::Value, String> {
    let app_type = AppType::from_str(&app).map_err(|e| e.to_string())?;
    ProviderService::read_live_settings(app_type).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn test_api_endpoints(
    urls: Vec<String>,
    #[allow(non_snake_case)] timeoutSecs: Option<u64>,
) -> Result<Vec<EndpointLatency>, String> {
    SpeedtestService::test_endpoints(urls, timeoutSecs)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_custom_endpoints(
    state: State<'_, AppState>,
    app: String,
    #[allow(non_snake_case)] providerId: String,
) -> Result<Vec<crate::settings::CustomEndpoint>, String> {
    let app_type = AppType::from_str(&app).map_err(|e| e.to_string())?;
    ProviderService::get_custom_endpoints(state.inner(), app_type, &providerId)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn add_custom_endpoint(
    state: State<'_, AppState>,
    app: String,
    #[allow(non_snake_case)] providerId: String,
    url: String,
) -> Result<(), String> {
    let app_type = AppType::from_str(&app).map_err(|e| e.to_string())?;
    ProviderService::add_custom_endpoint(state.inner(), app_type, &providerId, url)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn remove_custom_endpoint(
    state: State<'_, AppState>,
    app: String,
    #[allow(non_snake_case)] providerId: String,
    url: String,
) -> Result<(), String> {
    let app_type = AppType::from_str(&app).map_err(|e| e.to_string())?;
    ProviderService::remove_custom_endpoint(state.inner(), app_type, &providerId, url)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn update_endpoint_last_used(
    state: State<'_, AppState>,
    app: String,
    #[allow(non_snake_case)] providerId: String,
    url: String,
) -> Result<(), String> {
    let app_type = AppType::from_str(&app).map_err(|e| e.to_string())?;
    ProviderService::update_endpoint_last_used(state.inner(), app_type, &providerId, url)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn update_providers_sort_order(
    state: State<'_, AppState>,
    app: String,
    updates: Vec<ProviderSortUpdate>,
) -> Result<bool, String> {
    let app_type = AppType::from_str(&app).map_err(|e| e.to_string())?;
    ProviderService::update_sort_order(state.inner(), app_type, updates).map_err(|e| e.to_string())
}

use crate::provider::UniversalProvider;
use std::collections::HashMap;
use tauri::AppHandle;

#[derive(Clone, serde::Serialize)]
pub struct UniversalProviderSyncedEvent {
    pub action: String,
    pub id: String,
}

fn emit_universal_provider_synced(app: &AppHandle, action: &str, id: &str) {
    let _ = app.emit(
        "universal-provider-synced",
        UniversalProviderSyncedEvent {
            action: action.to_string(),
            id: id.to_string(),
        },
    );
}

#[tauri::command]
pub fn get_universal_providers(
    state: State<'_, AppState>,
) -> Result<HashMap<String, UniversalProvider>, String> {
    ProviderService::list_universal(state.inner()).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_universal_provider(
    state: State<'_, AppState>,
    id: String,
) -> Result<Option<UniversalProvider>, String> {
    ProviderService::get_universal(state.inner(), &id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn upsert_universal_provider(
    app: AppHandle,
    state: State<'_, AppState>,
    provider: UniversalProvider,
) -> Result<bool, String> {
    let id = provider.id.clone();
    let result =
        ProviderService::upsert_universal(state.inner(), provider).map_err(|e| e.to_string())?;

    emit_universal_provider_synced(&app, "upsert", &id);

    Ok(result)
}

#[tauri::command]
pub fn delete_universal_provider(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<bool, String> {
    let result =
        ProviderService::delete_universal(state.inner(), &id).map_err(|e| e.to_string())?;

    emit_universal_provider_synced(&app, "delete", &id);

    Ok(result)
}

#[tauri::command]
pub fn sync_universal_provider(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<bool, String> {
    let result =
        ProviderService::sync_universal_to_apps(state.inner(), &id).map_err(|e| e.to_string());

    // Partial success can change other tool lists even when one tool fails.
    emit_universal_provider_synced(&app, "sync", &id);

    result
}

#[tauri::command]
pub fn import_opencode_providers_from_live(state: State<'_, AppState>) -> Result<usize, String> {
    crate::services::provider::import_opencode_providers_from_live(state.inner())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_opencode_live_provider_ids() -> Result<Vec<String>, String> {
    crate::opencode_config::get_providers()
        .map(|providers| providers.keys().cloned().collect())
        .map_err(|e| e.to_string())
}

fn codex_provider_env_key(settings: &serde_json::Value) -> Option<String> {
    settings
        .get("config")
        .and_then(serde_json::Value::as_str)
        .and_then(crate::codex_config::extract_codex_env_key)
        .or_else(|| {
            settings
                .pointer("/env/envKey")
                .and_then(serde_json::Value::as_str)
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .map(str::to_string)
        })
}

fn codex_login_api_keys() -> std::collections::HashSet<String> {
    let mut auth_paths = vec![
        crate::codex_config::get_codex_auth_path(),
        crate::config::get_home_dir()
            .join(".codex")
            .join("auth.json"),
    ];
    if let Some(codex_home) = std::env::var_os("CODEX_HOME") {
        auth_paths.push(std::path::PathBuf::from(codex_home).join("auth.json"));
    }

    auth_paths
        .into_iter()
        .filter_map(|auth_path| std::fs::read_to_string(auth_path).ok())
        .filter_map(|text| serde_json::from_str::<serde_json::Value>(&text).ok())
        // OPENAI_API_KEY may be a legitimate legacy third-party credential.
        // Equality with auth.json alone does not prove it was copied from OAuth.
        .flat_map(|auth| {
            ["access_token", "id_token", "refresh_token"]
                .into_iter()
                .filter_map(|key| {
                    auth.get("tokens")?
                        .get(key)?
                        .as_str()
                        .map(str::trim)
                        .filter(|value| !value.is_empty())
                        .map(str::to_string)
                })
                .collect::<Vec<_>>()
        })
        .collect()
}

fn sanitize_codex_provider_credentials_internal(state: &AppState) -> Result<usize, AppError> {
    let login_api_keys = codex_login_api_keys();
    if login_api_keys.is_empty() {
        return Ok(0);
    }

    let providers = state.db.get_all_providers(AppType::Codex.as_str())?;
    let mut updated_count = 0usize;

    for (provider_id, mut provider) in providers {
        let stored_api_key = provider
            .settings_config
            .pointer("/auth/OPENAI_API_KEY")
            .and_then(serde_json::Value::as_str)
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string);

        let env_key = codex_provider_env_key(&provider.settings_config);
        let env_contains_login_key = env_key
            .as_deref()
            .and_then(crate::codex_config::read_managed_env_key)
            .is_some_and(|value| login_api_keys.contains(value.trim()));
        let stored_login_key = stored_api_key
            .as_deref()
            .is_some_and(|value| login_api_keys.contains(value));

        if env_contains_login_key {
            if let Some(env_key) = env_key.as_deref() {
                crate::codex_config::remove_managed_env_key(env_key)?;
            }
        }

        if stored_login_key {
            if let Some(auth) = provider
                .settings_config
                .get_mut("auth")
                .and_then(serde_json::Value::as_object_mut)
            {
                auth.remove("OPENAI_API_KEY");
            }
            state.db.update_provider_settings_config(
                AppType::Codex.as_str(),
                &provider_id,
                &provider.settings_config,
            )?;
        }

        if env_contains_login_key || stored_login_key {
            updated_count += 1;
        }
    }

    Ok(updated_count)
}

#[cfg_attr(not(feature = "test-hooks"), doc(hidden))]
pub fn sanitize_codex_provider_credentials_test_hook(state: &AppState) -> Result<usize, AppError> {
    sanitize_codex_provider_credentials_internal(state)
}

/// Remove Codex login keys copied into provider storage without trusting legacy auth as a source.
#[tauri::command]
pub fn sanitize_codex_provider_credentials(state: State<'_, AppState>) -> Result<usize, String> {
    sanitize_codex_provider_credentials_internal(state.inner()).map_err(|e| e.to_string())
}

/// 检测 ~/.claude/settings.json，把 API key 回填到数据库里对应的预设卡片。
/// - ANTHROPIC_BASE_URL 匹配预设 → 更新对应卡片的 ANTHROPIC_API_KEY
/// - 不匹配 → 生成 default 卡片
#[tauri::command]
pub fn sync_claude_live_api_key(state: State<'_, AppState>) -> Result<(), String> {
    use crate::app_config::AppType;
    use crate::config::{get_claude_settings_path, read_json_file};
    use crate::services::provider::ProviderService;
    use serde_json::json;

    const PRESET_CARDS: &[(&str, &str)] = &[
        ("tuzi-route", "https://api.tu-zi.com"),
        ("gaccode", "https://gaccode.com/claudecode"),
    ];

    let settings_path = get_claude_settings_path();
    if !settings_path.exists() {
        return Ok(());
    }
    let live: serde_json::Value = read_json_file(&settings_path).unwrap_or_else(|_| json!({}));

    let env = match live.get("env").and_then(|v| v.as_object()) {
        Some(e) => e.clone(),
        None => return Ok(()),
    };

    let api_key = env
        .get("ANTHROPIC_API_KEY")
        .or_else(|| env.get("ANTHROPIC_AUTH_TOKEN"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    if api_key.is_empty() || crate::proxy::client_auth::is_local_credential(&api_key) {
        return Ok(());
    }

    let detected_url = env
        .get("ANTHROPIC_BASE_URL")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let normalized_detected = detected_url.trim_end_matches('/').to_lowercase();

    let matched_id = PRESET_CARDS.iter().find_map(|(id, base_url)| {
        if base_url.trim_end_matches('/').to_lowercase() == normalized_detected {
            Some(*id)
        } else {
            None
        }
    });

    if let Some(provider_id) = matched_id {
        let existing = state
            .db
            .get_provider_by_id(provider_id, "claude")
            .map_err(|e| e.to_string())?;
        if let Some(mut provider) = existing {
            if let Some(env_obj) = provider
                .settings_config
                .get_mut("env")
                .and_then(|v| v.as_object_mut())
            {
                env_obj.insert("ANTHROPIC_API_KEY".to_string(), json!(&api_key));
                env_obj.insert("ANTHROPIC_AUTH_TOKEN".to_string(), json!(&api_key));
            }
            state
                .db
                .update_provider_settings_config("claude", provider_id, &provider.settings_config)
                .map_err(|e| e.to_string())?;
        }
    } else if !normalized_detected.is_empty() {
        let existing_providers = state
            .db
            .get_all_providers("claude")
            .map_err(|e| e.to_string())?;

        let already_exists = existing_providers.values().any(|p| {
            p.settings_config
                .get("env")
                .and_then(|e| e.get("ANTHROPIC_BASE_URL"))
                .and_then(|v| v.as_str())
                .map(|u| u.trim_end_matches('/').to_lowercase() == normalized_detected)
                .unwrap_or(false)
        });
        if already_exists {
            return Ok(());
        }

        let default_count = existing_providers
            .keys()
            .filter(|id| id.starts_with("default"))
            .count();
        let card_id = if default_count == 0 {
            "default".to_string()
        } else {
            format!("default{}", default_count)
        };

        let new_provider = crate::provider::Provider::with_id(
            card_id.clone(),
            card_id.clone(),
            json!({
                "env": {
                    "ANTHROPIC_BASE_URL": detected_url,
                    "ANTHROPIC_AUTH_TOKEN": &api_key,
                    "ANTHROPIC_API_KEY": &api_key,
                    "ANTHROPIC_MODEL": "anthropic/claude-sonnet-4.6",
                    "ANTHROPIC_DEFAULT_HAIKU_MODEL": "anthropic/claude-haiku-4.5",
                    "ANTHROPIC_DEFAULT_SONNET_MODEL": "anthropic/claude-sonnet-4.6",
                    "ANTHROPIC_DEFAULT_OPUS_MODEL": "anthropic/claude-opus-4.7",
                }
            }),
            None,
        );

        ProviderService::add(state.inner(), AppType::Claude, new_provider, false)
            .map_err(|e| e.to_string())?;
    }

    Ok(())
}

/// 检测 ~/.gemini/.env，把 API key 回填到数据库里对应的预设卡片。
/// - GOOGLE_GEMINI_BASE_URL 匹配预设 → 更新对应卡片的 GEMINI_API_KEY
/// - 不匹配 → 生成 default 卡片
#[tauri::command]
pub fn sync_gemini_live_api_key(state: State<'_, AppState>) -> Result<(), String> {
    use crate::app_config::AppType;
    use crate::gemini_config::{get_gemini_env_path, read_gemini_env};
    use crate::services::provider::ProviderService;
    use serde_json::json;

    const PRESET_CARDS: &[(&str, &str)] = &[("tuzi-route", "https://api.tu-zi.com")];

    let env_path = get_gemini_env_path();
    if !env_path.exists() {
        return Ok(());
    }
    let env_map = read_gemini_env().unwrap_or_default();

    let api_key = env_map.get("GEMINI_API_KEY").cloned().unwrap_or_default();
    if api_key.is_empty() {
        return Ok(());
    }

    let detected_url = env_map
        .get("GOOGLE_GEMINI_BASE_URL")
        .cloned()
        .unwrap_or_default();
    let normalized_detected = detected_url.trim_end_matches('/').to_lowercase();

    let matched_id = PRESET_CARDS.iter().find_map(|(id, base_url)| {
        if base_url.trim_end_matches('/').to_lowercase() == normalized_detected {
            Some(*id)
        } else {
            None
        }
    });

    if let Some(provider_id) = matched_id {
        let existing = state
            .db
            .get_provider_by_id(provider_id, "gemini")
            .map_err(|e| e.to_string())?;
        if let Some(mut provider) = existing {
            if let Some(env_obj) = provider
                .settings_config
                .get_mut("env")
                .and_then(|v| v.as_object_mut())
            {
                env_obj.insert("GEMINI_API_KEY".to_string(), json!(api_key));
            }
            state
                .db
                .update_provider_settings_config("gemini", provider_id, &provider.settings_config)
                .map_err(|e| e.to_string())?;
        }
    } else if !normalized_detected.is_empty() {
        let existing_providers = state
            .db
            .get_all_providers("gemini")
            .map_err(|e| e.to_string())?;

        let already_exists = existing_providers.values().any(|p| {
            p.settings_config
                .get("env")
                .and_then(|e| e.get("GOOGLE_GEMINI_BASE_URL"))
                .and_then(|v| v.as_str())
                .map(|u| u.trim_end_matches('/').to_lowercase() == normalized_detected)
                .unwrap_or(false)
        });
        if already_exists {
            return Ok(());
        }

        let default_count = existing_providers
            .keys()
            .filter(|id| id.starts_with("default"))
            .count();
        let card_id = if default_count == 0 {
            "default".to_string()
        } else {
            format!("default{}", default_count)
        };

        let new_provider = crate::provider::Provider::with_id(
            card_id.clone(),
            card_id.clone(),
            json!({
                "env": {
                    "GOOGLE_GEMINI_BASE_URL": detected_url,
                    "GEMINI_API_KEY": api_key,
                    "GEMINI_MODEL": "gemini-3.1-pro",
                }
            }),
            None,
        );

        ProviderService::add(state.inner(), AppType::Gemini, new_provider, false)
            .map_err(|e| e.to_string())?;
    }

    Ok(())
}

// ============================================================================
// OpenClaw 专属命令 → 已迁移至 commands/openclaw.rs
// ============================================================================
