# MARKET-1129 精选 MCP / Skills / 提示词广场

日期：2026-11-29。批准方案：B「精选广场＋按需配置」；追加要求：不得影响已有 Skills / MCP 展示。仅本地开发、隔离验证和提交，无 push、PR、发布、生产操作或付费调用。

## 实现与兼容

- 75 个条目：8 MCP、37 Skills、30 原创中文提示词。覆盖电商、视频、设计、PPT、办公、金融、研究、营销、开发、自动化 10 类，支持关键词搜索、详情、来源链接、示例、目标工具及别名。
- 默认进入“我的”；已有列表数据源、名称、顺序、启用状态、编辑/删除入口及官方 MCP 卡片保留。广场单独展示，浏览与切换不写入用户数据。顶部导入、恢复等动作回到“我的”后正常执行。
- MCP 安装先检查 npx、Node 版本和同来源重复项，再写入选定目标配置。API Key 按需填写并在成功后从输入状态清除；写入成功文案不声称目标工具已连通。沿用 MCP 自身凭证配置，不使用账户系统令牌。
- Skills 固定 Git 提交，下载后原生安装；别名仅是展示名，不改技能目录。已有同来源技能保留原版本/别名，新增目标启用前校验冲突，不覆盖未托管文件和本地不同内容。
- 普通提示词填变量后复制，也可加入“我的”。保留 ID 前缀与原生启用保护避免覆盖工具规则文件；已有提示词不被覆盖。填入的资料在添加模板后仍保留。
- 没有新增依赖、数据库列或 API 账户契约字段。新增本地 IPC marketplace_node_version 为受限的 node --version（5 秒超时）。静态字段完整性由测试覆盖。决定与替代方案见 [ADR-030](decisions/0030-curated-marketplaces.md)。

## 来源与质量门槛

社群线索不等于可用性证据。尝试检索 Linux.do / X；本轮未获得可稳定归属并复核的帖子证据，因此没有伪造“推特热推”背书。实际收录依据为作者仓库/官方说明、包元数据、固定提交和分层实测。每个条目保留原始来源，不整篇复制社区提示词。

| 内容 | 来源和实测 | 边界 |
|---|---|---|
| 37 Skills | anthropics/skills 14、coreyhaines31/marketingskills 14、vercel-labs/agent-skills 4、remotion-dev/skills 1、anthropics/financial-services 4；全部下载固定归档，检查 SKILL.md SHA256/相对引用，并通过真实原生隔离安装 | 未逐一验证目标模型生成质量；部分脚本仍需 Python/Node/字体/LibreOffice 等依赖 |
| 4 MCP 协议验证 | Playwright、filesystem、memory、sequential-thinking 的 initialize/tools/list 成功；后三项完成合成基础调用 | Playwright 未执行浏览器业务；跨系统/各目标客户端未验收 |
| 4 按需配置 MCP | Tavily、Firecrawl、Apify、Resend 作者说明与 npm 版本核对 | 无真实 API Key，不声称业务调用通过，界面明确标注 |
| 30 提示词 | 本项目原创中文场景模板，含资料与补充要求变量 | 已验证填写/复制/保存逻辑，生成质量由用户模型与资料决定 |

Shopify MCP 启动超时，暂不收录。Context7 协议握手及工具枚举成功，但无密钥 resolve-library-id 查询失败，亦暂不收录。猜测的 Replicate 仓库无法核实，未添加。视频分类是 Remotion 程序化视频及脚本/分镜提示词，不表示已接入付费视频模型。

证据：[Skills 归档](evidence/marketplace-1129/skill-archives.json)、[MCP 探测](evidence/marketplace-1129/mcp-probes.json)、[npm 元数据](evidence/marketplace-1129/npm-metadata.json)。上述证据含已排除候选，不能按证据数组长度计算收录数。

## 验证

- 前端全量曾为 985 通过、1 项 App 既有集成用例超时；单独复跑该文件 29 项全部通过。没有将其描述为全量一次性全绿。
- 最终广场/原列表专项 23 项：搜索、配置校验、别名、重复与同源保护、Node 版本、模板保留输入，以及 Skills / MCP 默认展示、顺序/状态、往返切换零写入与广场页触发原有导入。
- pnpm typecheck 与 pnpm exec vite build 通过；前端构建复用未改动创作工作区产物，有既有大 chunk 提示。
- 浏览器为合成 IPC 预览：分类/搜索、别名安装、模板填写和复制、必填密钥/成功后清除、深浅色和当前宽度无横向溢出。没有将合成按钮操作认定为真实安装。
- 最终原生 13 项通过：marketplace_templates 4 项（含全部 37 个 Skills 实际下载、安装、SHA256、别名及 DB 启用断言），marketplace_archive_tests 2 项（固定提交不回退/旧分支兼容），skill_sync 7 项既有同步/导入/卸载/恢复回归。安装测试为独立临时主目录和合成数据库，不接触真实凭证。

## 测试隔离事件与恢复

首次原生下载测试发现旧 SkillService 直接使用 dirs::home_dir，忽略测试目录覆盖，创建了 37 个指向该次临时测试目录的 Codex 技能软链接。发现后已告知用户，仅删除 readlink 精确匹配该次测试目录的新增链接，没有清理用户原有文件。随后统一使用 config::get_home_dir，并在测试初始化断言源/目标都位于独立测试根目录，再执行安装验证。最终核查该次测试链接残留为 0。此事不应被“隔离测试通过”掩盖。

## 交付与回退

独立 worktree：`codex/curated-marketplaces`，基于 `cd1469db62dbe1060bc5297a7e4e36e96656eced`。原仓库正在进行的创作工作区修改未合入或更改。仅本地提交，安装版/公网未更新；目标客户端实际调用、跨平台实机、付费服务和用户验收仍未完成。回退可 revert 本任务提交；已安装资料保留原管理机制，不自动删除。
