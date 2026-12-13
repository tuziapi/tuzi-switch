import { useRef, useState } from "react";
import { Loader2, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { mcpApi, type McpCandidate } from "@/lib/api/mcp";

const sources = {
  claude: "Claude Code",
  codex: "Codex",
  gemini: "Gemini CLI",
  opencode: "OpenCode",
  hermes: "Hermes",
  workbuddy: "WorkBuddy",
  grok: "Grok Build",
  pi: "Pi",
  mcode: "MiniMax",
};

export function LocalMcpReview({ onImported }: { onImported: () => void }) {
  const [source, setSource] = useState("claude");
  const [entries, setEntries] = useState<McpCandidate[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [notice, setNotice] = useState("");
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  function reset() {
    setEntries(null);
    setPicked(new Set());
    setNotice("");
    setError(false);
  }
  async function review(importing: boolean) {
    if (inFlight.current) return;
    const selection = importing
      ? entries?.filter((item) => picked.has(item.id))
      : undefined;
    if (importing && !selection?.length) return;
    inFlight.current = true;
    setBusy(true);
    reset();
    try {
      const result = await mcpApi.reviewLocal(source, selection);
      if (importing) {
        setNotice(`已导入 ${result.length} 项，其他配置保持不变。`);
        onImported();
      } else if (result.length) {
        setEntries(result);
      } else {
        setNotice("此来源没有可导入的新服务。");
      }
    } catch {
      setNotice("未完成操作。请检查本地配置是否有效或已更改，然后重新扫描。");
      setError(true);
    } finally {
      setBusy(false);
      inFlight.current = false;
    }
  }
  return (
    <section
      className="mb-4 rounded-xl border bg-card p-4 text-sm"
      aria-label="本地 MCP 服务"
    >
      <div className="flex flex-wrap items-center gap-3">
        <div className="mr-auto">
          <h3 className="font-medium">从本机按需导入</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            只列出尚未管理的服务，已有同名配置会跳过。
          </p>
        </div>
        <select
          aria-label="MCP 来源"
          className="rounded-md border bg-background px-2 py-1.5"
          value={source}
          disabled={busy}
          onChange={(e) => {
            reset();
            setSource(e.target.value);
          }}
        >
          {Object.entries(sources).map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        <Button
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => void review(false)}
        >
          {busy ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Search className="size-4" />
          )}
          扫描服务
        </Button>
      </div>
      {notice && (
        <p role={error ? "alert" : "status"} className="mt-3 text-xs">
          {notice}
        </p>
      )}
      {entries && (
        <div className="mt-3 border-t pt-3">
          <div className="max-h-48 space-y-2 overflow-y-auto">
            {entries.map(({ id }) => (
              <label key={id} className="flex items-center gap-2 break-all">
                <input
                  type="checkbox"
                  checked={picked.has(id)}
                  onChange={() => {
                    const next = new Set(picked);
                    if (next.has(id)) next.delete(id);
                    else next.add(id);
                    setPicked(next);
                  }}
                />
                {id}
              </label>
            ))}
          </div>
          <div className="mt-3 flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={reset}>
              取消
            </Button>
            <Button
              size="sm"
              disabled={!picked.size || busy}
              onClick={() => void review(true)}
            >
              导入所选（{picked.size}）
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
