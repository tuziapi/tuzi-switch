# MARKET-RUNTIME-1129：MCP 广场一键安装独立运行环境

用户在“知识记忆图谱”详情遇到 npx 未找到，要求在兔子助手内添加一键安装按钮，并明确选择 B：由助手管理独立 Node/npm/npx。本轮不处理此前 GitHub 更新检查 403。

本地分支 `codex/marketplace-managed-runtime`，基线 `58fba220`。在已隔离的 release-v167-publication 工作区实施，不修改其他会话工作区。此次仅本地实现、验证与提交；公开 v1.6.7 及已安装应用未修改。

## 实现

- MCP 详情“使用前准备”下添加独立环境区域，检查状态、一键安装、分阶段进度、失败重试与已就绪状态。
- 从官方固定版本归档下载完整 Node 24.22.3/npm/npx；SHA256 校验、限额、安全解压、临时目录、互斥安装和实际启动探针通过后启用。
- macOS/Linux/Windows 的 ARM64、x64 提供显式归档映射；Windows 使用 ZIP，其他使用 tar.gz。
- 新 MCP 配置绑定独立 Node 和 npx-cli 的绝对路径，并为该 MCP 子进程补齐 PATH，避免目标 Agent 再次找不到 Node。保留固定包版本、用户别名、目录参数、凭证和原有配置保护。
- 安装运行环境不会自动安装 MCP、执行模型任务或改系统环境。环境成功后再点击“确认安装”，成功提示仍要求刷新目标工具并验证调用。
- 缺失环境的旧错误文案引导点击新按钮，无需要求重启助手。

设计、替代方案、回退和新增 IPC 字段见 [ADR-031](decisions/0031-marketplace-managed-runtime.md)。

## 验证

- `pnpm typecheck`：通过。初次缺少此 worktree 的创作依赖链接，补齐本地依赖链接后通过；未改依赖版本或锁文件。
- `pnpm exec vite build`：宿主生产构建通过（现有大包提示保留）。
- `pnpm exec vitest run`：120 文件 / 1,014 项全部通过。其中 34 项广场/运行环境组件覆盖显式安装、进度、失败重试、未知平台禁用、绝对启动路径、检查失败零配置写入，以及既有多 Agent/Skills/提示词保护。
- 原生六项：下载摘要拒绝、路径逃逸/目录校验、重复/超限文件、平台映射、缺失环境状态，以及真实下载安装和 MCP 协议实测全部通过。
- 原生命令：`TAURI_CONFIG='{"bundle":{"resources":[],"externalBin":[]}}' cargo test --manifest-path src-tauri/Cargo.toml marketplace_runtime::tests --lib --no-default-features -- --include-ignored --nocapture`。资源覆盖只用于独立原生测试，未改正式打包配置。首次未覆盖时因 worktree 没有媒体打包资源而停止，不能记为通过。
- Mac ARM 真实官方下载安装：Node/npm/npx 探针通过；npx 在仅含独立 Node 的 PATH 下返回版本；重复安装复用已验证环境。
- 在独立临时 HOME、独立 npm 缓存/配置、无系统 Node 的 PATH 下真实启动 `@modelcontextprotocol/server-memory@2.2.2`，initialize 与 tools/list 返回 9 项工具。未写实际 Codex 配置，未调用模型、支付或真实业务服务。初版实测夹具因 PATH/npm 配置隔离方式未完成握手，修正夹具后重新完整下载验证通过。
- 浏览器使用真实组件与合成 IPC，实际点击“知识记忆图谱 → 一键安装（模拟失败）→ 重试 → 就绪 → 确认安装”，状态和布局正常；明确属于 UI 验证，不称为原生 UI 联调。

## 限制与下一阶段

本轮完成 Mac ARM 原生运行环境与 MCP 协议验证，尚未在 Windows/Linux/Mac Intel 实机安装；未重建整套桌面安装包，也未在实际 Codex 客户端新会话中调用该 MCP。不得据此直接声明所有平台发布验收通过。公开版本和用户已安装应用仍没有此按钮，需后续构建测试包和发布才会出现。
