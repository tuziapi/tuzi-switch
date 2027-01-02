//! Read-only capability probe. Never return an upstream body, URL or credential.
use serde::Serialize;
use serde_json::Value;
use std::time::Duration;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum CatalogProbe {
    Supported,
    Unsupported,
    AuthFailed,
    Unreachable,
}

pub(crate) fn catalog_url(base: &str) -> Result<url::Url, String> {
    let mut url = super::model_fetch::validate_models_endpoint(base.trim())?;
    let path = url.path().trim_end_matches('/');
    let path = if path.ends_with("/models") {
        path.to_string()
    } else {
        format!("{path}/models")
    };
    url.set_path(&path);
    url.set_query(Some("format=codex"));
    Ok(url)
}

fn nonempty(value: &Value) -> bool {
    value.as_str().is_some_and(|s| !s.trim().is_empty())
}

fn string_array(value: &Value) -> bool {
    value
        .as_array()
        .is_some_and(|items| items.iter().all(Value::is_string))
}

fn valid_catalog(value: &Value) -> bool {
    value
        .get("models")
        .and_then(Value::as_array)
        .is_some_and(|models| {
            !models.is_empty()
                && models.iter().all(|model| {
                    ["slug", "display_name", "shell_type", "visibility"]
                        .iter()
                        .all(|k| nonempty(&model[k]))
                        && [
                            "supported_in_api",
                            "support_verbosity",
                            "include_apps_usage_instructions",
                        ]
                        .iter()
                        .all(|k| model[k].is_boolean())
                        && model["priority"].is_number()
                        && ["context_window", "max_context_window"]
                            .iter()
                            .all(|k| model[k].as_u64().is_some_and(|n| n > 0))
                        && model["supported_reasoning_levels"]
                            .as_array()
                            .is_some_and(|levels| {
                                levels.iter().all(|level| {
                                    nonempty(&level["effort"]) && nonempty(&level["description"])
                                })
                            })
                        && nonempty(&model["truncation_policy"]["mode"])
                        && model["truncation_policy"]["limit"].as_u64().is_some()
                        && string_array(&model["experimental_supported_tools"])
                        && string_array(&model["input_modalities"])
                        && nonempty(&model["model_messages"]["instructions_template"])
                })
        })
}

pub async fn probe(base: &str, api_key: &str) -> CatalogProbe {
    let Ok(url) = catalog_url(base) else {
        return CatalogProbe::Unsupported;
    };
    if api_key.trim().is_empty()
        || reqwest::header::HeaderValue::from_str(&format!("Bearer {api_key}")).is_err()
    {
        return CatalogProbe::AuthFailed;
    }
    let Ok(client) = crate::proxy::http_client::without_redirects() else {
        return CatalogProbe::Unreachable;
    };
    // Identify the probing application honestly; do not invent an installed CLI version.
    let response = client
        .get(url)
        .bearer_auth(api_key)
        .header("originator", "codex_cli_rs")
        .header(
            "User-Agent",
            concat!("tuzi-switch/", env!("CARGO_PKG_VERSION")),
        )
        .timeout(Duration::from_secs(15))
        .send()
        .await;
    let Ok(mut response) = response else {
        return CatalogProbe::Unreachable;
    };
    let status = response.status();
    if matches!(status.as_u16(), 401 | 403) {
        return CatalogProbe::AuthFailed;
    }
    if status.is_server_error() || status.as_u16() == 429 {
        return CatalogProbe::Unreachable;
    }
    if !status.is_success() {
        return CatalogProbe::Unsupported;
    }
    const MAX_BYTES: usize = 8 * 1024 * 1024;
    if response
        .content_length()
        .is_some_and(|n| n > MAX_BYTES as u64)
    {
        return CatalogProbe::Unsupported;
    }
    let mut bytes = Vec::new();
    loop {
        match response.chunk().await {
            Ok(Some(chunk)) => {
                if bytes.len() + chunk.len() > MAX_BYTES {
                    return CatalogProbe::Unsupported;
                }
                bytes.extend_from_slice(&chunk);
            }
            Ok(None) => break,
            Err(_) => return CatalogProbe::Unreachable,
        }
    }
    match serde_json::from_slice::<Value>(&bytes) {
        Ok(value) if valid_catalog(&value) => CatalogProbe::Supported,
        _ => CatalogProbe::Unsupported,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{
        extract::Query,
        http::{HeaderMap, StatusCode},
        routing::get,
        Json, Router,
    };
    use serde_json::json;
    use std::{
        collections::HashMap,
        sync::{
            atomic::{AtomicUsize, Ordering},
            Arc,
        },
    };

    fn fixture() -> Value {
        json!({"models":[{
            "slug":"synthetic-model", "display_name":"Synthetic", "shell_type":"shell_command", "visibility":"list",
            "supported_in_api":true, "support_verbosity":false, "include_apps_usage_instructions":false,
            "priority":0, "context_window":128000, "max_context_window":128000,
            "supported_reasoning_levels":[{"effort":"low","description":"Synthetic"}],
            "truncation_policy":{"mode":"tokens","limit":10000}, "experimental_supported_tools":[],
            "input_modalities":["text"], "model_messages":{"instructions_template":"Synthetic fixture only"}
        }]})
    }

    async fn serve(router: Router) -> (String, tokio::task::JoinHandle<()>) {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let task = tokio::spawn(async move {
            axum::serve(listener, router).await.unwrap();
        });
        (base, task)
    }

    #[test]
    fn remote_catalog_url_and_shape_are_strict() {
        for base in [
            "https://synthetic.invalid/v1",
            "https://synthetic.invalid/v1/",
            "https://synthetic.invalid/v1/models",
        ] {
            assert_eq!(
                catalog_url(base).unwrap().as_str(),
                "https://synthetic.invalid/v1/models?format=codex"
            );
        }
        for base in [
            "file:///tmp/models",
            "https://user:secret@synthetic.invalid",
            "https://synthetic.invalid?key=secret",
            "https://synthetic.invalid#secret",
        ] {
            assert!(catalog_url(base).is_err());
        }
        assert!(valid_catalog(&fixture()));
        for value in [
            json!({"data":[{"id":"synthetic"}]}),
            json!({"models":[]}),
            json!({"models":[{"slug":"synthetic"}]}),
        ] {
            assert!(!valid_catalog(&value));
        }
        let mut broken = fixture();
        broken["models"][0]["context_window"] = json!(-1);
        assert!(!valid_catalog(&broken));
    }

    #[tokio::test]
    async fn remote_catalog_accepts_full_catalog_with_provider_auth() {
        let (base, task) = serve(Router::new().route(
            "/v1/models",
            get(
                |headers: HeaderMap, Query(q): Query<HashMap<String, String>>| async move {
                    assert_eq!(headers["authorization"], "Bearer SYNTHETIC_CATALOG_KEY");
                    assert_eq!(q.get("format").unwrap(), "codex");
                    Json(fixture())
                },
            ),
        ))
        .await;
        assert_eq!(
            probe(&format!("{base}/v1"), "SYNTHETIC_CATALOG_KEY").await,
            CatalogProbe::Supported
        );
        task.abort();
    }

    #[tokio::test]
    async fn remote_catalog_blocks_redirects_bounds_body_and_classifies_without_echoing_secrets() {
        let hits = Arc::new(AtomicUsize::new(0));
        let seen = hits.clone();
        let (sink, sink_task) = serve(Router::new().route(
            "/stolen",
            get(move || {
                seen.fetch_add(1, Ordering::SeqCst);
                async { "unexpected" }
            }),
        ))
        .await;
        for (status, expected) in [
            (302, CatalogProbe::Unsupported),
            (401, CatalogProbe::AuthFailed),
            (403, CatalogProbe::AuthFailed),
            (404, CatalogProbe::Unsupported),
            (429, CatalogProbe::Unreachable),
            (503, CatalogProbe::Unreachable),
        ] {
            let target = format!("{sink}/stolen");
            let (base, task) = serve(Router::new().route(
                "/models",
                get(move || {
                    let target = target.clone();
                    async move {
                        (
                            StatusCode::from_u16(status).unwrap(),
                            [("location", target)],
                            "SYNTHETIC_CATALOG_KEY",
                        )
                    }
                }),
            ))
            .await;
            let result = probe(&base, "SYNTHETIC_CATALOG_KEY").await;
            assert_eq!(result, expected);
            assert!(!serde_json::to_string(&result)
                .unwrap()
                .contains("SYNTHETIC"));
            task.abort();
        }
        assert_eq!(hits.load(Ordering::SeqCst), 0);
        sink_task.abort();
        for body in [
            "x".repeat(8 * 1024 * 1024 + 1),
            json!({"data":[{"id":"synthetic"}]}).to_string(),
        ] {
            let (base, task) = serve(Router::new().route(
                "/models",
                get(move || {
                    let body = body.clone();
                    async { body }
                }),
            ))
            .await;
            assert_eq!(
                probe(&base, "SYNTHETIC_CATALOG_KEY").await,
                CatalogProbe::Unsupported
            );
            task.abort();
        }
        assert_eq!(
            probe("http://127.0.0.1:1", "").await,
            CatalogProbe::AuthFailed
        );
    }
}
