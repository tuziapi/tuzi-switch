# MARKET-AGENTS-1129：多 Agent 选择与详情布局修订

用户否定上一版窄弹窗，要求改善展示并明确 Skills、MCP、提示词可供其他 Agent 使用。本次沿用精选广场 B 方案，仅本地实现、验证与提交。

## 实现

- 弹窗改为宽屏正文/使用设置双栏，窄屏单栏。个性化正文根据内容及宽度自动展开，取消编辑框内部滚动；详情整体滚动、底部操作固定。复制和保存的用途分别说明，底部始终显示目标 Agent。
- 广场目标列表复用工作台 `WORKSPACE_SUPPORT`，不再锁定 Skills/提示词目标。Skills 提供 Claude Code、Codex、Gemini CLI、OpenCode、Hermes；提示词保存另含 OpenClaw、WorkBuddy；MCP 在 Skills 五者之外支持 WorkBuddy、Grok Build、Pi、MiniMax Code，共九个。
- 提示词可复制到其他助手；上述目标列表表示本项目本地配置适配范围，不代表全部模型、第三方扩展或具体业务效果已验收。Claude Desktop 不作为本轮本地规则/技能目标。未改变工作台原有能力边界。
- 提示词查询和草稿存在状态按目标隔离，切换目标保留编辑内容。收藏个性化模板也可另存其他 Agent 草稿；保存保持禁用，不改 live 规则。
- 已有 MCP 使用原生 `toggleApp` 事务仅启用目标 Agent，不重建用户配置；保留密钥、参数、别名与其他目标状态。调用前重新读取已有项，找不到时拒绝操作。
- 安装与草稿服务入口补目标能力校验；不支持的组合不执行写入。无新增数据库/DTO/目录字段，原有“我的”列表模块未改。

## 验证及边界

- `pnpm typecheck` 通过。
- 四个定向测试文件共 41 项通过：含目标能力边界、MCP 九种目标构造、跨目标 Skills 调用、提示词正文/草稿隔离、收藏跨目标草稿、已有 MCP 参数/别名保护及记录丢失拒绝。
- `pnpm exec vite build` 通过，保留已有大 chunk 等构建警告。
- 浏览器合成 IPC 预览：深浅色、双栏/单栏响应式；Claude Code 草稿保存，MCP 先配置 Claude Code 再启用 Pi 的成功状态；恢复默认窗口尺寸，最终展示 Gemini CLI 目标的个性化弹窗。
- 未写真实工具配置、调用付费服务或重新构建原生安装包；浏览器与接口 Mock 不等同于所有 Agent 的真实任务联调。无 push、PR、发布。
