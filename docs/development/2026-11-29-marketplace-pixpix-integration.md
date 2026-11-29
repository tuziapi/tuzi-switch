# MARKET-INTEGRATE-1129：广场合入电商工作分支

## 授权与范围

用户要求将「新增 MCP、Skills 与提示词广场」的实现集成至「研究并优化 PixPix 详情页」分支，完成后做上线测试。本轮先完成已明确授权的本地合并、验证与独立测试应用构建；测试渠道或正式发布环境已向用户询问，未将“上线测试”解释为切换正式更新入口。

- 目标：`codex/fix-image-delivery-v1.6.6`，合并前 `da6fe4d5`。
- 来源：`codex/marketplaces-latest-20261129`，`41d79271`，12 个新增提交。
- 两会话读取时均 idle，两个工作区干净。采用保留双方历史的 merge。
- 冲突仅 README/progress 顶部记录；保留广场记录，采用目标分支更新后的 v1.6.6 已发布状态，去除重复过时待发布说明。
- 业务代码无冲突；95 项目录、三个真实管理入口、放大的标题切换、详情、多 Agent、别名和个性化功能全部保留。
- 本次不新增字段、依赖、数据库迁移或账户接口。静态目录字段与目标能力校验沿用来源实现及测试。
- 创作工作区和图片 HTTP 代码与目标合并前一致；既有图片保存、六方向及单图重做不被替换。

## 本轮验证

- `pnpm typecheck` 通过。
- `pnpm exec vitest run`：119 文件、1,008 项全部通过。
- `pnpm test:creative`：213 文件通过、1 文件失败；3,258 项通过、1 项 5 秒超时（gemini-omni-request-budget）。单独复跑该文件 12 项全部通过；保留首轮超时记录，不称全量首次全绿。
- `cargo test --manifest-path src-tauri/Cargo.toml --test marketplace_templates --test skill_sync`：12 项通过，真实下载测试 1 项默认忽略，另行显式执行。
- 浏览器合成 IPC 预览确认三个管理页入口、45 Skills / 8 MCP / 42 提示词及 Skills 双栏详情。该检查不替代原生安装验收。
- 原生固定提交及旧分支回退规则测试 2 项通过；显式运行真实目录安装测试成功，全部 45 项 Skills 下载固定版本、安装、别名、数据库启用与 SKILL.md 摘要断言通过（183.50 秒）。

## 本地测试包与原生验收

`pnpm build:local:full` 成功，完整重建创作及宿主产物，包含 Claude 本地运行时及媒体运行时。Mac ARM release app 使用独立身份 `com.tuziswitch.desktop.acceptance`、独立工具资料和禁用 updater 的验收配置；版本仍为 1.6.6，不能当成公开新版。`codesign --verify --deep --strict` 通过，属于 ad-hoc 签名，不宣称公证。

保存的应用：`/Users/sdy09/Documents/tuzi-switch-artifacts/marketplace-integration-20261129/Tuzi Assistant Test.app`。二进制 SHA256：`a78d978c29a873f635048ffaab0dffb0ee2ce810d124ff17badd1da0c092b57f`。测试日志与 verification.json 在同目录，仓库内另存 [精简验收证据](evidence/marketplace-integration-1129/verification.json)。

使用新建临时 `CC_SWITCH_TEST_HOME` 与合成既有 MCP/AGENTS.md 实际启动新包，通过原生 UI 完成：

- 三个管理页、放大标题切换、目录及详情显示；1200×800 原生 MCP 页面标题、切换与操作区可见。
- 现有 synthetic-existing MCP 保留，Playwright MCP 以中文别名写入隔离 Codex 配置；保留原 MCP 参数。未运行该 MCP 的目标客户端业务。
- 知识记忆图谱要求 Node >=24，本机 v22.23.2 时阻止写入；需要 API Key 的 Tavily 缺密钥时安装按钮禁用。
- PPT Skill 实际从固定归档下载、以别名安装至隔离 Claude Code，SKILL.md SHA256 与目录一致。
- 个性化规则保存至隔离 Codex 为禁用草稿；既有 AGENTS.md 字节不变。
- 正常退出并冷启动，两个 MCP、PPT 别名和启用状态、Codex 草稿的禁用状态均在 UI 恢复；只读数据库复核草稿 enabled=0，已有规则仍不变。测试应用正常退出，正式应用未替换。

首次原生捕捉偶发系统错误，重试可访问；原生 select 菜单部分自动化操作未改变选择，最后通过 Codex 工作区进入提示词完成真实 UI 复验，没有用数据库读数冒充 UI 通过。

合并提交 `720ad9fb` 保留来源 `41d79271`；源码对比 `src/src-tauri/tests` 与来源完全一致，创作目录与目标基线完全一致。只清理了一份源证据文件末尾空行，不更改原始测试结论。

## 发布与边界

当前仅本地集成，尚未推送、PR、测试渠道或正式发布。当前公开 v1.6.6 不因此包含广场。未调用付费模型、使用真实账户凭证或改写用户工具配置；跨平台实机与第三方业务效果不因本地回归通过而视为完成。

## 追加测试结论

用户随后明确先本地测试。创作全量复跑 3,259 项通过，但新增故障注入发现安装失败后残留导致重试受阻，尚未修复；本记录中的正常路径通过不构成当前发布放行。见 [MARKET-QA-1129](2026-11-29-marketplace-qa.md)。
