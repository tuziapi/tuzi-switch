import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { NativeProviderConnectionFields } from "@/components/providers/NativeProviderConnectionFields";

vi.mock("@/components/providers/forms/hooks/useFetchedModels", () => ({
  useFetchedModels: () => ({
    fetchedModels: [],
    isFetchingModels: false,
    handleFetchModels: vi.fn(),
  }),
}));

it("keeps the editing target across connection changes and resets it for external JSON", () => {
  const change = vi.fn();
  const props = { tool: "mcode" as const, onChange: change, disabled: false };
  const view = render(
    <NativeProviderConnectionFields
      {...props}
      value={JSON.stringify({
        options: { apiKey: "synthetic" },
        models: { "1": { context: 100 }, "2": { context: 200 } },
      })}
    />,
  );
  fireEvent.change(screen.getByDisplayValue("1"), {
    target: { value: "first" },
  });
  view.rerender(
    <NativeProviderConnectionFields
      {...props}
      value={change.mock.lastCall![0]}
    />,
  );
  expect(screen.getByDisplayValue("first")).toBeVisible();
  fireEvent.change(screen.getByDisplayValue("synthetic"), {
    target: { value: "synthetic-new" },
  });
  view.rerender(
    <NativeProviderConnectionFields
      {...props}
      value={change.mock.lastCall![0]}
    />,
  );
  fireEvent.change(screen.getByDisplayValue("first"), {
    target: { value: "2" },
  });
  expect(screen.getByRole("alert")).toBeVisible();
  expect(screen.getByDisplayValue("first")).toBeVisible();
  const external = {
    models: { external: { context: 300 }, keep: { context: 400 } },
  };
  view.rerender(
    <NativeProviderConnectionFields
      {...props}
      value={JSON.stringify(external)}
    />,
  );
  fireEvent.change(screen.getByDisplayValue("external"), {
    target: { value: "renamed" },
  });
  expect(JSON.parse(change.mock.lastCall![0])).toEqual({
    models: { renamed: { context: 300 }, keep: { context: 400 } },
  });
});

it.each(["old", "1"])(
  "submits intact MiniMax configuration after clearing and typing model ID %s",
  async (originalId) => {
    const editedModel = { context: 100, output: 25 };
    const source = {
      options: { apiKey: "synthetic", extra: { keep: true } },
      models: {
        [originalId]: editedModel,
        ...(originalId === "1"
          ? { "2": { context: 200 } }
          : { other: { context: 200 } }),
      },
    };
    const save = vi.fn();
    function Form() {
      const [value, setValue] = useState(JSON.stringify(source));
      return (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            save(JSON.parse(value));
          }}
        >
          <NativeProviderConnectionFields
            tool="mcode"
            value={value}
            onChange={setValue}
            disabled={false}
          />
          <button type="submit">Save synthetic configuration</button>
        </form>
      );
    }
    const user = userEvent.setup();
    render(<Form />);
    const input = screen.getByDisplayValue(originalId);
    await user.clear(input);
    await user.type(input, "new");
    expect(input).toHaveValue("new");
    fireEvent.click(
      screen.getByRole("button", { name: "Save synthetic configuration" }),
    );
    expect(save).toHaveBeenCalledWith({
      ...source,
      models: {
        new: editedModel,
        ...(originalId === "1"
          ? { "2": { context: 200 } }
          : { other: { context: 200 } }),
      },
    });
  },
);

it("keeps the same active MiniMax key while clearing and retyping", async () => {
  const source = {
    options: {
      apiKey: "synthetic-stale",
      apiKeys: [
        { id: "disabled", key: "synthetic-disabled", enabled: false },
        { id: "active", key: "synthetic-active", name: "primary" },
        { id: "backup", key: "synthetic-backup", name: "backup" },
      ],
    },
    models: { synthetic: {} },
  };
  const save = vi.fn();
  function Form() {
    const [value, setValue] = useState(JSON.stringify(source));
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save(JSON.parse(value));
        }}
      >
        <NativeProviderConnectionFields
          tool="mcode"
          value={value}
          onChange={setValue}
          disabled={false}
        />
        <button type="submit">Save synthetic key</button>
      </form>
    );
  }
  render(<Form />);
  const user = userEvent.setup();
  const input = screen.getByLabelText("API Key");
  expect(input).toHaveValue("synthetic-active");
  await user.clear(input);
  expect(input).toHaveValue("");
  await user.type(input, "synthetic-new");
  await user.click(screen.getByRole("button", { name: "Save synthetic key" }));
  expect(save).toHaveBeenCalledWith({
    ...source,
    options: {
      apiKey: "synthetic-new",
      apiKeys: [
        source.options.apiKeys[0],
        { key: "synthetic-new", name: "primary", enabled: true },
        source.options.apiKeys[2],
      ],
    },
  });
});
