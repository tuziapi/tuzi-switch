#![allow(non_snake_case)]

use crate::session_manager::{
    self,
    providers::{message_rows, MessageRows},
};

#[tauri::command]
pub async fn list_sessions() -> Result<Vec<session_manager::SessionMeta>, String> {
    let sessions = tauri::async_runtime::spawn_blocking(session_manager::scan_sessions)
        .await
        .map_err(|e| format!("Failed to scan sessions: {e}"))?;
    Ok(sessions)
}

#[tauri::command]
pub async fn get_session_messages(
    providerId: String,
    sourcePath: String,
) -> Result<Vec<session_manager::SessionMessage>, String> {
    let provider_id = providerId.clone();
    let source_path = sourcePath.clone();
    tauri::async_runtime::spawn_blocking(move || {
        session_manager::load_messages(&provider_id, &source_path)
    })
    .await
    .map_err(|e| format!("Failed to load session messages: {e}"))?
}

#[tauri::command]
pub async fn launch_session_terminal(
    command: String,
    cwd: Option<String>,
    custom_config: Option<String>,
) -> Result<bool, String> {
    let command = command.clone();
    let cwd = cwd.clone();
    let custom_config = custom_config.clone();

    // Read preferred terminal from global settings
    let preferred = crate::settings::get_preferred_terminal();
    // Map global setting terminal names to session terminal names
    // Global uses "iterm2", session terminal uses "iterm"
    let target = match preferred.as_deref() {
        Some("iterm2") => "iterm".to_string(),
        Some(t) => t.to_string(),
        None => "terminal".to_string(), // Default to Terminal.app on macOS
    };

    tauri::async_runtime::spawn_blocking(move || {
        session_manager::terminal::launch_terminal(
            &target,
            &command,
            cwd.as_deref(),
            custom_config.as_deref(),
        )
    })
    .await
    .map_err(|e| format!("Failed to launch terminal: {e}"))??;

    Ok(true)
}

#[tauri::command]
pub async fn delete_session(
    providerId: String,
    sessionId: String,
    sourcePath: String,
) -> Result<bool, String> {
    let provider_id = providerId.clone();
    let session_id = sessionId.clone();
    let source_path = sourcePath.clone();

    tauri::async_runtime::spawn_blocking(move || {
        session_manager::delete_session(&provider_id, &session_id, &source_path)
    })
    .await
    .map_err(|e| format!("Failed to delete session: {e}"))?
}

#[tauri::command]
pub async fn delete_sessions(
    items: Vec<session_manager::DeleteSessionRequest>,
) -> Result<Vec<session_manager::DeleteSessionOutcome>, String> {
    tauri::async_runtime::spawn_blocking(move || session_manager::delete_sessions(&items))
        .await
        .map_err(|e| format!("Failed to delete sessions: {e}"))
}

use std::collections::HashMap;
use std::sync::LazyLock;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};
use tauri::ipc::Channel;

static READS: LazyLock<Mutex<HashMap<String, Arc<AtomicBool>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

struct SessionRead(String, Arc<AtomicBool>);
impl SessionRead {
    fn begin(id: String) -> Result<Self, String> {
        let mut active = READS.lock().map_err(|_| "session read unavailable")?;
        if active.contains_key(&id) {
            return Err("duplicate session read".into());
        }
        let token = Arc::new(AtomicBool::new(false));
        active.insert(id.clone(), token.clone());
        Ok(Self(id, token))
    }
    fn check(&self) -> Result<(), String> {
        if self.1.load(Ordering::Relaxed) {
            Err("session read cancelled".into())
        } else {
            Ok(())
        }
    }
}
impl Drop for SessionRead {
    fn drop(&mut self) {
        if let Ok(mut active) = READS.lock() {
            active.remove(&self.0);
        }
    }
}

#[tauri::command]
pub fn cancel_session_read(requestId: String) {
    if let Ok(active) = READS.lock() {
        if let Some(token) = active.get(&requestId) {
            token.store(true, Ordering::Relaxed);
        }
    }
}

fn send_messages(
    mut messages: MessageRows,
    read: &SessionRead,
    mut send: impl FnMut(Vec<session_manager::SessionMessage>) -> Result<(), String>,
) -> Result<usize, String> {
    let mut total = 0;
    let mut batch = Vec::new();
    let mut bytes = 0;
    loop {
        read.check()?;
        let Some(row) = messages.next() else { break };
        let Some(message) = row? else { continue };
        total += 1;
        let size = message.content.len() + message.role.len();
        // Preserve message boundaries. A single long message travels alone.
        if !batch.is_empty() && bytes + size > 128 * 1024 {
            send(std::mem::take(&mut batch))?;
            bytes = 0;
        }
        bytes += size;
        batch.push(message);
        if batch.len() == 64 || bytes >= 128 * 1024 {
            send(std::mem::take(&mut batch))?;
            bytes = 0;
        }
    }
    if !batch.is_empty() {
        read.check()?;
        send(batch)?;
    }
    Ok(total)
}

#[tauri::command]
pub async fn stream_session_messages(
    providerId: String,
    sourcePath: String,
    requestId: String,
    onChunk: Channel<Vec<session_manager::SessionMessage>>,
) -> Result<usize, String> {
    let read = SessionRead::begin(requestId)?;
    tauri::async_runtime::spawn_blocking(move || {
        read.check()?;
        let messages = message_rows(&providerId, &sourcePath)?;
        send_messages(messages, &read, |chunk| {
            onChunk
                .send(chunk)
                .map_err(|_| "session channel closed".into())
        })
    })
    .await
    .map_err(|_| "session read failed")?
}

#[derive(serde::Serialize, Default)]
pub struct SessionMatches {
    keys: Vec<String>,
    skipped: usize,
}

fn search_bodies(
    sessions: Vec<session_manager::SessionMeta>,
    provider: &str,
    query: &str,
    read: &SessionRead,
    load: impl Fn(&str, &str) -> Result<MessageRows, String>,
) -> Result<SessionMatches, String> {
    let mut matches = SessionMatches::default();
    let needle = query.trim().to_lowercase();
    if needle.is_empty() {
        return Ok(matches);
    }
    for session in sessions {
        read.check()?;
        if provider != "all" && provider != session.provider_id {
            continue;
        }
        let Some(path) = session.source_path else {
            continue;
        };
        let Ok(mut messages) = load(&session.provider_id, &path) else {
            matches.skipped += 1;
            continue;
        };
        loop {
            read.check()?;
            let Some(row) = messages.next() else { break };
            let message = match row {
                Ok(Some(message)) => message,
                Ok(None) => continue,
                Err(_) => {
                    matches.skipped += 1;
                    break;
                }
            };
            if message.content.to_lowercase().contains(&needle) {
                matches.keys.push(format!(
                    "{}:{}:{}",
                    session.provider_id, session.session_id, path
                ));
                break;
            }
        }
    }
    Ok(matches)
}

// Search only on explicit request, without writing another copy of transcripts
// to disk. Source paths come from the native session inventory.
#[tauri::command]
pub async fn search_session_content(
    query: String,
    providerId: String,
    requestId: String,
) -> Result<SessionMatches, String> {
    let read = SessionRead::begin(requestId)?;
    tauri::async_runtime::spawn_blocking(move || {
        read.check()?;
        search_bodies(
            session_manager::scan_sessions(),
            &providerId,
            &query,
            &read,
            message_rows,
        )
    })
    .await
    .map_err(|_| "session search failed")?
}

#[cfg(test)]
mod session_read_tests {
    use super::*;
    fn msg(content: String) -> session_manager::SessionMessage {
        session_manager::SessionMessage {
            role: "user".into(),
            content,
            ts: None,
        }
    }
    #[test]
    fn splits_by_count_and_size_without_truncating() {
        let read = SessionRead::begin("batch".into()).unwrap();
        let mut messages: Vec<_> = (0..65).map(|i| msg(i.to_string())).collect();
        messages.push(msg("测".repeat(50000)));
        messages.push(msg("tail".into()));
        let mut lengths = vec![];
        let total = send_messages(
            Box::new(messages.into_iter().map(|m| Ok(Some(m)))),
            &read,
            |part| {
                lengths.push(part.len());
                Ok(())
            },
        )
        .unwrap();
        assert_eq!(total, 67);
        assert_eq!(lengths, [64, 1, 1, 1]);
    }
    #[test]
    fn emits_before_eof_and_stops_before_parsing_another_line() {
        let read = SessionRead::begin("stop-at-first-batch".into()).unwrap();
        let input = (0..64)
            .map(|n| Ok(Some(msg(n.to_string()))))
            .chain(std::iter::once_with(|| panic!("parsed after cancellation")));
        let result = send_messages(Box::new(input), &read, |chunk| {
            assert_eq!(chunk.len(), 64);
            cancel_session_read("stop-at-first-batch".into());
            Ok(())
        });
        assert_eq!(result.unwrap_err(), "session read cancelled");
    }

    #[test]
    fn streamed_jsonl_matches_legacy_with_skipped_rows_and_large_unicode() {
        let temp = tempfile::tempdir().unwrap();
        for provider in ["claude", "codex", "openclaw", "hermes"] {
            let path = temp.path().join(format!("{provider}.jsonl"));
            let mut bytes = b"bad json\n{}\n\xff\n".to_vec();
            for i in 0..130 {
                let content = if i == 70 {
                    "测".repeat(50000)
                } else {
                    i.to_string()
                };
                let message =
                    serde_json::json!({"type":"message", "role":"user", "content":content});
                let kind = if matches!(provider, "openclaw" | "hermes") {
                    "message"
                } else {
                    "response_item"
                };
                let line = serde_json::json!({"type":kind, "message":message, "payload":message});
                bytes.extend_from_slice(line.to_string().as_bytes());
                bytes.push(b'\n');
            }
            std::fs::write(&path, bytes).unwrap();
            let source = path.to_str().unwrap();
            let legacy = session_manager::load_messages(provider, source).unwrap();
            let mut output = Vec::new();
            let read = SessionRead::begin(format!("read-{provider}")).unwrap();
            let n = send_messages(message_rows(provider, source).unwrap(), &read, |chunk| {
                output.extend(chunk);
                Ok(())
            })
            .unwrap();
            assert_eq!(n, 130);
            assert_eq!(output[70].content.chars().count(), 50000);
            assert_eq!(
                serde_json::to_value(output).unwrap(),
                serde_json::to_value(legacy).unwrap()
            );
        }
    }

    #[test]
    fn abort_does_not_cancel_another_read() {
        let read = SessionRead::begin("stop".into()).unwrap();
        let other = SessionRead::begin("keep".into()).unwrap();
        cancel_session_read("stop".into());
        assert!(read.check().is_err());
        assert!(other.check().is_ok());
        drop(read);
        assert!(SessionRead::begin("stop".into()).is_ok());
    }
    #[test]
    fn search_scopes_provider_and_reports_unreadable_records() {
        let read = SessionRead::begin("search".into()).unwrap();
        let rows = ["ok", "bad", "skip"]
            .into_iter()
            .map(|id| session_manager::SessionMeta {
                provider_id: if id == "skip" { "claude" } else { "codex" }.into(),
                session_id: id.into(),
                source_path: Some(id.into()),
                title: None,
                summary: None,
                project_dir: None,
                created_at: None,
                last_active_at: None,
                resume_command: None,
            })
            .collect();
        let result = search_bodies(rows, "codex", "合成Abc", &read, |_, path| match path {
            "ok" => Ok(Box::new(
                std::iter::once(Ok(Some(msg("仅合成ABC内容".into()))))
                    .chain(std::iter::once_with(|| panic!("must stop on first match"))),
            )),
            "bad" => Err("unreadable".into()),
            _ => panic!("wrong provider"),
        })
        .unwrap();
        assert_eq!(result.keys, ["codex:ok:ok"]);
        assert_eq!(result.skipped, 1);
    }
}
