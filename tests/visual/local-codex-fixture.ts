// Synthetic App Server host IPC. Never starts a CLI or makes network requests.
const fixture = {
  fail: false,
  probeFail: false,
  hold: false,
  calls: [] as { model: string; prompt: string; images: string[] }[],
  cancelled: new Set<string>(),
  content: JSON.stringify({
    content: "Codex 已整理生成计划，请确认。",
    next: [
      {
        mcp: "generate_image",
        args: { prompt: "SYNTHETIC CODEX IMAGE", count: 1 },
      },
    ],
  }),
};
(window as any).__localCodexFixture = fixture;
export async function localCodexPreviewIPC(command: string, args: any) {
  if (command === "creative_codex_probe") {
    if (fixture.probeFail) throw "codex_not_found";
    return {
      defaultModel: "synthetic-codex",
      models: [
        {
          id: "synthetic-codex",
          name: "Codex QA",
          efforts: ["low", "high"],
          defaultEffort: "high",
          supportsImages: true,
        },
        {
          id: "synthetic-codex-alt",
          name: "Codex QA 2",
          efforts: ["medium"],
          defaultEffort: "medium",
          supportsImages: false,
        },
      ],
    };
  }
  if (command === "creative_codex_cancel") {
    fixture.cancelled.add(args.requestId);
    return;
  }
  fixture.calls.push({
    model: args.request.model,
    prompt: args.request.prompt,
    images: args.request.images,
  });
  args.onEvent.onmessage({ type: "ready" });
  if (fixture.fail) throw "codex_connection_lost";
  args.onEvent.onmessage({
    type: "delta",
    content: "",
    reasoning: "SYNTHETIC CODEX SUMMARY：先整理提示词。",
  });
  while (fixture.hold && !fixture.cancelled.has(args.request.requestId))
    await new Promise((r) => setTimeout(r, 50));
  if (fixture.cancelled.delete(args.request.requestId)) throw "codex_cancelled";
  const content = args.request.purpose === "ecommerce" ? JSON.stringify({
    imageObservations: ["合成界面测试：商品外观观察"], styleObservations: ["合成界面测试：风格分析"], missingFacts: ["此数据仅供界面测试"],
    directions: [{ name: "合成策划方向", description: "合成商业视觉规范", palette: "#163b58",
      modules: Array.from({length: Number(args.request.prompt.match(/每个方向恰好(\d+)个/)?.[1] || 4)}, (_,i)=>({label:`合成模块${i+1}`,prompt:"合成示例：商品居中，柔和侧光。",title:"合成标题",subtitle:"合成副标题"})) }],
  }) : fixture.content;
  for (let i = 0; i < content.length; i += 24) {
    if (fixture.cancelled.delete(args.request.requestId))
      throw "codex_cancelled";
    args.onEvent.onmessage({
      type: "delta",
      content: content.slice(i, i + 24),
      reasoning: "",
    });
    await new Promise((r) => setTimeout(r, 25));
  }
  args.onEvent.onmessage({
    type: "complete",
    content,
    reasoning: "SYNTHETIC CODEX SUMMARY：先整理提示词。",
  });
}
