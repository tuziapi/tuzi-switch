use super::*;

pub(crate) fn uses_remote_catalog(settings: &Value) -> bool {
    settings
        .pointer("/modelCatalog/useRemoteCatalogUrl")
        .and_then(Value::as_bool)
        == Some(true)
}

fn active_table(doc: &DocumentMut) -> Option<&toml_edit::Table> {
    let id = active_codex_model_provider_id(doc)?;
    doc.get("model_providers")?.as_table()?.get(&id)?.as_table()
}

fn active_table_mut(doc: &mut DocumentMut) -> Option<&mut toml_edit::Table> {
    let id = active_codex_model_provider_id(doc)?;
    doc.get_mut("model_providers")?
        .as_table_mut()?
        .get_mut(&id)?
        .as_table_mut()
}

fn parse(text: &str) -> Result<DocumentMut, AppError> {
    text.parse()
        .map_err(|_| AppError::Config("Invalid Codex catalog configuration".into()))
}

/// Reconcile against the selected card, never inherit another card's generated URL.
/// Manual catalogs keep ownership; automatic discovery only applies to direct env auth.
pub(crate) fn prepare(settings: &Value, config: &str) -> Result<String, AppError> {
    let template = parse(
        settings
            .get("config")
            .and_then(Value::as_str)
            .unwrap_or(config),
    )?;
    let mut doc = parse(config)?;
    let manual_url = active_table(&template)
        .and_then(|t| t.get("model_catalog_url"))
        .cloned();
    if let Some(table) = active_table_mut(&mut doc) {
        match manual_url {
            Some(ref value) => {
                table.insert("model_catalog_url", value.clone());
            }
            None => {
                table.remove("model_catalog_url");
            }
        }
    }
    if !uses_remote_catalog(settings) || manual_url.is_some() {
        return Ok(doc.to_string());
    }
    let without_generated = set_codex_model_catalog_json_field(&doc.to_string(), None)?;
    doc = parse(&without_generated)?;
    // User-managed files take precedence. Never silently replace them.
    if doc.contains_key("model_catalog_json") {
        return Ok(doc.to_string());
    }
    let table = active_table_mut(&mut doc).ok_or_else(|| {
        AppError::Config("Remote catalog requires a custom Codex provider".into())
    })?;
    let env_key = table.get("env_key").and_then(|v| v.as_str()).unwrap_or("");
    if env_key.is_empty() || table.get("wire_api").and_then(|v| v.as_str()) != Some("responses") {
        return Err(AppError::Config(
            "Remote catalog requires Responses and provider env_key authentication".into(),
        ));
    }
    // Local capability tokens must never be projected into a remote catalog request.
    if table.contains_key("experimental_bearer_token") {
        return Err(AppError::Config(
            "Remote catalog cannot use temporary bearer authentication".into(),
        ));
    }
    let base = table.get("base_url").and_then(|v| v.as_str()).unwrap_or("");
    let url = crate::services::codex_catalog::catalog_url(base).map_err(AppError::Config)?;
    table["model_catalog_url"] = toml_edit::value(url.as_str());
    Ok(doc.to_string())
}

/// Remove all remote catalogs from proxy/aggregation overlays, including profiles.
pub(crate) fn remove_urls(config: &str) -> Result<String, AppError> {
    fn clean(table: &mut dyn toml_edit::TableLike) {
        table.remove("model_catalog_url");
        for (_, item) in table.iter_mut() {
            if let Some(child) = item.as_table_like_mut() {
                clean(child);
            }
        }
    }
    let mut doc = parse(config)?;
    clean(doc.as_table_mut());
    Ok(doc.to_string())
}

pub(crate) fn restore_for_backfill(settings: &mut Value, template: &Value) -> Result<(), AppError> {
    if let Some(catalog) = template.get("modelCatalog").filter(|v| v.is_object()) {
        let mut restored = catalog.clone();
        if !uses_remote_catalog(template) {
            if let Some(models) = settings.pointer("/modelCatalog/models") {
                restored["models"] = models.clone();
            }
        }
        settings["modelCatalog"] = restored;
    }
    if !uses_remote_catalog(template) {
        return Ok(());
    }
    let Some(config) = settings.get("config").and_then(Value::as_str) else {
        return Ok(());
    };
    let template_doc = parse(template.get("config").and_then(Value::as_str).unwrap_or(""))?;
    if active_table(&template_doc).is_some_and(|t| t.contains_key("model_catalog_url")) {
        return Ok(());
    }
    let mut doc = parse(config)?;
    if let Some(table) = active_table_mut(&mut doc) {
        let generated = table
            .get("base_url")
            .and_then(|v| v.as_str())
            .and_then(|base| crate::services::codex_catalog::catalog_url(base).ok());
        if generated.as_ref().is_some_and(|url| {
            table.get("model_catalog_url").and_then(|v| v.as_str()) == Some(url.as_str())
        }) {
            table.remove("model_catalog_url");
        }
    }
    settings["config"] = json!(doc.to_string());
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn config(base: &str) -> String {
        format!("model_provider = \"synthetic\"\nmodel = \"synthetic-model\"\n[model_providers.synthetic]\nname = \"Synthetic\"\nbase_url = \"{base}\"\nenv_key = \"SYNTHETIC_CATALOG_ENV\"\nwire_api = \"responses\"\n")
    }
    fn settings() -> Value {
        json!({"config":config("https://a.invalid/v1"),"modelCatalog":{"useRemoteCatalogUrl":true,"models":[{"model":"synthetic-model"}],"futureMetadata":{"keep":true}}})
    }

    #[test]
    fn remote_catalog_projects_url_without_copying_credentials_and_defaults_off() {
        let s = settings();
        let text = s["config"].as_str().unwrap();
        let projected = prepare(&s, text).unwrap();
        assert!(projected.contains("https://a.invalid/v1/models?format=codex"));
        assert!(!projected.contains("experimental_bearer_token"));
        for flag in [Value::Null, json!(false), json!("true")] {
            let mut old = s.clone();
            old["modelCatalog"]["useRemoteCatalogUrl"] = flag;
            assert!(!prepare(&old, &projected)
                .unwrap()
                .contains("model_catalog_url"));
        }
        let mut other = s.clone();
        other["config"] = json!(config("https://b.invalid/v1"));
        let merged = format!(
            "{}model_catalog_url=\"https://a.invalid/v1/models?format=codex\"\n",
            other["config"].as_str().unwrap()
        );
        let next = prepare(&other, &merged).unwrap();
        assert!(next.contains("https://b.invalid/v1/models?format=codex"));
        assert!(!next.contains("https://a.invalid"));
    }

    #[test]
    fn remote_catalog_preserves_manual_catalogs_and_cleans_only_owned_backfill() {
        for suffix in [
            "model_catalog_url = \"https://manual.invalid/catalog\"\n",
            "",
        ] {
            let mut s = settings();
            if suffix.is_empty() {
                s["config"] = json!(format!(
                    "model_catalog_json = \"/synthetic/manual.json\"\n{}",
                    s["config"].as_str().unwrap()
                ));
            } else {
                s["config"] = json!(format!("{}{suffix}", s["config"].as_str().unwrap()));
            }
            let projected = prepare(&s, s["config"].as_str().unwrap()).unwrap();
            assert!(!projected.contains("format=codex"));
            let mut live = json!({"config":projected});
            restore_for_backfill(&mut live, &s).unwrap();
            assert!(live["config"]
                .as_str()
                .unwrap()
                .contains(if suffix.is_empty() {
                    "manual.json"
                } else {
                    "manual.invalid"
                }));
        }
        let s = settings();
        let mut live = json!({"config": prepare(&s,s["config"].as_str().unwrap()).unwrap(),"modelCatalog":{"models":[{"model":"stale-local"}]}});
        restore_for_backfill(&mut live, &s).unwrap();
        assert!(!live["config"]
            .as_str()
            .unwrap()
            .contains("model_catalog_url"));
        assert_eq!(live["modelCatalog"], s["modelCatalog"]);
        let round_trip: Value =
            serde_json::from_str(&serde_json::to_string(&live).unwrap()).unwrap();
        assert!(uses_remote_catalog(&round_trip));
    }

    #[test]
    fn remote_catalog_never_survives_proxy_or_aggregation_and_rejects_capability_auth() {
        let s = settings();
        let projected = prepare(&s, s["config"].as_str().unwrap()).unwrap();
        let with_profile = format!("{projected}\n[profiles.synthetic.model_providers.other]\nmodel_catalog_url=\"https://other.invalid\"\n");
        assert!(!remove_urls(&with_profile)
            .unwrap()
            .contains("model_catalog_url"));
        let proxied =
            set_codex_local_proxy_auth(&with_profile, "SYNTHETIC_PROXY_CAPABILITY").unwrap();
        assert!(!proxied.contains("model_catalog_url"));
        assert!(prepare(&s, &proxied).is_err());
        let explicit = format!("{projected}\nexperimental_bearer_token=\"SYNTHETIC_TOKEN\"\n");
        assert!(prepare(&s, &explicit).is_err());
    }
}
