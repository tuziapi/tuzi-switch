import { Channel, invoke, isTauri } from "@tauri-apps/api/core";
import type { SessionMessage, SessionMeta } from "@/types";

export interface DeleteSessionOptions {
  providerId: string;
  sessionId: string;
  sourcePath: string;
}

export interface DeleteSessionResult extends DeleteSessionOptions {
  success: boolean;
  error?: string;
}

export const sessionsApi = {
  async list(): Promise<SessionMeta[]> {
    return await invoke("list_sessions");
  },

  async getMessages(
    providerId: string,
    sourcePath: string,
  ): Promise<SessionMessage[]> {
    return await invoke("get_session_messages", { providerId, sourcePath });
  },

  async streamMessages(
    providerId: string,
    sourcePath: string,
    signal: AbortSignal,
    preview: (first: SessionMessage[]) => void,
  ) {
    signal.throwIfAborted();
    if (!isTauri()) return sessionsApi.getMessages(providerId, sourcePath);
    const requestId = crypto.randomUUID();
    const onChunk = new Channel<SessionMessage[]>();
    const messages: SessionMessage[] = [];
    // The invoke completion can arrive before the final large Channel payload.
    return new Promise<SessionMessage[]>((resolve, reject) => {
      let total: number | undefined;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const cleanup = () => {
        onChunk.onmessage = () => {};
        signal.removeEventListener("abort", abort);
        clearTimeout(timer);
      };
      const fail = (reason: unknown) => {
        cleanup();
        reject(reason);
      };
      const abort = () => {
        void invoke("cancel_session_read", { requestId }).catch(() => {});
        fail(signal.reason);
      };
      const check = () => {
        if (total === undefined) return;
        if (messages.length === total) {
          cleanup();
          resolve(messages);
        } else if (messages.length > total)
          fail(Error("Invalid session message count"));
        else {
          clearTimeout(timer);
          timer = setTimeout(
            () => fail(Error("Incomplete session stream")),
            30000,
          );
        }
      };
      signal.addEventListener("abort", abort, { once: true });
      onChunk.onmessage = (chunk) => {
        if (!messages.length && chunk.length) preview(chunk);
        messages.push(...chunk);
        check();
      };
      void invoke<number>("stream_session_messages", {
        providerId,
        sourcePath,
        requestId,
        onChunk,
      }).then((count) => {
        if (!signal.aborted) {
          total = count;
          check();
        }
      }, fail);
    });
  },

  async searchContent(providerId: string, query: string, signal: AbortSignal) {
    signal.throwIfAborted();
    const requestId = crypto.randomUUID();
    const abort = () => {
      void invoke("cancel_session_read", { requestId }).catch(() => {});
    };
    signal.addEventListener("abort", abort, { once: true });
    try {
      const result = await invoke<{ keys: string[]; skipped: number }>(
        "search_session_content",
        { providerId, query, requestId },
      );
      signal.throwIfAborted();
      return result;
    } finally {
      signal.removeEventListener("abort", abort);
    }
  },

  async delete(options: DeleteSessionOptions): Promise<boolean> {
    const { providerId, sessionId, sourcePath } = options;
    return await invoke("delete_session", {
      providerId,
      sessionId,
      sourcePath,
    });
  },

  async deleteMany(
    items: DeleteSessionOptions[],
  ): Promise<DeleteSessionResult[]> {
    return await invoke("delete_sessions", { items });
  },

  async launchTerminal(options: {
    command: string;
    cwd?: string | null;
    customConfig?: string | null;
  }): Promise<boolean> {
    const { command, cwd, customConfig } = options;
    return await invoke("launch_session_terminal", {
      command,
      cwd,
      customConfig,
    });
  },
};
