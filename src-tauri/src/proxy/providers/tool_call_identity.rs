//! Resolve Chat tool-call fragments without treating wire indices as identities.
use std::collections::HashMap;

#[derive(Debug, Default)]
pub(super) struct ToolCallIdentity {
    ids: Vec<Option<String>>,
    by_id: HashMap<String, usize>,
    latest: HashMap<Option<usize>, usize>,
}

impl ToolCallIdentity {
    /// IDs win over indices. A new ID with a name starts a distinct call; an
    /// unknown ID without a name is a continuation and cannot rename a call.
    /// After index reuse, ID-less fragments belong to its latest owner. Without
    /// either ID or index, only the most recently addressed call is identifiable.
    pub(super) fn resolve(
        &mut self,
        index: Option<usize>,
        id: Option<&str>,
        has_name: bool,
    ) -> usize {
        let id = id.filter(|id| !id.is_empty());
        let known = id.and_then(|id| self.by_id.get(id).copied());
        let current = self.latest.get(&index).copied().or_else(|| {
            // A first fragment may omit its index. Adopt that state only if it
            // has no explicit index alias yet and there is no conflicting ID.
            let last = *self.latest.get(&None)?;
            let unaliased = !self
                .latest
                .iter()
                .any(|(key, value)| key.is_some() && *value == last);
            let compatible = self.ids[last].as_deref().is_none()
                || id.is_none()
                || self.ids[last].as_deref() == id;
            (unaliased && compatible).then_some(last)
        });
        let position = known
            .or_else(|| {
                current.filter(|&position| {
                    !(has_name
                        && id.is_some()
                        && self.ids[position].is_some()
                        && self.ids[position].as_deref() != id)
                })
            })
            .unwrap_or_else(|| {
                // Internal keys are arrival positions, never arithmetic on the
                // untrusted wire index (which may be usize::MAX).
                let position = self.ids.len();
                self.ids.push(None);
                position
            });
        if self.ids[position].is_none() {
            if let Some(id) = id {
                self.ids[position] = Some(id.to_owned());
                self.by_id.insert(id.to_owned(), position);
            }
        }
        self.latest.insert(index, position);
        self.latest.insert(None, position);
        position
    }
}

#[cfg(test)]
mod tests {
    use super::super::{
        streaming::create_anthropic_sse_stream,
        streaming_codex_chat::create_responses_sse_stream_from_chat,
    };
    use bytes::Bytes;
    use futures::{stream, StreamExt};
    use serde_json::{json, Value};
    use std::collections::{BTreeMap, HashSet};

    fn frame(index: Option<usize>, id: Option<&str>, name: Option<&str>, args: &str) -> Value {
        let mut call = json!({"function": {"arguments": args}});
        if let Some(index) = index {
            call["index"] = json!(index);
        }
        if let Some(id) = id {
            call["id"] = json!(id);
        }
        if let Some(name) = name {
            call["function"]["name"] = json!(name);
        }
        call
    }

    fn events(bytes: Vec<Bytes>) -> Vec<Value> {
        String::from_utf8(bytes.concat())
            .unwrap()
            .lines()
            .filter_map(|line| line.strip_prefix("data: "))
            .map(|data| serde_json::from_str(data).unwrap())
            .collect()
    }

    #[tokio::test]
    async fn both_converters_preserve_tool_identity_and_arguments() {
        let a = |i| frame(i, Some("synthetic_a"), Some("first"), r#"{"a":1}"#);
        let b = |i| frame(i, Some("synthetic_b"), Some("second"), r#"{"b":2}"#);
        let start = |i, id, name| frame(i, Some(id), Some(name), "");
        let args = |i, id, text| frame(i, id, None, text);
        let cases = vec![
            ("reused index", vec![a(Some(0)), b(Some(0))], true),
            ("missing indices", vec![a(None), b(None)], true),
            (
                "maximum index",
                vec![a(Some(usize::MAX)), b(Some(usize::MAX))],
                true,
            ),
            (
                "index changes for same ID",
                vec![
                    start(Some(0), "synthetic_a", "first"),
                    args(Some(9), Some("synthetic_a"), r#"{"a":1}"#),
                ],
                false,
            ),
            (
                "interleaved IDs sharing index",
                vec![
                    start(Some(0), "synthetic_a", "first"),
                    start(Some(0), "synthetic_b", "second"),
                    args(Some(0), Some("synthetic_a"), r#"{"a":"#),
                    args(Some(0), Some("synthetic_b"), r#"{"b":"#),
                    args(Some(0), Some("synthetic_a"), "1}"),
                    args(Some(0), Some("synthetic_b"), "2}"),
                ],
                true,
            ),
            (
                "ID-less continuation follows latest index owner",
                vec![
                    a(Some(0)),
                    start(Some(0), "synthetic_b", "second"),
                    args(Some(0), None, r#"{"b":2}"#),
                ],
                true,
            ),
            (
                "ID-less continuations preserve separate indices",
                vec![
                    start(Some(0), "synthetic_a", "first"),
                    start(Some(1), "synthetic_b", "second"),
                    args(Some(0), None, r#"{"a":1}"#),
                    args(Some(1), None, r#"{"b":2}"#),
                ],
                true,
            ),
            (
                "index arrives after identity",
                vec![
                    start(None, "synthetic_a", "first"),
                    args(Some(7), None, r#"{"a":1}"#),
                ],
                false,
            ),
            (
                "index arrives without merging identified calls",
                vec![a(None), b(Some(0))],
                true,
            ),
            (
                "late identity after arguments",
                vec![
                    args(Some(0), None, r#"{"a":"#),
                    start(Some(0), "synthetic_a", "first"),
                    args(Some(0), None, "1}"),
                ],
                false,
            ),
            (
                "late identity and index",
                vec![
                    args(None, None, r#"{"a":"#),
                    start(Some(7), "synthetic_a", "first"),
                    args(Some(7), None, "1}"),
                ],
                false,
            ),
            (
                "changed continuation ID does not rename",
                vec![
                    start(Some(0), "synthetic_a", "first"),
                    args(Some(0), Some("synthetic_changed"), r#"{"a":1}"#),
                ],
                false,
            ),
            (
                "empty continuation ID does not rename",
                vec![
                    start(Some(0), "synthetic_a", "first"),
                    args(Some(0), Some(""), r#"{"a":1}"#),
                ],
                false,
            ),
            (
                "identity and name arrive separately",
                vec![
                    frame(Some(0), Some("synthetic_a"), None, ""),
                    frame(Some(0), None, Some("first"), r#"{"a":1}"#),
                ],
                false,
            ),
            (
                "missing-index continuation follows last addressed ID",
                vec![
                    start(None, "synthetic_a", "first"),
                    b(None),
                    args(None, Some("synthetic_a"), r#"{"a":"#),
                    args(None, None, "1}"),
                ],
                true,
            ),
        ];
        for (label, calls, two) in cases {
            let expected = if two {
                vec![
                    ("synthetic_a", "first", json!({"a":1})),
                    ("synthetic_b", "second", json!({"b":2})),
                ]
            } else {
                vec![("synthetic_a", "first", json!({"a":1}))]
            };
            // Run both separate chunks and multiple calls in one delta.
            for batched in [false, true] {
                let groups = if batched {
                    vec![calls.clone()]
                } else {
                    calls.iter().cloned().map(|call| vec![call]).collect()
                };
                let mut input: Vec<Result<Bytes, std::io::Error>> = groups.into_iter().map(|calls| {
                    let chunk = json!({"id":"synthetic", "model":"synthetic", "choices":[{"delta":{"tool_calls":calls}}]});
                    Ok(Bytes::from(format!("data: {chunk}\n\n")))
                }).collect();
                input.push(Ok(Bytes::from_static(b"data: {\"choices\":[{\"delta\":{},\"finish_reason\":\"tool_calls\"}]}\n\ndata: [DONE]\n\n")));
                let codex_input: Vec<Result<Bytes, std::io::Error>> = input
                    .iter()
                    .map(|chunk| Ok(chunk.as_ref().unwrap().clone()))
                    .collect();
                let claude = events(
                    create_anthropic_sse_stream(stream::iter(input))
                        .map(Result::unwrap)
                        .collect()
                        .await,
                );
                let codex = events(
                    create_responses_sse_stream_from_chat(stream::iter(codex_input))
                        .map(Result::unwrap)
                        .collect()
                        .await,
                );
                let mut blocks = BTreeMap::new();
                let mut stops = HashSet::new();
                for event in &claude {
                    let index = event["index"].as_u64().unwrap_or(0);
                    match event["type"].as_str() {
                        Some("content_block_start") => {
                            assert_eq!(event["content_block"]["type"], "tool_use", "{label}");
                            assert!(
                                blocks
                                    .insert(index, (event["content_block"].clone(), String::new()))
                                    .is_none(),
                                "{label}"
                            );
                        }
                        Some("content_block_delta") => {
                            assert!(!stops.contains(&index), "delta after stop: {label}");
                            blocks
                                .get_mut(&index)
                                .unwrap()
                                .1
                                .push_str(event["delta"]["partial_json"].as_str().unwrap());
                        }
                        Some("content_block_stop") => {
                            assert!(stops.insert(index), "{label}");
                        }
                        _ => {}
                    }
                }
                assert_eq!(
                    blocks.len(),
                    expected.len(),
                    "Claude {label}, batched={batched}"
                );
                assert_eq!(stops.len(), expected.len(), "Claude stops {label}");
                for (id, name, arguments) in &expected {
                    let (block, args) = blocks
                        .values()
                        .find(|(block, _)| block["id"] == *id)
                        .unwrap();
                    assert_eq!(block["name"], *name, "Claude {label}");
                    assert_eq!(
                        serde_json::from_str::<Value>(args).unwrap(),
                        *arguments,
                        "Claude {label}"
                    );
                }
                let completed = codex
                    .iter()
                    .find(|event| event["type"] == "response.completed")
                    .unwrap();
                let output = completed["response"]["output"].as_array().unwrap();
                assert_eq!(
                    output.len(),
                    expected.len(),
                    "Codex {label}, batched={batched}"
                );
                let added: Vec<_> = codex
                    .iter()
                    .filter(|event| event["type"] == "response.output_item.added")
                    .collect();
                assert_eq!(added.len(), expected.len(), "Codex starts {label}");
                for (id, name, arguments) in &expected {
                    let item = output.iter().find(|item| item["call_id"] == *id).unwrap();
                    assert_eq!(item["name"], *name, "Codex {label}");
                    assert_eq!(
                        serde_json::from_str::<Value>(item["arguments"].as_str().unwrap()).unwrap(),
                        *arguments,
                        "Codex {label}"
                    );
                    let start = added
                        .iter()
                        .find(|event| event["item"]["call_id"] == *id)
                        .unwrap();
                    assert_eq!(
                        start["item"]["id"], item["id"],
                        "Codex stable identity {label}"
                    );
                    assert_eq!(
                        start["item"]["name"], item["name"],
                        "Codex stable name {label}"
                    );
                    let streamed: String = codex
                        .iter()
                        .filter(|event| {
                            event["type"] == "response.function_call_arguments.delta"
                                && event["item_id"] == item["id"]
                        })
                        .map(|event| event["delta"].as_str().unwrap())
                        .collect();
                    assert_eq!(
                        serde_json::from_str::<Value>(&streamed).unwrap(),
                        *arguments,
                        "Codex stream {label}"
                    );
                }
            }
        }
    }
}
