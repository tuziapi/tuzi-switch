import { expect, it } from "vitest";
import {
  filterModelsByVisibility,
  normalizeModelVisibilitySettings,
  type ModelConfig,
} from "../upstream/packages/drawnix/src/constants/model-config";

it("preserves desktop defaults and filters only matching IDs on opt-in", () => {
  const models = [
    "Veo-2.0",
    "veo3.1-pro",
    "HappyHorse-1.0-t2v",
    "gemini-omni-1.1-flash-pro",
    "gpt-5-gizmo-custom",
    "gpt-5",
    "gpt-5.6-sol",
    "happywan",
    "veo-4",
  ].map((id) => ({ id }) as ModelConfig);
  expect(filterModelsByVisibility(models)).toBe(models);
  expect(
    normalizeModelVisibilitySettings({
      hideConfiguredModels: "true" as unknown as boolean,
    }),
  ).toEqual({ hideConfiguredModels: false });
  expect(
    filterModelsByVisibility(models, { hideConfiguredModels: true }),
  ).toEqual(models.slice(-3));
  expect(models).toHaveLength(9);
});
