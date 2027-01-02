# CODEX-CATALOG-0102：Codex 直连自动模型目录

## 范围和实现

用户批准 B 增量适配；起点 `2b3430e1`，分支 `codex/provider-workspace-b`。参照 CC Switch `4ab6bcb3`，设计见 [ADR-033](decisions/0033-codex-remote-model-catalog.md)。最终代码 `f3fdd612ac5f80b498889fc9cbbeaf561d620d5d`；仅本地修改、验证和提交，未推送/PR/发布。

- Responses 供应商新增可选开关，默认关闭，开启时探测完整 Codex catalog；普通 `data[]` 模型接口不算兼容。
- 禁止探测跟随重定向，15 秒请求超时、8 MiB 上限、错误仅返回类别；修改地址、Key、配置或协议后关闭开关；迟到结果及卸载后的结果不能回填。
- 直连仅投影 URL，继续使用现有 `env_key`；不复制供应商 Key 到 live TOML，不替换官方登录文件。
- 卡片切换移除前一家生成的目录地址。代理和聚合移除远程目录，使用卡片模型列表；Codex 代理热切换刷新本地列表，关闭代理从当前备份重新投影。
- 新字段为可选 JSON 布尔值，无 SQL 表列变更、无需历史重写；缺省/false/非布尔值均关闭。卡片模型列表和未知目录元数据保存、回填与 JSON 往返保留。旧版本不识别选项；旧表单保存会重建目录字段，可能丢失开关，返回新版需重新开启。降级前先关闭开关并重切供应商。
- 手写目录不覆盖。自动目录 URL 不写回卡片；备份恢复不增加凭证副本。
- 现有终端入口仅对 Claude 暴露（`src/App.tsx`），不宣称已同步上游 Codex terminal 能力。

## 本地验证

合成值及临时目录；未访问真实供应商或付费模型。

| 检查 | 结果 |
| --- | --- |
| 前端全量 `node node_modules/vitest/vitest.mjs run` | 135 文件 / 1,166 项通过 |
| `node node_modules/typescript/bin/tsc --noEmit` | 通过 |
| 直接 Vite 生产构建 | 通过；已有大 chunk、Browserslist 提示 |
| 原生筛选 `remote_catalog codex_config:: aggregation:: proxy:: services::model_fetch::` | 最终代码 844 项通过 / 1 项既有 CLI 综合用例忽略 |
| 实际 CLI 隔离回环 | Codex 0.180.0-alpha.5.1；1 次目录 GET，env_key 鉴权，结果只含合成新模型，通过 |

原生命令：`TAURI_CONFIG='{"bundle":{"resources":[]}}' NO_PROXY=127.0.0.1,localhost cargo test --lib --features claude-desktop-local -- remote_catalog codex_config:: aggregation:: proxy:: services::model_fetch:: --test-threads=1`。清空 bundle resources 只用于源码测试，不代表安装包资源完整。

可重复 CLI 检查：`python3 scripts/verify-codex-remote-catalog.py /absolute/path/to/codex`。脚本只使用临时 CODEX_HOME、合成 Key、本地 HTTP；断言收到远程合成型号，不将 CLI 内置回退视为成功。

最终验证日志：`/tmp/tuzi-remote-catalog-final-ui.log`、`/tmp/tuzi-remote-catalog-final-types.log`、`/tmp/tuzi-remote-catalog-final-build.log`、`/tmp/tuzi-remote-catalog-auth-final-native.log`。前端全量、类型及构建之后仅有原生恢复修复和文档改动；原生按最终代码复跑。标准 `pnpm build:renderer` 的本机依赖脚本审批限制仍见 [上游核对](2027-01-02-upstream-integration-check.md)，直接构建不代表全新安装及标准入口已经通过。

## 审查和未完成门禁

独立审查在实现提交 `7efebd445bd6b873ad7db6de970b7022ec73346b` 确认一项 P2：热切换后的备份保存卡片设置，不含生成 URL；正常关闭和崩溃恢复所走的 fallback 入口未重新投影，导致自动目录失效。最小用例 `review_remote_catalog_fallback_restore_projects_hot_switch_backup` 修复前 0 通过 / 1 失败，证据 `/tmp/review-codex-catalog-fallback.log`，隔离 worktree `/tmp/review-codex-catalog-7efebd44`。

`7f9e0f05742456a6d49f2ca3475c01606868f42d` 统一两个恢复入口的目录投影和官方登录保护调用。回归使用同一完整“直连 → 接管 → 热切换 → 恢复”场景，分别调用失败回滚、单工具关闭、全部停止、退出保留状态和崩溃恢复入口；另验证原始历史快照的手写本地/远程目录及注释不被改写。842 项原生筛选通过，原失败最小用例独立复验通过。

进一步核对完整 auth 时发现两处基线已有缺陷：

- P1：接管在 OAuth 内容旁添加本地 API Key，恢复逻辑因此把有效登录也当成占位符；热切换备份不含官方登录，恢复写出空 auth。五条退出路径补充最终 auth 断言后均失败，证据 `/tmp/review-codex-catalog-7f9e0f05.log`。
- P2：无备份时从当前供应商重建只写 config，auth 中的本地代理 Key 未清理，后续仍被判为接管残留。相邻 cleanup 路径本来正确；3 条专项中 2 通过 / 1 失败，证据 `/tmp/review-codex-catalog-neighbors.log`。

`f3fdd612ac5f80b498889fc9cbbeaf561d620d5d` 保留当前有效登录、仅删除本地代理 Key；不从旧备份覆盖代理期间已刷新的登录。无备份重建和最终清理共用相同 Key 清理规则。回归补齐新旧本地令牌、登录刷新、无登录状态和全部恢复入口。

最终独立复验精确 `f3fdd612ac5f80b498889fc9cbbeaf561d620d5d`：20 项通过 / 0 失败 / 0 忽略。原 fallback 失败输入、保留原断言的六条恢复路径、SSOT/cleanup、当前登录优先和历史手写目录全部通过；上述 P1/P2 阻塞解除，未发现本次范围内其他阻塞。日志 `/tmp/review-codex-catalog-f3fdd612.log`；隔离 worktree `/tmp/review-codex-catalog-f3fdd612` 保留独立用例。仅临时 HOME、合成凭证与 SQLite 内存库，没有真实上游或数据库容器。

合成浏览器预览已实点默认关闭、探测成功、切本地路由隐藏以及回直连后保持关闭；圆角卡片布局已目视核对。此结果属于 mock UI，不是真实供应商联调。

探测客户端如实标识兔子助手版本，未伪造本机 CLI 版本；要求特定 Codex User-Agent 或 client_version 的供应商仍需实测确认。当前目录形状检查不代替所有 Codex 版本的完整反序列化验收。

仍未完成：真实供应商目录联调、Linux 双用户正式包攻击回归、Windows ACL、各平台安装升级、原生余额 WebView 和真实 CLI 全流程。不得据此宣布“无任何问题”或可正式上线。共享提示词、单供应商出站代理仍未集成。

状态区分：代码完成、本地回归与独立复验通过、合成 CLI/UI 验证通过；真实供应商联调与正式候选验收未完成，未发布，用户验收待进行。
