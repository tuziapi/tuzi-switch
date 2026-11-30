# CODEX-IMAGE-SKILL-1130

用户选择 A：配套脚本直接读取配置、调用供应商；主要在 Codex 使用，在 Skills 广场放推荐入口。复用现有固定 SHA 技能安装，不要求 MCP 或兔子助手常驻。

## 实现

- `skills/codex-provider-image/`：Python 3.11+ 标准库脚本、Skill 指令和 Codex UI 元数据。
- 从 CODEX_HOME 的 config.toml、默认/指定 profile 解析当前落盘供应商；仅读取对应 env_key 的 .env/环境、显式 bearer 或 API-key auth。不会打印凭证，不读取 OAuth tokens，不修改配置。
- `/models` 发现候选。声明类型和已知名称分别标记；候选不等于真实权限。无法识别时可列出全部，依据供应商文档确认，不能遍历付费试调用。
- 多模型打开 loopback 浏览器选择窗口；单模型自动选用。无浏览器可在 Codex 对话选择。选择本身不产生生图调用；取消/超时不自动选第一个。
- OpenAI Images generations/edits；最多四张逐张生成、四张参考图、可选尺寸。保存实际图片，部分失败保留已完成文件，不自动补发可能已计费的请求。
- source 校验防止选择后换供应商或密钥；禁止带凭证重定向，图片 URL 下载不附认证，不接受私网下载。
- Skills 广场推荐排序/标签、Codex 限定目标、Python 3.11 专用探测；新增字段均同步类型、安装检查、UI、原生探测和测试。

## 选择窗口实测修复

Codex 内嵌浏览器表单 Origin 为 `null`，最初校验阻止提交。允许该沙盒来源，但仍要求 loopback Host、随机 256-bit 单次路径令牌、短超时和有效模型，CSP 禁止嵌入及外部资源。未引入远程选择服务。修复后实点 gpt-image-2.5，页面显示已选择且脚本返回相同模型。

## 验证与边界

- 15 项 Python 隔离真实 HTTP/CLI 测试通过：查询/筛选、profile、认证区分、双图保存、参考图 multipart、部分失败、源变化、失效模型、重定向、无效文件、私网 URL、窗口选择/取消及不可信文本转义。无用户真实凭证、无付费请求。
- skill-creator quick_validate 通过（独立临时 venv 的 PyYAML 仅用于验证，Skill 运行不需要它）。
- 广场 UI 合成安装实点通过；模型窗口使用真实本地脚本实点通过。截图在仓库外 `tuzi-switch-artifacts/codex-provider-skill-20261130/`。
- 当前仅 OpenAI Images 兼容协议；不支持 OAuth、代理占位符、coding 专用路径、Responses/聊天生图或异步任务。不会自行把 /coding 换成 /v1。
- 落盘配置不保证等于会话 -c 临时覆盖或正在运行进程的旧配置；Skill 明确要求核对并允许指定 profile。
- Python 3.11 不随 Skill 安装；检查缺失会显示不可用，不自动安装 Python。
- 远程固定 SHA 安装与真实供应商付费调用状态分别记录，不以模拟安装或本地 HTTP 代替。
