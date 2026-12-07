# ECOM-MCP-ALIGN-1207：兔子 MCP 对齐与测试版发布检查

结论：先解决策划完整性失败再发布下一测试版；兔子 MCP 的基础接入兼容，但不能宣称已与服务端最新体验完成正式联调。

## 范围与来源

用户要求“没有问题就发布新版本”，并核对“查询兔子账户余额”会话中的最新实现。本轮只做源码、会话、公开元数据及远程发布状态核查和现有客户端专项验证；没有把另一会话的授权扩展成在本会话合并或部署 API 服务的授权。

- 客户端基线：`codex/ecommerce-creator-workflow-1206@0164fd2fd9ce50d51218b09fde6a1720894c7e93`，检查前工作树干净。
- 参考会话：`01a2494e-7f1d-7c72-aae5-caa043531a42`，标题“查询兔子账户余额”；已读取最新四轮，包含最终提交结果和原生客户端验收限制。
- API 实现：独立现有工作树 `/Users/sdy09/.codex/worktrees/mcp-once-consent/tuzi-api2`，`feat/709-mcp-once-consent-image-preview@2970528d83174a42ed3df50b56939d5f5f2603b8`，工作树干净，本轮未修改。
- 2026-12-07 10:20（Asia/Shanghai）通过 GitHub 查询：`tuziapi/tuzi-api` PR #710 为 OPEN、`mergedAt=null`、目标 `dev`、HEAD 与上述源码一致；不能把该分支已推送当作已上线。

## 对齐结果

| 项目 | 当前客户端 | 新服务端实现 | 结论 |
| --- | --- | --- | --- |
| 官方地址、首次 OAuth | 固定 `https://api.tu-zi.com/mcp`，通过 Codex 自身登录；预检动态注册与 `none` 认证 | 继续沿用同一地址及原生 OAuth，新增直接执行同意 | 基础协议兼容；无需把服务端业务代码复制到客户端 |
| 账户查询 | 只读调用 `get_account` 和 `get_overview`，读取 `id`、`username`，成功后显示连接状态 | 保留这些字段，`get_account.mcp_policy` 新增直接执行和模型策略信息 | 基础字段兼容；当前“已连接”不能证明直接执行或图片显示通过 |
| 一次授权直接执行 | 未读取或展示 `automatic_execution`；只读检查也不验证写权限 | 新 scope `actions:execute`；旧连接保持逐次审批，可由本人主动升级，升级不扩大业务 scope | 依赖服务端部署、用户明确同意和实际连接权限；客户端不应自动替用户升级 |
| 令牌复用、默认全部模型 | 交由实际 MCP 服务执行，无第二套内置业务逻辑 | 复用符合限制的本人令牌；新配置允许 `*`，已有显式名单保留 | 当前客户端更新本身无法启用这些服务端策略 |
| 图片原生展示 | 工具由 Codex 发现与执行；本地检查只验证文档、账户 | 返回 MCP `image` 内容块与原图 URL；预览失败保留结果，禁止重新收费生成 | 源码无明显传输契约冲突；仍缺目标原生客户端实际展示验收 |

客户端代码参考：`src-tauri/src/official_mcp/mod.rs` 中 `ENDPOINT`、`registration_ready`、`verify`、`run`；`src/lib/api/officialMcp.ts`；`src/components/mcp/OfficialTuziMcpCard.tsx`。API 参考 `mcpserver/tools.go`、`oauth.go`、`consent.go`、`image_preview.go` 和 `model/mcp_consent.go`。本轮按 `pr-break-review` 的历史连接、另一执行路径、取消/重试、协议兼容和新环境方法做针对性核对，不替代 PR #710 的完整安全审查。

## 正式站只读核查

GET `https://api.tu-zi.com/.well-known/oauth-authorization-server` 返回 HTTP 200；响应 Date 为 `Mon, 07 Dec 2026 02:20:01 GMT`。公布的 issuer、动态注册地址和 `none` 认证满足客户端现有预检，已不同于 11 月文档所记的旧阻断状态。

公开 scopes 为 `docs:read account:read keys:read keys:write inference:write tasks:read offline_access`，尚无 `actions:execute`。结合 PR 仍未合并，不能认定一次授权直接执行等新行为已经在正式线路生效。本轮未发起注册、OAuth 登录、账户私有查询、写操作或付费调用；不能据元数据推断现有用户的实际授权。

## 验证与发布条件

- `pnpm exec vitest run tests/components/OfficialTuziMcpCard.test.tsx tests/lib/official-mcp-api.test.ts`：两文件 13 项通过。覆盖连接状态、交互、目标路径和 IPC；不是原生 OAuth 或生图端到端验收。
- 此前新令牌实测见 `2026-12-07-ecommerce-flash1017.md`：三次 HTTP 200，第三方向正常停止却漏掉全部模块，完整策划失败。该问题仍未修复或通过新一轮真实验收，不能满足用户“没有问题”的发布条件。
- 远程测试版本列表确认当前最新为 `opentu-preview-v1.7.1-beta.2`，发布时间 `2026-12-06T11:11:48Z`；发布资产中的源码为 `cecd35047246897c31b2ff6b13ea1bc5047b7cab`。默认指定 Flash 型号的本地改动尚未进入该安装包，不能覆盖已有 beta.2 资产；如后续满足条件，应准备新的测试版本。
- MCP 新版正式联调还需 PR #710 对应服务端统一更新后，通过有效证书的标准 HTTPS 入口验证新连接、旧连接升级、令牌复用和图片显示；不要将“发布客户端安装包”当作“部署 MCP 服务端”。参考 API 运维文档明确禁止新旧服务端混部。
- 本轮无新增业务字段、数据库迁移或历史回填；未改业务代码、API 配置或用户凭证，未推送、构建或发布新版本。记录执行 `git diff --check`。

## 可选推进方式

| 方案 | 优势与适用 | 代价、维护和风险 |
| --- | --- | --- |
| A：按当前客户端发布下一测试版，并明确保留已知限制 | 较快交付默认模型修改，适合接受失败续跑的有限测试 | 策划仍可能漏模块，需持续支持；不能承诺完整体验或最新 MCP 功能已上线 |
| B：先修复策划完整性并复测，再发测试版；MCP 按服务端发布状态单独验收 | 更贴合用户“没有问题再发布”的条件，推荐 | 增加一次实现、专项回归与有界真实验收成本；MCP 新体验仍依赖服务端发布和原生客户端验收，不能由本次安装包构建消除 |
