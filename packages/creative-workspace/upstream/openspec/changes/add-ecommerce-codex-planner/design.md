# Design

Native selects schema by a closed purpose enum: discussion (default) or ecommerce. No renderer-defined schema, command, path, credential or automatic backend fallback. Existing read-only ephemeral threads and disabled tools/MCP remain enforced. The UI retains nine product and two reference slots. Native ecommerce image limit is 12, discussion remains 6, both retain 16 MiB payload limit.

Planning source and supplier model reference persist in a versioned local preference object only. No image payloads or credentials. Missing preferences use supplier and configured DeepSeek before configured preset; stale saved references require explicit reselection. Local models come from probe; connection state is runtime-only. Checkpoint identity includes source, model, effort and input images; reconnecting the same model can continue, but an in-flight request is tied to the connection epoch.

Validation: input/schema compatibility, native protocol, cancellation/disconnect, batch continuation, configured model default, real multi-image planning, native navigation and image generation remain separate gates. Existing public releases remain unchanged until acceptance.

Protocol frames allow 40 MiB for echoed input. Output stays 2 MiB. Unused lifecycle events are not queued; pending bytes are bounded. Production and fake RPC share a bounded reader.
