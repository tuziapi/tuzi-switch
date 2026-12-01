# MARKET-CREDENTIAL-1201：广场凭证获取与安装提示

## 范围与原因

用户报告 Firecrawl 运行环境已安装但确认安装不可点击，并要求说明密钥来源、请求地址和排查同类问题。分支 `codex/fix-marketplace-install-guidance`，基于测试发布工作树 `f1cd9632`。仅本地修复、验证与提交；未修改真实工具配置、使用真实凭证、付费调用或发布安装包。

运行环境就绪仅表示 Node/npm/npx 可用；Firecrawl 仍缺 `FIRECRAWL_API_KEY`。原先禁用逻辑正确，但运行环境完成提示错误引导用户直接确认，输入框也未说明凭证来源。

## 实施与审计

- 全部 8 个精选 MCP 逐项检查：其中 Firecrawl、Tavily、Apify、Resend 共 4 项需要服务凭证，均新增获取按钮、控制台步骤、默认官方服务连接说明。凭证为对应服务自己的 API Key/token，不复用生图供应商密钥。
- 必填密钥/目录标记；页脚实时说明缺失项及配置加载状态；空白值仍不能安装。环境完成文案不再暗示 MCP 已配置或可以直接确认。
- 已配置条目仍复用原配置；空白禁用输入框说明可在我的 MCP 编辑。没有更改密钥存储、配置写入、目标工具授权或服务地址机制。
- fal AI 视频生成 Skill 增加官方 Keys 入口，说明安装技能不等于配置服务/获得额度。写作和分镜类 Skill 不增加不必要的密钥要求。
- Codex/Hermes 供应商表单只读检查：已有供应商网站/密钥入口与 API 地址机制，不套用上述第三方服务规则。未将此审计扩大宣称为全应用或所有第三方业务调用验收。
- 新增 `mcp.credentialGuides` 为可选静态目录元数据；4 个现有凭证字段全部填齐并有完整性回归。无数据库/IPC/导出格式变更；撤销提交可回退。

## 官方资料核对

2026-12-01 通过 HTTPS 读取下列官方 README/文档，核对密钥入口。网页搜索工具本轮未返回内容，改用只读 HTTP 获取；未登录或创建账户。

- Firecrawl：https://github.com/firecrawl/firecrawl-mcp-server （README 的账户/Keys 和 FIRECRAWL_API_URL 配置说明）；入口 https://www.firecrawl.dev/app/api-keys
- Tavily：https://github.com/tavily-ai/tavily-mcp （Local Installation 前提）；入口 https://app.tavily.com/home
- Apify：https://github.com/apify/apify-mcp-server （API token / Settings → Integrations）；入口 https://console.apify.com/settings/integrations
- Resend：https://github.com/resend/resend-mcp （API Key 和 stdio RESEND_API_KEY）；入口 https://resend.com/api-keys
- fal：https://fal.ai/docs/documentation/setting-up/authentication ；入口 https://fal.ai/dashboard/keys

保持目录固定 npm 版本和本地 stdio 模式，没有根据最新版 README 自动切换为远程 OAuth。

## 验证

- `pnpm exec vitest run tests/components/Marketplace.test.tsx tests/components/RuntimeInstaller.test.tsx tests/components/SkillEnvironmentPanel.test.tsx tests/components/PromptMarketplaceCompatibility.test.tsx`：4 文件、51 项通过。
- `pnpm typecheck`：通过。
- `pnpm exec vite build`：通过；仍有既有浏览器数据陈旧、混合导入及大 chunk 提示。
- CUA 浏览器操作真实 Marketplace 组件的合成预览：Firecrawl 未填密钥 → 模拟 Node 安装完成仍禁用且说明原因 → 输入 SYNTHETIC_NOT_A_REAL_KEY 后启用 → 模拟写入成功、输入清空、已启用。截图检查获取入口/步骤/地址说明及页脚可见。
- 其他三项获取按钮准确 URL、空白输入禁用、清空重新禁用及文件目录缺失由组件回归覆盖。

这里的运行环境和配置写入使用隔离预览 Mock，不是原生安装/第三方服务联调。当前 beta.5 已安装包和公开下载页尚不包含此修复。
