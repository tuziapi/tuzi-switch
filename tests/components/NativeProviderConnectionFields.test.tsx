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

it("submits intact MiniMax configuration after clearing and typing a model ID", async () => {
  const source = {
    options: { apiKey: "synthetic", extra: { keep: true } },
    models: {
      old: { context: 100, output: 25 },
      other: { context: 200 },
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
  const input = screen.getByDisplayValue("old");
  await user.clear(input);
  await user.type(input, "new");
  expect(input).toHaveValue("new");
  fireEvent.click(
    screen.getByRole("button", { name: "Save synthetic configuration" }),
  );
  expect(save).toHaveBeenCalledWith({
    ...source,
    models: { new: source.models.old, other: source.models.other },
  });
});
