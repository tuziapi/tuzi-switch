//! CC Switch 4.0.53 selective discovery, adapted to Tuzi's source transactions.
//! Only labels and a process-local revision cross IPC. No connection payloads.
use crate::{
    app_config::{McpServer, MultiAppConfig},
    error::AppError,
    mcp, native_mcp,
    store::AppState,
};
use serde::{Deserialize, Serialize};
use std::{
    collections::{hash_map::RandomState, HashSet},
    hash::BuildHasher,
    sync::LazyLock,
};

#[derive(Clone, Copy, Deserialize, Debug, Hash)]
#[serde(rename_all = "lowercase")]
pub enum Source {
    Claude,
    Codex,
    Gemini,
    Opencode,
    Hermes,
    Workbuddy,
    Grok,
    Pi,
    Mcode,
}

#[derive(Debug, Deserialize, Serialize, PartialEq, Eq)]
pub struct Choice {
    pub id: String,
    pub revision: String,
}

pub fn review(
    state: &AppState,
    source: Source,
    selected: Option<Vec<Choice>>,
) -> Result<Vec<Choice>, AppError> {
    let _guard = super::mcp::mutation_lock()?;
    let servers = match source {
        Source::Grok | Source::Pi | Source::Mcode => {
            use native_mcp::NativeMcpTool;
            let tool = match source {
                Source::Grok => NativeMcpTool::Grok,
                Source::Pi => NativeMcpTool::Pi,
                _ => NativeMcpTool::Mcode,
            };
            return native_mcp::review(state, tool, source, selected);
        }
        Source::Workbuddy => mcp::workbuddy::candidates(state)?.0,
        _ => {
            let mut config = MultiAppConfig::default();
            let read = match source {
                Source::Claude => mcp::import_from_claude,
                Source::Codex => mcp::import_from_codex,
                Source::Gemini => mcp::import_from_gemini,
                Source::Opencode => mcp::import_from_opencode,
                Source::Hermes => mcp::import_from_hermes,
                _ => unreachable!(),
            };
            read(&mut config)?;
            config
                .mcp
                .servers
                .unwrap_or_default()
                .into_values()
                .collect()
        }
    };
    let existing = state.db.get_all_mcp_servers()?;
    let (choices, pending) = select(
        source,
        servers
            .into_iter()
            .filter(|s| !existing.contains_key(&s.id)),
        selected.as_deref(),
    )?;
    if selected.is_some() {
        state.db.insert_new_mcp_servers(&pending)?;
    }
    Ok(choices)
}

pub(crate) fn select(
    source: Source,
    servers: impl IntoIterator<Item = McpServer>,
    selected: Option<&[Choice]>,
) -> Result<(Vec<Choice>, Vec<McpServer>), AppError> {
    static HASH: LazyLock<RandomState> = LazyLock::new(RandomState::new);
    let stale = || AppError::Message("来源已变化，请重新扫描后选择。".into());
    let mut wanted = HashSet::new();
    if let Some(items) = selected {
        if items.is_empty()
            || items
                .iter()
                .any(|item| !wanted.insert((item.id.clone(), item.revision.clone())))
        {
            return Err(stale());
        }
    }
    let mut choices = vec![];
    let mut pending = vec![];
    for server in servers {
        let bytes = serde_json::to_vec(&server).map_err(|_| stale())?;
        let revision = format!("{:016x}", HASH.hash_one((source, bytes)));
        if selected.is_none() || wanted.remove(&(server.id.clone(), revision.clone())) {
            choices.push(Choice {
                id: server.id.clone(),
                revision,
            });
            pending.push(server);
        }
    }
    if !wanted.is_empty() {
        return Err(stale());
    }
    choices.sort_by(|a, b| a.id.cmp(&b.id));
    Ok((choices, pending))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    fn server(id: &str) -> McpServer {
        McpServer {
            id: id.into(),
            name: id.into(),
            server: json!({"command":"synthetic-only"}),
            apps: Default::default(),
            description: None,
            homepage: None,
            docs: None,
            tags: vec![],
        }
    }
    #[test]
    fn mcp_review_revalidates_source_and_omits_connection_payload() {
        let (choices, _) = select(Source::Codex, [server("a"), server("b")], None).unwrap();
        assert!(!serde_json::to_string(&choices)
            .unwrap()
            .contains("synthetic-only"));
        let selected = Some(&choices[1..]);
        let (_, pending) = select(Source::Codex, [server("a"), server("b")], selected).unwrap();
        assert_eq!(pending.len(), 1);
        assert_eq!(pending[0].id, "b");
        let mut changed = server("b");
        changed.server = json!({"command":"changed"});
        assert!(select(Source::Codex, [changed], selected).is_err());
        assert!(select(Source::Codex, [server("a")], selected).is_err());
        assert!(select(Source::Claude, [server("b")], selected).is_err());
    }
    #[test]
    fn mcp_review_duplicate_id_rolls_back_entire_selection() {
        let db = crate::database::Database::memory().unwrap();
        db.insert_new_mcp_servers(&[server("b")]).unwrap();
        assert!(db
            .insert_new_mcp_servers(&[server("a"), server("b")])
            .is_err());
        let rows = db.get_all_mcp_servers().unwrap();
        assert_eq!(rows.len(), 1);
        assert!(rows.contains_key("b"));
    }
}
