import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import {
  fetchModelsForConfig,
  showFetchModelsError,
  type FetchedModel,
} from "@/lib/api/model-fetch";
import { sortModels } from "@/lib/modelCatalog";

/** Credentials live only in component memory, never in a cache/query key. */
export function useFetchedModels(
  baseUrl: string,
  apiKey: string,
  isFullUrl = false,
  modelsUrl?: string,
  scope?: string,
) {
  const { t } = useTranslation();
  const identity = useRef({
    baseUrl,
    apiKey,
    isFullUrl,
    modelsUrl,
    scope,
    generation: 0,
  });
  const previous = identity.current;
  if (
    previous.baseUrl !== baseUrl ||
    previous.apiKey !== apiKey ||
    previous.isFullUrl !== isFullUrl ||
    previous.modelsUrl !== modelsUrl ||
    previous.scope !== scope
  ) {
    identity.current = {
      baseUrl,
      apiKey,
      isFullUrl,
      modelsUrl,
      scope,
      generation: previous.generation + 1,
    };
  }
  const generation = identity.current.generation;
  const sequence = useRef(0);
  const mounted = useRef(true);
  const [state, setState] = useState<{
    generation: number;
    models: FetchedModel[];
    busy: boolean;
  }>({ generation, models: [], busy: false });
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      sequence.current++;
    };
  }, []);
  const handleFetchModels = useCallback(async () => {
    if (!baseUrl.trim() || !apiKey.trim()) {
      showFetchModelsError(null, t, {
        hasApiKey: !!apiKey.trim(),
        hasBaseUrl: !!baseUrl.trim(),
      });
      return;
    }
    const request = ++sequence.current;
    const valid = () =>
      mounted.current &&
      identity.current.generation === generation &&
      sequence.current === request;
    setState({ generation, models: [], busy: true });
    try {
      const models = sortModels(
        await fetchModelsForConfig(baseUrl, apiKey, isFullUrl, modelsUrl),
      );
      if (!valid()) return;
      setState({ generation, models, busy: false });
      if (models.length)
        toast.success(
          t("providerForm.fetchModelsSuccess", { count: models.length }),
        );
      else toast.info(t("providerForm.fetchModelsEmpty"));
    } catch (error) {
      if (!valid()) return;
      setState({ generation, models: [], busy: false });
      // Backend failures can contain third-party data in older app versions.
      // Display a classified message only; never log the original error.
      showFetchModelsError(error, t);
    }
  }, [baseUrl, apiKey, isFullUrl, modelsUrl, generation, t]);
  return {
    fetchedModels: state.generation === generation ? state.models : [],
    isFetchingModels: state.generation === generation && state.busy,
    handleFetchModels,
  };
}
