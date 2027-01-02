# CODEX-CATALOG-0102：Codex 直连自动模型目录

## 范围和实现

用户批准 B 增量适配；起点 `2b3430e1`，分支 `codex/provider-workspace-b`。参照 CC Switch `4ab6bcb3`，设计见 [ADR-033](decisions/0033-codex-remote-model-catalog.md)。仅本地修改、验证和提交，未推送/PR/发布。

- Responses 供应商新增可选开关，默认关闭，开启时探测完整 Codex catalog；普通 `data[]` 模型接口不算兼容。
- 禁止探测跟随重定向，15 秒请求超时、8 MiB 上限、错误仅返回类别；修改地址、Key、配置或协议后关闭开关；迟到结果及卸载后的结果不能回填。
- 直连仅投影 URL，继续使用现有 `env_key`；不复制供应商 Key 到 live TOML，不替换官方登录文件。
- 卡片切换移除前一家生成的目录地址。代理和聚合移除远程目录，使用卡片模型列表；Codex 代理热切换刷新本地列表，关闭代理从当前备份重新投影。
- 新字段为可选 JSON 布尔值，无 SQL 表列变更、无需历史重写；缺省/false/非布尔值均关闭。卡片模型列表和未知目录元数据保存、回填与 JSON 往返保留。旧版本忽略选项、沿用原有目录行为。
- 手写目录不覆盖。自动目录 URL 不写回卡片；备份恢复不增加凭证副本。
- 现有终端入口仅对 Claude 暴露（`src/App.tsx`），不宣称已同步上游 Codex terminal 能力。

## 本地验证

合成值及临时目录；未访问真实供应商或付费模型。

| 检查 | 结果 |
| --- | --- |
| 前端全量 `node node_modules/vitest/vitest.mjs run` | 135 文件 / 1,166 项通过 |
| 最新相关组件与 hook | 3 文件 / 18 项通过 |
| `node node_modules/typescript/bin/tsc --noEmit` | 通过 |
| 直接 Vite 生产构建 | 通过；已有大 chunk、Browserslist 提示 |
| 原生筛选 `remote_catalog codex_config:: aggregation:: proxy:: services::model_fetch::` | 837 项通过 / 1 项既有 CLI 综合用例忽略 |
| 实际 CLI 隔离回环 | Codex 0.180.0-alpha.5.1；1 次目录 GET，env_key 鉴权，结果只含合成新模型，通过 |

原生命令：`TAURI_CONFIG='{"bundle":{"resources":[]}}' NO_PROXY=127.0.0.1,localhost cargo test --lib --features claude-desktop-local -- remote_catalog codex_config:: aggregation:: proxy:: services::model_fetch:: --test-threads=1`。清空 bundle resources 只用于源码测试，不代表安装包资源完整。

可重复 CLI 检查：`python3 scripts/verify-codex-remote-catalog.py /absolute/path/to/codex`。脚本只使用临时 CODEX_HOME、合成 Key、本地 HTTP；断言收到远程合成型号，不将 CLI 内置回退视为成功。

日志：`/tmp/tuzi-remote-catalog-ui-full.log`、`/tmp/tuzi-remote-catalog-ui.log`、`/tmp/tuzi-remote-catalog-native.log`、`/tmp/tuzi-remote-catalog-build.log`。

## 审查和未完成门禁

独立审查进行中。探测客户端如实标识兔子助手版本，未伪造本机 CLI 版本；要求特定 Codex User-Agent 或 client_version 的供应商仍需实测确认。当前目录形状检查不代替所有 Codex 版本的完整反序列化验收。

仍未完成：真实供应商目录联调、Linux 双用户正式包攻击回归、Windows ACL、各平台安装升级、原生余额 WebView 和真实 CLI 全流程。不得据此宣布“无任何问题”或可正式上线。共享提示词、单供应商出站代理仍未集成。
