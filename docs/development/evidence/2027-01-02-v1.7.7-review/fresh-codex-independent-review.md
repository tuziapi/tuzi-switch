可以合并。针对本次 Linux 安装验收发现的 Codex 干净环境接管失败，原始复现及关联恢复回归已通过；实际新候选跨平台安装门禁仍需执行。

- 审查源码：8fa43a1ec6d9df5108f2973acc12768ca18abc62。
- 原始失败基线：3b0331db6466e3167baa6d92316b5cb565103752；合成 env_key 第三方配置写入成功、auth.json 缺失时，备份报 `Codex auth.json 不存在`。
- 修复后独立复验：5 passed / 0 failed / 0 ignored。包含保留原样的 `review_fresh_env_backed_codex_can_enter_takeover_without_official_login`、扩展新环境接管/恢复、已有认证文件损坏/目录错误拒绝、模型目录热切换停止恢复、OAuth 登录保留。
- 只读检查：整批与单工具接管发现均支持 config-only；已有认证文件读取错误不按空认证处理；新合成 baseline 经正常 add/switch 凭据流程初始化；验收 partial report 保留已通过检查，清理错误不会覆盖主要错误。
- 数据与环境：macOS ARM 原生 Rust 单元测试，合成凭据、临时 HOME 与 SQLite memory；未启动 MySQL/PG、未访问真实凭据或供应商、未做付费调用。TAURI_CONFIG 关闭缺失打包资源，仅用于单元测试，不代表 Linux 实包补验通过。

验证命令（在审查 worktree 执行）：

```sh
TAURI_CONFIG='{"bundle":{"resources":[]}}' CARGO_TARGET_DIR=/Users/sdy09/Documents/tuzi-switch/src-tauri/target cargo test --manifest-path src-tauri/Cargo.toml --lib --features claude-desktop-local -- fresh_env_backed_codex_can_enter_takeover_without_official_login codex_live_missing_auth_does_not_hide_existing_auth_errors remote_catalog_hot_switch_then_stop_restores_directory restore_keeps_live_codex_oauth_login_and_restores_backup_config --test-threads=1
```

原失败日志：`/tmp/tuzi-177-linux-fresh-codex-review.log`；通过日志：`/tmp/tuzi-177-linux-fresh-codex-fixed-review.log`；原复现 patch：`/tmp/tuzi-177-linux-original-failure.patch`。

临时 worktree：`/tmp/tuzi-177-linux-acceptance-review`；复现测试保留在该 worktree，数据库容器未启动。
