# Skills 环境准备与开发优化提示词

日期：2026-11-30。任务：MARKET-SKILL-1130。用户授权：“这些没有做的都可以开始去实现了”。
分支：`codex/skill-environments-dev-prompts`，基于 `54c69543`。本轮本地实现、验证和提交，无推送、PR、版本更新或发布；公开 v1.6.7 不包含本轮变更。

## 实现

Skills 详情加入环境准备面板。需要 Node 的明确条目复用既有独立 Node/npm/npx 安装器，显示基础环境状态、项目准备清单和可复制的 Agent 准备指令。技能文件安装、基础运行时与项目实际执行分别展示，安装 Node 不会将整个 Skill 标为可运行。

本机依赖检查只支持 Python 3.10+、Pillow、NumPy、FFmpeg、ffprobe。原生固定参数探测，禁止调用方传命令；最多五项，单进程五秒、整次三十秒超时并回收子进程，输出不回传。候选遵守 PATH 顺序去重、仅接受绝对路径，Python 库与选定 Python 一致。未检测到不等同于本机绝对未安装，目标 Agent 和项目 venv 仍须核对。

本轮自动安装范围仅 Node/npm/npx。Python、媒体工具、Remotion/HyperFrames 项目、浏览器、字体和素材尚未实现统一一键安装，当前提供探测及准备指令。不同项目需要遵守锁文件和虚拟环境，不能将机器上的某一库标记为全部项目已就绪。没有新增付费模型调用、素材上传、全局 PATH 修改或真实工具配置写入。

新增十二条原创开发任务模板：故障根因、性能优化、保行为重构、回归测试、前端体验、接口契约、数据库查询与迁移、依赖升级、安全审查、发布回退、架构评估、构建排查。开发任务模板由二条增至十四条；全量任务模板四十二条，加十二条个性化指令共五十四条。沿用输入资料/补充要求、完整预览、复制和默认禁用保存机制。

## 本地 IPC 契约

`check_skill_environment({dependencies: string[]})` 仅接收五种明确 ID，返回 `{id, available: boolean, path: string|null, detail: string}[]`。未知 ID/超限/总超时返回错误，不报成功。Rust Serialize、命令注册、TypeScript DTO/API、组件、模拟预览与测试均配套；无远端接口、数据库或生产迁移。

## 验证

- `pnpm typecheck`：通过。
- `pnpm exec vitest run`：122 文件、1034 项中 1033 通过；唯一失败为旧测试仍断言三十条任务模板，修正为四十二条后 `tests/components/Personalization.test.tsx` 十项复跑全通过。新增二十项覆盖环境缺失、重试、指令路径、模板内容与发现性；未剩失败。
- `pnpm exec vite build`：通过（27.44 秒），保留既有大包、混合导入和浏览器数据过期警告。
- `TAURI_CONFIG='{"bundle":{"resources":[],"externalBin":[]}}' cargo test --manifest-path src-tauri/Cargo.toml skill_environment::tests --lib --no-default-features -- --include-ignored --nocapture`：五项通过，包含真实本机只读探测。Python/Pillow/NumPy 未检测到，FFmpeg/ffprobe 可用；资源覆盖仅用于测试，不是完整打包。
- 合成浏览器实点：纸片分层动画 Node 安装反馈、Python 可用而其他依赖缺失、项目仍待验证、准备指令复制反馈；长详情滚动及固定底部正常。提示词广场五十四项、开发任务十四项；性能模板填充完整预览、复制反馈和保存已添加通过。模拟 clipboard 写入由组件测试核对正文，不能视为真实桌面剪贴板验收。
- `git diff --check`：通过。未重跑未改动的 Node 真实下载专项，既有证据见 11-29 记录。

## 验收边界与回退

尚未构建完整桌面安装包、在真实目标 Agent 运行这些 Skill 或验证全部平台。尤其 Python/项目依赖自动安装及完整视频渲染仍未完成，不能据本轮测试宣称所有 Skills 开箱即用或已达到正式发布条件。

后续发布须在包含本提交的安装包里复验原生按钮、实际环境传递和代表性 Skill 短任务。回退使用本提交的 git revert；新 IPC 无持久数据，Node 环境仍按 ADR-031 保留，不自动删除已有配置引用的目录。
