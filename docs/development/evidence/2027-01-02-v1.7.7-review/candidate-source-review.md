# c65f478a 独立候选准入复验

**可以进入候选验收；本轮未发现阻塞候选构建/验收的 P1/P2。不能据此认定整版可发布。**

精确目标 `c65f478a403188ceb84730b705e054692c61fcc7`；隔离 worktree `/tmp/tuzi-177-lifecycle-review-c65f478a`。原失败 worktree 保留，未覆盖。主仓未修改，未接触真实凭据、生产库或真实付费上游。

## 独立执行

1. 精确提交未修改产品代码时，筛选 `services::proxy::tests::reviewer_`、`listener_reconfiguration_`、`whole_takeover_`、`local_auth_`、`proxy::client_auth::tests::`、`proxy::server::`，13/13 通过。日志 `/tmp/tuzi-177-c65f478a-independent.log`。
2. 仅在本 worktree 追加确定性用例 `reviewer_missing_backup_projection_does_not_hold_server_lock`：已接管但缺备份，持有与热切换相同的工具锁，启动端口重配置；等待数据库切至新端口后，验证 server 读锁仍可在超时内取得；释放工具锁，重配置完成且恢复原始配置。1/1 通过。日志 `/tmp/tuzi-177-c65f478a-lock-order.log`。
3. `node --check`：Windows 代理、余额 WebView、Windows 升级三脚本通过；Python AST：Linux 代理、Linux 升级两脚本通过。`git diff --check` 通过。

Rust 命令使用 `TAURI_CONFIG='{"bundle":{"resources":[]}}'` 与共享 `CARGO_TARGET_DIR`，`--lib --features claude-desktop-local -- --test-threads=1`。仅 macOS ARM 源码、临时 HOME、内存 SQLite 和合成回环 HTTP，不代表 Windows/Linux 原生安装包执行。Cargo 已结束，共享 target 已释放。

## 修复判断

- 原绑定失败改写 CLI、旧实例 capability 被新监听接受两条独立失败断言均已通过。
- 端口绑定失败保持旧配置/旧服务/旧 token；成功换端口轮换并拒绝旧 token；运行中的幂等 start 不轮换。
- 整体接管的供应商 Key 同步发生在 capability 投影之前，覆盖已启用历史状态与用户更新 CLI Key。
- 缺备份恢复不再持有 server 写锁等待工具锁，原锁序风险已由独立确定性回归覆盖。
- 现有三工具迁移、无认证全别名拒绝、浏览器头拒绝、作用域、权限及合成上游转发回归通过。
- 不新增 SQLite 字段或迁移；保留 version=1 令牌文件格式，ADR 已明确新监听生命周期轮换与兼容边界。

## 平台验收脚本只读结论

- Windows 代理脚本调用实际安装应用 IPC，反复三次接管/恢复，检查伪造/已撤销/跨工具令牌拒绝、允许请求只携带合成上游 Key；明确以 elevated runner 为范围，不伪称标准用户 ACL 验收。
- Linux 脚本创建不同非 root UID，检查所有挂载别名的匿名请求在上游调用前拒绝、私有文件权限与第二用户不可读、合法转发/恢复。仅合成上游；作为真实签名升级后的新候选检查调用。
- 余额脚本使用已有离线受信 TLS fixture，通过原生外部 WebView 验证具名字段填充、不自动提交、不填 iframe、拒绝外域/异路径/查询参数导航。平台行为尚须真实候选执行。
- Windows 标准用户 ACL 修复的运行结果由主流程单独记录，本次只读核对生产实现使用最小 DACL/Owner 写入、读回校验与子进程限时；未在 macOS 伪称 Windows 执行。

仍需主流程固定新候选 SHA/run/安装包哈希与签名，完成 Windows/Linux 新门禁、三平台升级和原生 UI 验收，再决定发布。此报告不替代这些结果。

临时 worktree：`/tmp/tuzi-177-lifecycle-review-c65f478a`。未启动 MySQL/PG 或数据库容器。
