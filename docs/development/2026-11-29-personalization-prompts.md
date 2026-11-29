# MARKET-PERSONAL-1129：可实际使用的个性化指令

用户要求提示词适合写入自定义个性化，并从 X 等公开来源继续优化。沿用精选广场 B 方案；本轮本地开发、隔离验证和提交，无 push、PR、发布、真实账户写入或付费模型调用。

## 产品差异

| 用途 | 本轮行为 | 使用路径 |
|---|---|---|
| 原有 30 项任务模板 | 保留内容和变量填写 | 填资料 → 复制到单次对话；收藏默认禁用 |
| 新增 12 项个性化指令 | 完整中文正文、可编辑、长度提示、适用范围和自测问题 | 复制到目标应用的自定义指令，手动检查已有内容并保存 |
| 工具规则草稿 | 明确独立操作，默认未启用 | 保存到当前工具的“我的提示词” → 审阅/合并 → 使用现有启用入口 |

新增覆盖日常表达、通俗解释、证据核验、坦诚协作、学习、中文编辑、编程、电商、视频、PPT、数据和双语。总目录 95 项：45 Skills、8 MCP、42 提示词。个性化正文无待填变量且均小于 1,500 字符；正文可自行修改，超过便携建议长度只提示、不截断。

官方说明的不同订阅限制存在差别，界面不将 1,500 当作所有计划统一硬限制。保存到兔子助手不表示同步到 ChatGPT；官方说明无自定义指令 API，本轮不调用任何用户账户。

## 来源与内容审查

2026-11-29 实际直接读取以下原文，HTTP 状态、字节数与 SHA256 保存在 [来源元数据](evidence/personalization-1129/sources.json)。下载原文仅置于 `/tmp/tuzi-personalization-audit`，不将整篇第三方内容纳入代码库。正文为独立编写，不包装为作者原版、官方背书或实测效果保证。

| 来源 | 使用方式 |
|---|---|
| [OpenAI 官方自定义指令说明](https://help.openai.com/en/articles/8096356-chatgpt-custom-instructions) | 核对设置路径、长度与无写入 API 的边界 |
| [X · Nivi，2023-07-24](https://twitter.com/nivi/status/1683621899254001665) | 参考条理、主动建议、标明推测；不照搬专家假设、消费偏好和弱化时效说明 |
| [X · Matt Shumer，2023-09-08](https://twitter.com/mattshumer_/status/1700169043406123294) | 参考保留原意、改善表达；不将固定三轮草稿作为长期默认 |
| [Simon Willison · Prompts I use](https://simonwillison.net/guides/agentic-engineering-patterns/prompts/) | 参考项目偏好限定作用范围与校对实践 |
| [David Shapiro · ChatGPT Custom Instructions](https://github.com/daveshap/ChatGPT_Custom_Instructions) | 参考 README 的目标、背景、约束及输出结构 |
| [Fabric · analyze_claims](https://github.com/danielmiessler/fabric/blob/main/data/patterns/analyze_claims/system.md) | 参考论点支持/反驳证据的组织，不复刻标签评分系统 |

X 原帖通过 Simon Willison 的历史链接找到 swyx 帖，再从该帖实际链接定位 Nivi/Matt 原文；不把社区浏览量等同于有效性。两篇 X 原帖是 2023 年内容，不称为最新推荐。

排除 AutoExpert 整套复制：其仓库 README 明示 CC BY-NC-SA 4.0，且包含旧模型/运行时假设，本轮不收录其正文。LINUX DO 本轮读取受 403 限制，未收录未核实的帖子。最初搜索接口未返回可复核内容，过程中关于 Tibo/部分 LINUX DO 帖子“已核实”的进度说明已向用户更正；这些作者及未核实链接没有进入最终目录。

## 实现与兼容

- 静态目录新增 `prompt.purpose`（task/personalization）、可选 `prompt.testCriteria` 和 `references`。所有 42 项 prompt 均填齐 purpose；12 项个性化均有正文、自测及来源说明。未新增数据库列、服务端 DTO 或依赖。
- 个性化收藏仍用 `market-template:`，原生拒绝启用；保存编辑后的正文，不覆盖既有收藏。
- 明确点击“保存为工具规则草稿”使用独立 `market-rule:` ID、enabled=false。若同 ID 已存在，提示到“我的提示词”编辑，避免覆盖已有版本与别名。
- 发现原有普通禁用项保存逻辑在没有已启用记录时会清空 live 规则文件。为新增 `market-rule:` 的未启用草稿做限定保护：首次保存及编辑只写数据库；此前已启用项的显式禁用、显式启用仍沿用原有语义。
- 默认“我的”列表、既有 MCP/Skills 显示和行为保持原实现。普通模板仍不能直接成为规则；不存在自动安装/启用/发送模型请求。
- 规则启用会替换目标工具当前规则（既有流程保存旧规则）；UI 明示先审阅/合并，不宣称自动合并。
- 回退建议：撤销本轮代码前保留并导出需要的草稿。旧客户端没有新增草稿保存保护，避免在旧版继续编辑此类禁用草稿；已启用规则按原有管理入口处理，不自动删除用户资料。

## 验证与边界

- `pnpm typecheck` 与 `pnpm exec vite build` 通过；最终宿主构建 19.38 秒，沿用既有创作产物，保留既有 chunk 大小/混合导入警告，未重打包原生应用。

- 35 项前端定向测试通过：用途筛选、正文可编辑/复制、修改后收藏、未启用草稿保存、冲突拒绝、空值/变量拒绝、保存失败可重试、收藏原文回显、长度不截断、既有 MCP/Skills 展示回归。
- 原生 `marketplace_templates`：5 项通过，1 项网络下载测试按默认 ignored。新增真实临时文件测试覆盖 Claude 原有规则不变、显式启用及旧规则备份、禁用行为，以及 Codex 草稿保存不创建/不改写 AGENTS.md。
- 浏览器使用合成 IPC，检查分类、完整编辑器、草稿保存成功/禁用状态与深色布局。不构成用户真实账户自定义指令写入验收。
- 未调用模型验收 12 套预设效果，未修改真实 ChatGPT 个性化或真实工具规则。每项附自测问题及判断标准，避免将结构检查包装为业务效果保证。
