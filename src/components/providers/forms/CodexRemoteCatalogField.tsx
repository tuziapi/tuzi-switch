import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Loader2 } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import {
  probeCodexRemoteModelCatalog,
  type CodexCatalogProbe,
} from "@/lib/api/model-fetch";
import { hasManualCodexCatalog } from "@/utils/codexModelCatalog";

interface Props {
  baseUrl: string;
  apiKey: string;
  config: string;
  identity: string;
  ready: boolean;
  enabled: boolean;
  onChange: (enabled: boolean) => void;
}

export function CodexRemoteCatalogField(props: Props) {
  const { t } = useTranslation();
  const [state, setState] = useState<CodexCatalogProbe | "checking" | null>(
    null,
  );
  const epoch = useRef(0);
  const latest = useRef(props);
  latest.current = props;
  useEffect(() => {
    epoch.current += 1;
    setState(null);
    return () => {
      epoch.current += 1;
    };
  }, [props.baseUrl, props.apiKey, props.config, props.identity, props.ready]);
  const manual = hasManualCodexCatalog(props.config);
  const unavailable =
    !props.ready || !props.baseUrl.trim() || !props.apiKey.trim();
  async function toggle(checked: boolean) {
    if (!checked) {
      epoch.current += 1;
      setState(null);
      props.onChange(false);
      return;
    }
    if (manual || unavailable || state === "checking") return;
    const request = ++epoch.current;
    const input = props;
    setState("checking");
    let result: CodexCatalogProbe;
    try {
      result = await probeCodexRemoteModelCatalog(input.baseUrl, input.apiKey);
    } catch {
      result = "unreachable";
    }
    const current = latest.current;
    if (
      epoch.current !== request ||
      current.baseUrl !== input.baseUrl ||
      current.apiKey !== input.apiKey ||
      current.config !== input.config ||
      current.identity !== input.identity ||
      !current.ready
    )
      return;
    setState(result);
    if (result === "supported") current.onChange(true);
  }
  const notice = manual ? "manual" : unavailable ? "needConfig" : state;
  return (
    <div className="rounded-2xl border border-border-default bg-muted/20 p-4">
      <div className="flex items-center justify-between gap-4">
        <label htmlFor="codex-remote-catalog" className="text-sm font-medium">
          {t("codexConfig.remoteCatalogLabel")}
        </label>
        <div className="flex items-center gap-2">
          {state === "checking" && (
            <Loader2
              className="h-4 w-4 animate-spin text-muted-foreground"
              aria-hidden
            />
          )}
          <Switch
            id="codex-remote-catalog"
            checked={props.enabled}
            onCheckedChange={toggle}
            disabled={
              !props.enabled && (manual || unavailable || state === "checking")
            }
            aria-describedby="codex-remote-catalog-hint"
          />
        </div>
      </div>
      <p
        id="codex-remote-catalog-hint"
        className="mt-2 text-xs leading-relaxed text-muted-foreground"
      >
        {t("codexConfig.remoteCatalogHint")}
      </p>
      {notice && (
        <p
          role="status"
          className="mt-2 text-xs leading-relaxed text-muted-foreground"
        >
          {t(`codexConfig.remoteCatalogStatus.${notice}`)}
        </p>
      )}
    </div>
  );
}
