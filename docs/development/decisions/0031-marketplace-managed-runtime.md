# ADR-031：广场 MCP 使用助手独立运行环境

- 日期：2026-11-29
- 任务：MARKET-RUNTIME-1129
- 状态：用户选择 B，本地实现；不包含此次功能的推送、PR 或发布

## 背景与决定

用户在知识记忆图谱安装页遇到“未找到 npx”。旧检查只搜索助手进程 PATH；终端有 Homebrew Node 22/npx 不代表桌面助手或目标 Agent 能找到，并且条目要求 Node >=24。应用原有 Node 侧车不含 npm/npx，继续用于原业务，不挪用或替换。

详情页新增“助手独立运行环境”和“一键安装运行环境”。仅点击才下载，安装进度通过 Tauri Channel 返回，失败可重试。安装环境和配置 MCP 分为两个明确动作，不自动写目标工具配置。

安装来源固定 Node 官方 HTTPS，版本 24.22.3，六种 OS/架构归档 SHA256 固定在原生代码中（与官方 SHASUMS256.txt 核对）。不跟随下载重定向；100 MiB 下载与 350 MiB 解压上限。解压只保留 Node、npm 文件及许可证，拒绝路径逃逸/重复文件，不跟随归档链接。临时目录解压、验证 Node/npm/npx 后在同一文件系统 rename 启用；失败时清理本次暂存。互斥锁阻止重复安装。异常退出遗留的临时目录不自动扫描删除。

位置为 `dirs::data_local_dir()/tuzi-assistant/marketplace-runtime/node-24.22.3`，不放 SQLite、工具配置导出或 WebDAV 的运行环境文件中，不依赖应用安装位置。Unix 根目录 0700，Node 可执行文件 0755。无需管理员权限，不改系统 PATH、Shell 启动文件或全局 Node。

新配置优先使用已验证的独立 Node 绝对路径，参数为 npm 中 npx-cli.js 的绝对路径及固定 MCP 包版本。Windows 同样直接启动 node.exe，不通过 cmd 拼接。仅为该 MCP 配置 PATH（独立 Node 目录优先，其后保留助手进程 PATH），使 npx 子进程也能找到同一 Node。尚未安装独立环境时保留原有系统环境检查。已有 MCP 配置和多 Agent 启用不重写，不自动迁移。

## 替代方案与维护

| 方案 | 优势 | 代价/风险 | 场景 |
|---|---|---|---|
| 系统安装 Node/npm | 所有软件共用 | 管理员权限、版本管理器和 PATH 冲突 | 用户主动管理开发环境 |
| 助手独立环境（采用） | 版本固定、用户目录安装、无需全局修改 | 助手负责版本/摘要维护与跨平台测试；离线首次安装不可用 | 广场一键配置 |

运行环境升级应新增版本目录并重新验证，不能自动删除仍被已有 MCP 配置引用的目录。本轮没有后台自动升级、卸载清理或系统 Node 安装器。已有独立配置使用本机绝对路径；跨电脑复制配置不能假设路径有效，需在目标电脑重新配置。

回退代码可 revert 本任务提交；已由用户安装的目录及目标工具配置不自动删除。旧客户端仍可管理标准 command/args/env 配置，但没有独立环境安装按钮。

## 本地 IPC 字段与兼容

- `marketplace_runtime_status()` 返回 `ready: boolean`、`supported: boolean`、`version: string`、`command: string|null`、`argsPrefix: string[]`、`envPath: string|null`。仅三个实际版本探针均通过才 `ready=true`；未就绪时路径为空。
- `install_marketplace_runtime({onProgress: Channel})` 返回同 DTO。进度字段 `phase` 为 downloading/verifying/extracting/checking/ready，`downloaded` 为字节数，`total` 可空。
- IPC 注册于既有 renderer security guard，只允许受信主窗口调用。无账户/API/数据库新增字段，无生产迁移。
- 前端类型、调用方、原生 Serialize、合成 UI、单元测试同时补齐。签名更新逻辑未改动。

验证和限制见 [实现记录](../2026-11-29-marketplace-managed-runtime.md)。

## 2026-11-30 Skills 扩展

Skills 的明确 Node 依赖条目复用独立安装器，只标记 Node 基础环境就绪。新增只读依赖探测 IPC、项目待验证清单和路径数据形式的准备指令；不从第三方说明生成可执行安装脚本，不自动安装 Python/媒体或项目依赖。字段、验证与剩余边界见 [Skills 扩展记录](../2026-11-30-skill-environments-development-prompts.md)。
