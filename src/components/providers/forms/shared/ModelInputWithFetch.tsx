import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { FetchedModel } from "@/lib/api/model-fetch";
import { recommendedModel, type ModelProtocol } from "@/lib/modelCatalog";
import { Download, Loader2, Sparkles } from "lucide-react";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { ModelDropdown } from "./ModelDropdown";

interface ModelInputWithFetchProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  fetchedModels: FetchedModel[];
  isLoading: boolean;
  onFetch?: () => void;
  autoSelectLatest?: boolean;
  protocol?: ModelProtocol;
}

export function ModelInputWithFetch({
  id,
  value,
  onChange,
  placeholder,
  fetchedModels,
  isLoading,
  onFetch,
  autoSelectLatest = false,
  protocol,
}: ModelInputWithFetchProps) {
  const { t } = useTranslation();
  const manuallyEdited = useRef(false);
  const initialValue = useRef(value);
  const applied = useRef(false);
  const recommendation = recommendedModel(fetchedModels, value, protocol);
  useEffect(() => {
    if (value !== initialValue.current && !applied.current)
      manuallyEdited.current = true;
    if (
      autoSelectLatest &&
      !manuallyEdited.current &&
      !applied.current &&
      recommendation &&
      !isLoading
    ) {
      applied.current = true;
      onChange(recommendation.id);
    }
  }, [autoSelectLatest, recommendation?.id, isLoading, value, onChange]);
  const select = (id: string) => {
    manuallyEdited.current = true;
    onChange(id);
  };
  return (
    <div className="space-y-2 min-w-0">
      <div className="flex min-w-0 gap-2">
        <Input
          id={id}
          value={value}
          onChange={(event) => select(event.target.value)}
          placeholder={placeholder}
          autoComplete="off"
          className="min-w-0 flex-1"
        />
        {isLoading ? (
          <span
            role="status"
            className="flex items-center px-3"
            aria-label={t("providerWorkspace.loadingModels")}
          >
            <Loader2 className="h-4 w-4 animate-spin" />
          </span>
        ) : (
          fetchedModels.length > 0 && (
            <ModelDropdown
              models={fetchedModels}
              onSelect={select}
              value={value}
              protocol={protocol}
            />
          )
        )}
        {onFetch && (
          <Button
            type="button"
            variant="outline"
            size="icon"
            disabled={isLoading}
            onClick={onFetch}
            aria-label={t("providerForm.fetchModels")}
          >
            <Download className="h-4 w-4" />
          </Button>
        )}
      </div>
      {recommendation && recommendation.id !== value && !isLoading && (
        <button
          type="button"
          onClick={() => select(recommendation.id)}
          className="flex max-w-full items-center gap-1.5 text-xs text-primary hover:underline text-left"
        >
          <Sparkles className="h-3.5 w-3.5 shrink-0" />
          <span className="break-all">
            {t("providerWorkspace.useRecommended", {
              model: recommendation.id,
            })}
          </span>
        </button>
      )}
    </div>
  );
}
