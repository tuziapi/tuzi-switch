# SEC-PROXY-AUTH-01：本地代理认证修复

用户选择方案 B。仅客户端本地开发、合成验证及本地 commit；无真实凭据、付费模型、push、PR 或发布。

基线 `824e57735809d337f5360ca14bbdeb3d47eb60f8`，任务分支 `codex/proxy-auth-b`。设计见 [ADR-032](decisions/0032-local-proxy-client-auth.md)。

## 验证结果

- 默认特性代理回归：723 项通过。
- 最终扩展回归：`TAURI_CONFIG='{"bundle":{"resources":[]}}' cargo test --manifest-path src-tauri/Cargo.toml --lib --features claude-desktop-local -- 'proxy::' 'codex_config::' 'aggregation::' 'services::codex_image_config::' 'update_current_claude_provider_syncs_live_when_proxy_takeover_detected_without_backup' --test-threads=1`：819 项通过、1 项忽略（需同时安装 Claude Code 与 Codex 的既有 CLI 实测），无失败。覆盖专用 Desktop 会话、图片校验、聚合路由、配置恢复与当前供应商编辑。
- 7 项认证/路由专项：覆盖普通转发与 Images 的所有别名、状态/健康/模型发现、缺失/伪造/旧凭据、回环 IPv4/IPv6、浏览器来源、跨工具令牌、重启复用/撤销、Unix 文件权限、符号链接和损坏存储。
- 三工具迁移：原始备份不被已接管配置覆盖；本地令牌不写入供应商；Codex 认证来源归一；退出接管撤销并恢复配置。
- 本机 TCP + 内存数据库 + 本地上游：Claude 普通/流式、Codex Chat/Responses/Compact、Gemini 均通过；未认证请求上游计数为零，出站只含合成供应商凭据，不含本地令牌。测试显式隔离系统出站代理设置并恢复环境，避免继承本机代理。
- 共享网关：退出最后一个普通 CLI 接管后仍保留已绑定的 Claude Desktop 会话。
- 旧配置/凭据边界：旧占位符迁移、Codex 在接管期间重新 OAuth 登录、供应商编辑同步、重启复用、退出撤销及恢复均有回归。
- 未新增 SQLite 字段或迁移。独立令牌文件 version=1 的首次创建、重开、损坏/非法格式拒绝及文件权限已验证。
- `node node_modules/typescript/bin/tsc --noEmit`：通过。
- `node node_modules/vitest/vitest.mjs run tests/hooks/useProxyStatus.test.tsx tests/components/GlobalProxySettings.test.tsx`：4 项通过。
- `git diff --check` 通过。仅格式化本任务涉及的文件，未引入无关全仓格式变更。

## 环境与限制

- macOS ARM，本地源代码测试。Rust 测试通过 TAURI_CONFIG 禁用打包资源，因为本检出缺少 target/media-runtime；这不是安装包构建或资源验收。
- `pnpm typecheck` 包装器自动触发 install，因已有依赖构建脚本审批配置失败；其对 pnpm-workspace.yaml 的自动修改已撤回。随后直接运行已安装 tsc 成功，未调整依赖或批准构建脚本。
- Docker daemon 未运行，未执行报告中的 Linux 双 Unix 用户安装包复现。Windows ACL、Linux 权限和三平台真实安装升级尚未验收。
- 不将本地 Mock、编译/类型成功等同于真实供应商或 CLI 联调通过。未调用付费模型，未发布修复版本，已安装 v1.7.6 不会自动获得本轮本地代码。

## 交付状态

本地实现及上述合成回归完成。三平台正式安装升级、Linux 双用户和 Windows ACL 实机验收、真实工具全流程及正式发布仍未完成。发布前必须补齐这些门禁。回退时先关闭接管并保持旧版本代理关闭，不能把回退到无认证版本视为安全修复。
