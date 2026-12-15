import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { SessionTocSidebar } from "@/components/sessions/SessionToc";
import { buildSessionToc } from "@/components/sessions/utils";

it("shows chapter titles in short conversations and jumps to the original message index", () => {
  const toc = buildSessionToc([
    { role: "user", content: "question" },
    { role: "assistant", content: "body" },
    { role: "chapter", content: "Milestone\nsummary" },
  ]);
  expect(toc.all.map((item) => item.preview)).toEqual([
    "question",
    "Milestone",
  ]);
  const props = {
    onItemClick: vi.fn(),
    onChaptersOnlyChange: vi.fn(),
    hasChapters: true,
  };
  const ui = render(
    <SessionTocSidebar {...props} items={toc.all} chaptersOnly={false} />,
  );
  fireEvent.click(screen.getByRole("button", { pressed: false }));
  expect(props.onChaptersOnlyChange).toHaveBeenCalledWith(true);
  ui.rerender(
    <SessionTocSidebar {...props} items={toc.chapters} chaptersOnly />,
  );
  expect(screen.queryByText("question")).toBeNull();
  fireEvent.click(screen.getByText("Milestone"));
  expect(props.onItemClick).toHaveBeenCalledWith(2);
});

it("keeps short unmarked conversations free of an empty chapter filter", () => {
  const toc = buildSessionToc([{ role: "user", content: "mark_chapter" }]);
  expect(toc.chapters).toHaveLength(0);
  const ui = render(
    <SessionTocSidebar
      items={toc.all}
      hasChapters={false}
      chaptersOnly={false}
      onItemClick={vi.fn()}
      onChaptersOnlyChange={vi.fn()}
    />,
  );
  expect(ui.container).toBeEmptyDOMElement();
});
