import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";

const data = vi.hoisted(() => ({
  revision: 0,
  listeners: new Set<() => void>(),
  selectable: vi.fn(() => [{ id: "synthetic", label: "Original" }]),
  configured: vi.fn(() => []),
}));

vi.mock("../upstream/packages/drawnix/src/utils/runtime-model-discovery", () => ({
  getSelectableModels: data.selectable,
  getConfiguredSelectableModels: data.configured,
  runtimeModelDiscovery: {
    getRevision: () => data.revision,
    subscribe(listener: () => void) {
      data.listeners.add(listener);
      return () => data.listeners.delete(listener);
    },
  },
}));

import {
  useConfiguredSelectableModels,
  useSelectableModels,
} from "../upstream/packages/drawnix/src/hooks/use-runtime-models";

it("shares model catalog reads and refreshes changed metadata for the same model ID", () => {
  const canvas = renderHook(() => useSelectableModels("image"));
  const commerce = renderHook(() => useSelectableModels("image"));
  const configured = renderHook(() => useConfiguredSelectableModels("image"));
  expect(commerce.result.current).toBe(canvas.result.current);
  expect(configured.result.current).toEqual([]);
  expect(data.selectable).toHaveBeenCalledTimes(1);
  data.selectable.mockReturnValueOnce([{ id: "synthetic", label: "Updated" }]);
  act(() => {
    data.revision++;
    data.listeners.forEach((listener) => listener());
  });
  expect(canvas.result.current[0].label).toBe("Updated");
  expect(commerce.result.current).toBe(canvas.result.current);
  expect(data.selectable).toHaveBeenCalledTimes(2);
  expect(data.configured).toHaveBeenCalledTimes(2);
});
