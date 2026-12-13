pub mod claude;
pub mod codex;
pub mod gemini;
pub mod hermes;
pub mod openclaw;
pub mod opencode;
mod utils;
pub mod workbuddy;

use super::SessionMessage;
use std::path::Path;

pub(crate) type MessageRows = Box<dyn Iterator<Item = Result<Option<SessionMessage>, String>>>;

pub(crate) fn message_rows(provider: &str, source: &str) -> Result<MessageRows, String> {
    let parse = match provider {
        "openclaw" => openclaw::parse_message,
        "workbuddy" => return workbuddy::message_rows(Path::new(source)),
        "claude" => return claude::message_rows(Path::new(source)),
        "hermes" if !source.starts_with("sqlite:") => {
            return hermes::message_rows(Path::new(source));
        }
        "codex" => codex::parse_message,
        _ => {
            return Ok(Box::new(
                super::load_messages(provider, source)?
                    .into_iter()
                    .map(|message| Ok(Some(message))),
            ))
        }
    };
    Ok(Box::new(utils::message_lines(Path::new(source), parse)?))
}
