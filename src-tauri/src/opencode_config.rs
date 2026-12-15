use crate::config::write_json_file;
use crate::error::AppError;
use crate::provider::OpenCodeProviderConfig;
use crate::settings::get_opencode_override_dir;
use indexmap::IndexMap;
use serde_json::{json, Map, Value};
use std::path::PathBuf;

const STANDARD_OMO_PLUGIN_PREFIXES: [&str; 2] = ["oh-my-openagent", "oh-my-opencode"];
const SLIM_OMO_PLUGIN_PREFIXES: [&str; 1] = ["oh-my-opencode-slim"];

fn matches_plugin_prefix(plugin_name: &str, prefix: &str) -> bool {
    plugin_name == prefix
        || plugin_name
            .strip_prefix(prefix)
            .map(|suffix| suffix.starts_with('@'))
            .unwrap_or(false)
}

fn matches_any_plugin_prefix(plugin_name: &str, prefixes: &[&str]) -> bool {
    prefixes
        .iter()
        .any(|prefix| matches_plugin_prefix(plugin_name, prefix))
}

fn canonicalize_plugin_name(plugin_name: &str) -> String {
    if let Some(suffix) = plugin_name.strip_prefix("oh-my-opencode") {
        if suffix.is_empty() || suffix.starts_with('@') {
            return format!("oh-my-openagent{suffix}");
        }
    }
    plugin_name.to_string()
}

pub fn get_opencode_dir() -> PathBuf {
    if let Some(override_dir) = get_opencode_override_dir() {
        return override_dir;
    }

    crate::config::get_home_dir()
        .join(".config")
        .join("opencode")
}

pub fn get_opencode_config_path() -> PathBuf {
    get_opencode_dir().join("opencode.json")
}

#[allow(dead_code)]
pub fn get_opencode_env_path() -> PathBuf {
    get_opencode_dir().join(".env")
}

pub fn read_opencode_config() -> Result<Value, AppError> {
    let path = get_opencode_config_path();

    if !path.exists() {
        return Ok(json!({
            "$schema": "https://opencode.ai/config.json"
        }));
    }

    let content = std::fs::read_to_string(&path).map_err(|e| AppError::io(&path, e))?;
    json5::from_str(&content).map_err(|e| {
        AppError::Config(format!(
            "Failed to parse OpenCode config: {}: {e}",
            path.display()
        ))
    })
}

pub fn write_opencode_config(config: &Value) -> Result<(), AppError> {
    let path = get_opencode_config_path();
    write_json_file(&path, config)?;

    log::debug!("OpenCode config written to {path:?}");
    Ok(())
}

pub fn get_providers() -> Result<Map<String, Value>, AppError> {
    let config = read_opencode_config()?;
    Ok(config
        .get("provider")
        .and_then(|v| v.as_object())
        .cloned()
        .unwrap_or_default())
}

pub fn set_provider(id: &str, config: Value) -> Result<(), AppError> {
    let mut full_config = read_opencode_config()?;

    if full_config.get("provider").is_none() {
        full_config["provider"] = json!({});
    }

    if let Some(providers) = full_config
        .get_mut("provider")
        .and_then(|v| v.as_object_mut())
    {
        providers.insert(id.to_string(), config);
    }

    write_opencode_config(&full_config)
}

pub fn remove_provider(id: &str) -> Result<(), AppError> {
    let mut config = read_opencode_config()?;

    if let Some(providers) = config.get_mut("provider").and_then(|v| v.as_object_mut()) {
        providers.remove(id);
    }

    write_opencode_config(&config)
}

pub fn get_typed_providers() -> Result<IndexMap<String, OpenCodeProviderConfig>, AppError> {
    let providers = get_providers()?;
    let mut result = IndexMap::new();

    for (id, value) in providers {
        match serde_json::from_value::<OpenCodeProviderConfig>(value.clone()) {
            Ok(config) => {
                result.insert(id, config);
            }
            Err(e) => {
                log::warn!("Failed to parse provider '{id}': {e}");
            }
        }
    }

    Ok(result)
}

pub fn set_typed_provider(id: &str, config: &OpenCodeProviderConfig) -> Result<(), AppError> {
    let value = serde_json::to_value(config).map_err(|e| AppError::JsonSerialize { source: e })?;
    set_provider(id, value)
}

// Adapted from CC Switch ee48eff0. Both direct and transactional writes use
// the same layout detection and preserve unrelated OpenCode settings.
pub(crate) fn is_mcp_reserved_key(key: &str, value: &Value) -> bool {
    (key == "servers" || key == "timeout")
        && !value
            .get("type")
            .and_then(Value::as_str)
            .is_some_and(|t| t == "local" || t == "remote")
}

/// Native v2 servers live in `mcp.servers.<name>`; v2 still loads flat legacy
/// `mcp.<name>` entries, with the native one winning on the same name.
pub(crate) fn native_mcp_servers(config: &Value) -> Option<&Map<String, Value>> {
    let servers = config.get("mcp")?.get("servers")?;
    if is_mcp_reserved_key("servers", servers) {
        servers.as_object()
    } else {
        None
    }
}

pub fn get_mcp_servers() -> Result<Map<String, Value>, AppError> {
    let config = read_opencode_config()?;
    Ok(collect_mcp_servers(&config))
}

fn collect_mcp_servers(config: &Value) -> Map<String, Value> {
    let mut servers: Map<String, Value> = config
        .get("mcp")
        .and_then(Value::as_object)
        .into_iter()
        .flatten()
        .filter(|(key, value)| !is_mcp_reserved_key(key, value))
        .map(|(key, value)| (key.clone(), value.clone()))
        .collect();
    if let Some(native) = native_mcp_servers(config) {
        servers.extend(native.iter().map(|(k, v)| (k.clone(), v.clone())));
    }
    servers
}

pub(crate) fn update_mcp_entry(
    root: &mut Value, id: &str, next: Option<Value>
) -> Result<(), AppError> {
    let v2 = native_mcp_servers(root).is_some();
    let invalid = || AppError::InvalidInput("OpenCode MCP 配置格式冲突，已保留原数据".into());
    let mcp = root.as_object_mut().ok_or_else(invalid)?
        .entry("mcp").or_insert_with(|| json!({})).as_object_mut().ok_or_else(invalid)?;
    let reserved = mcp.get(id).is_some_and(|v| is_mcp_reserved_key(id, v));
    if !v2 && reserved { return Err(invalid()); }
    if !reserved { mcp.remove(id); }
    let target = if v2 {
        mcp.get_mut("servers").and_then(Value::as_object_mut).ok_or_else(invalid)?
    } else { mcp };
    if let Some(mut value) = next {
        if v2 {
            let object = value.as_object_mut().ok_or_else(invalid)?;
            if let Some(enabled) = object.remove("enabled") {
                if enabled == json!(false) { object.insert("disabled".into(), json!(true)); }
                else if enabled == json!(true) { object.remove("disabled"); }
            }
        }
        target.insert(id.into(), value);
    } else { target.remove(id); }
    Ok(())
}

pub fn set_mcp_server(id: &str, config: Value) -> Result<(), AppError> {
    let mut root = read_opencode_config()?;
    update_mcp_entry(&mut root, id, Some(config))?;
    write_opencode_config(&root)
}

pub fn remove_mcp_server(id: &str) -> Result<(), AppError> {
    let mut root = read_opencode_config()?;
    update_mcp_entry(&mut root, id, None)?;
    write_opencode_config(&root)
}

#[cfg(test)]
mod mcp_layout_tests {
    use super::*;

    #[test]
    fn opencode_v2_merges_layouts_and_preserves_timeout_and_neighbors() {
        let mut root = json!({"mcp":{"timeout":5000,"x":{"type":"local","command":["old"]},
            "servers":{"x":{"type":"remote","url":"https://example.invalid"},"neighbor":{}}}});
        assert_eq!(collect_mcp_servers(&root)["x"]["type"],"remote");
        assert_eq!(collect_mcp_servers(&root).len(), 2);
        update_mcp_entry(&mut root, "x", Some(json!({"type":"local","enabled":true}))).unwrap();
        assert!(root["mcp"].get("x").is_none());
        assert_eq!(root["mcp"]["servers"]["x"],json!({"type":"local"}));
        update_mcp_entry(&mut root, "x", None).unwrap();
        assert_eq!(root,json!({"mcp":{"timeout":5000,"servers":{"neighbor":{}}}}));
    }

    #[test]
    fn opencode_v2_legacy_server_named_servers_stays_flat() {
        let mut root = json!({"mcp":{"servers":{"type":"local","command":["demo"]},"timeout":50}});
        assert!(collect_mcp_servers(&root).contains_key("servers"));
        assert!(update_mcp_entry(&mut root, "timeout", None).is_err());
        update_mcp_entry(&mut root, "servers", None).unwrap();
        assert_eq!(root,json!({"mcp":{"timeout":50}}));
    }
}

pub fn add_plugin(plugin_name: &str) -> Result<(), AppError> {
    let mut config = read_opencode_config()?;
    let normalized_plugin_name = canonicalize_plugin_name(plugin_name);

    let plugins = config.get_mut("plugin").and_then(|v| v.as_array_mut());

    match plugins {
        Some(arr) => {
            // Mutual exclusion: standard OMO and OMO Slim cannot coexist as plugins
            if matches_any_plugin_prefix(&normalized_plugin_name, &STANDARD_OMO_PLUGIN_PREFIXES) {
                arr.retain(|v| {
                    v.as_str()
                        .map(|s| {
                            !matches_any_plugin_prefix(s, &STANDARD_OMO_PLUGIN_PREFIXES)
                                && !matches_any_plugin_prefix(s, &SLIM_OMO_PLUGIN_PREFIXES)
                        })
                        .unwrap_or(true)
                });
            } else if matches_any_plugin_prefix(&normalized_plugin_name, &SLIM_OMO_PLUGIN_PREFIXES)
            {
                arr.retain(|v| {
                    v.as_str()
                        .map(|s| {
                            !matches_any_plugin_prefix(s, &STANDARD_OMO_PLUGIN_PREFIXES)
                                && !matches_any_plugin_prefix(s, &SLIM_OMO_PLUGIN_PREFIXES)
                        })
                        .unwrap_or(true)
                });
            }

            let already_exists = arr
                .iter()
                .any(|v| v.as_str() == Some(normalized_plugin_name.as_str()));
            if !already_exists {
                arr.push(Value::String(normalized_plugin_name));
            }
        }
        None => {
            config["plugin"] = json!([normalized_plugin_name]);
        }
    }

    write_opencode_config(&config)
}

pub fn remove_plugins_by_prefixes(prefixes: &[&str]) -> Result<(), AppError> {
    let mut config = read_opencode_config()?;

    if let Some(arr) = config.get_mut("plugin").and_then(|v| v.as_array_mut()) {
        arr.retain(|v| {
            v.as_str()
                .map(|s| !matches_any_plugin_prefix(s, prefixes))
                .unwrap_or(true)
        });

        if arr.is_empty() {
            config.as_object_mut().map(|obj| obj.remove("plugin"));
        }
    }

    write_opencode_config(&config)
}
