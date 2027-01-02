# 供应商工作区 B：实施与安全验证

日期：2027-01-02。任务：PROVIDER-UX-0102 / SEC-ADJACENT-0102。用户已选 B；分支 `codex/provider-workspace-b`，基线 `93e4b5c0`。仅本地开发、合成验证与提交；未 push、PR、安装覆盖或发布。原代理认证修复及跨平台限制见 [代理验收记录](proxy-auth-verification.md)。

本地安全提交：`b1679058`。界面与记录提交为本文件所属的后续提交；父基线代理修复：`93e4b5c0`。

## 交付行为

- 通用供应商列表与 Native 工具列表增加常驻搜索；通用列表增加全部、使用中/已配置、待配置筛选。卡片采用中性色、圆角、轻边框及文字状态；保留启用和编辑，低频操作集中到文字菜单。凭据显示“凭证已配置”，不展示 Key 片段。
- 通用表单按基本信息、连接与模型、高级配置分区，原始配置可折叠；统一供应商、WorkBuddy 和 Grok/Pi/MiniMax 接入共享模型交互。各工具仍使用原生配置字段和独立适配逻辑，Pi 模型元数据、MiniMax 其他模型/选项及未知字段保留。环境/文件凭证引用不被 Native 模型获取当成字面 Key 发送。
- 端点候选按需展开，区分当前/备用、显示测速时间；迟到测速不能覆盖用户的新选择。候选新增/删除沿用原有立即保存语义，并明确提示取消表单不回滚候选；本轮未改成整体事务。
- 模型按当前家族优先、家族内整数版本倒序；6.10 高于 6.9，6.3 高于 6.2。同版本稳定版优先，推荐排除预览及明确不兼容项。跨家族不比较版本；能力缺失显示未验证。提供搜索、手填和显式推荐操作；大目录每次渲染最多 150 项，搜索仍覆盖全部结果。
- 新建未编辑的单模型字段在首次成功获取后可采用同家族推荐；已有/手填选择不自动改写。多模型映射保留显式选择；未获取目录时保留原有离线兜底。地址、Key、协议来源改变时目录失效，旧请求不得写回新表单。没有把未经核实的“6.3”型号硬编码为默认。

没有新增数据库表、列、持久化 DTO 或迁移。新增组件 props 与翻译键均为界面内部字段；三种语言已同步。原始工具字段的历史读取/保存语义由既有测试与新增 Native 元数据保留测试覆盖。

## 安全发现与处置

| 编号 | 影响与触发条件 | 证据与处置 |
|---|---|---|
| SEC-02 | 供应商模型目录错误正文回显 Key 时，凭证会进入界面错误/诊断通道 | 隔离 HTTP 上游先复现失败断言，修复后回归通过；不读取错误正文、返回安全错误分类、禁止自动重定向、拒绝含 userinfo/query/fragment 的地址，成功响应保留 8 MiB 上限 |
| SEC-03 | 余额查询窗口后续导航未核对来源，可能把 Key 注入非预期页面；原生跨域利用仍为源码推断 | 原生精确 HTTPS origin/path 允许列表，导航和加载检查；脚本再次检查顶层来源/路径，只填唯一且明确命名的 Key 字段，取消自动提交。原生谓词与实际注入脚本测试通过，不冒充真实 WebView 导航验收 |
| SEC-04 | 用户导入或 WebDAV 拉取被修改的 SQL 备份时，仅文件头检查不能阻止 SQL 附加/写入临时库以外的数据库 | `sql_import_cannot_write_an_attached_database` 在修复前失败，受测执行函数实际创建了临时目录中的外部合成数据库。日志 `/tmp/tuzi-sql-import-repro.log`。两条导入路径统一加 SQLite authorizer：仅允许备份重建所需操作、main 数据库与指定 PRAGMA；拒绝 ATTACH、VACUUM INTO、触发器/视图、虚拟表和任意函数，设执行时限；返回固定错误，不把导入内容写入错误 |

SQL 选择原生操作授权器而非关键字正则：可正确区分数据字符串中的 `ATTACH` 和可执行语句。当前正式导出的表、索引、数据及版本 PRAGMA 可往返；用户手工扩展的触发器、视图或任意 SQL 不再支持导入。无 schema 迁移，应用自行执行的升级迁移在导入授权器撤销后继续正常运行。该防护约束 SQL 执行，不能证明导入的供应商/MCP/Skills 业务配置可信。

## 相邻边界检查

本轮检查了深链确认入口与兑换票据固定地址/禁止重定向、深链日志去查询值、图片出站 Header 白名单、WebDAV ZIP 的 enclosed path/累计解压大小/条目数限制、SQL 导入、同步本地表保留与代理凭据独立文件路径。代理凭据不在 SQL 表或 Skills 打包目录；恢复后接管配置归属及令牌轮换继续以此前代理专项验收为准。

没有因此宣称全仓安全：未逐条验证所有诊断日志和第三方上游错误、真实 WebDAV 服务、所有历史备份、跨平台文件 ACL、插件和附件的全部处理链。数据库专项使用真实 SQLite 内存/临时文件；本项目此路径不使用 MySQL/PG，未启动外部数据库或访问生产。

## 验证

- 前端专项：16 文件、107 用例通过；覆盖模型排序与选择保护、来源竞态、测速竞态、脚本来源约束、列表/菜单、通用表单、Codex 编辑/凭证引用、WorkBuddy、Native 工具、Claude Desktop 目录、统一供应商和连接模式。日志 `/tmp/tuzi-provider-final-tests.log`。环境中的 CodeMirror/jsdom 几何测量警告存在，未导致用例失败。
- `node node_modules/typescript/bin/tsc --noEmit`、`node node_modules/vite/bin/vite.js build` 和 `git diff --check` 通过；Vite 提示既有大分包和浏览器数据过旧。本轮未升级依赖。最终类型检查与构建复跑通过。
- 原生专项：33 项全部通过（模型获取/余额谓词 28 项，SQL 导入与备份相关 5 项）。包含无凭证错误回显、重定向不发往目标、404/405 回退、超大响应拒绝、URL 校验、正常导出/旧数据往返和同步本地表保留。日志 `/tmp/tuzi-provider-native-final.log`。
- 实际 React 组件的浏览器合成 IPC 预览通过：搜索、筛选、更多菜单、目录顺序、键盘上下导航、选择与保存 payload、展开端点、切换端点后清空旧目录。已保存 `gpt-6-astra` 获取后保持不变，主动选择合成 `gpt-6.3-astra` 后提交内容正确。
- 浅色/深色截图已留存；窄窗口请求 600px 时浏览器最小实际宽度为 800px，DOM 宽度与视口同为 800，无横向溢出。未将它记录成 600px 实测。原生 WebView、真实供应商、Linux 双用户安装包、Windows ACL 仍需独立验收。

预览启动（仅合成内容，无真实 Key/工具写入）：

```sh
node node_modules/vite/bin/vite.js --config tests/visual/vite.config.ts --port 5196
```

原生专项命令：

```sh
NO_PROXY=127.0.0.1,localhost no_proxy=127.0.0.1,localhost TAURI_CONFIG='{"bundle":{"resources":[]}}' cargo test --manifest-path src-tauri/Cargo.toml --lib -- database::backup::tests model_fetch:: balance_query_tests --test-threads=1
```

页面 `/provider-workspace.html`，可用 `?edit`、`?new`、`?dark`、`?tool=gemini`、`?tool=claude`。截图来自真实组件，不是最终原生安装包。

![列表](evidence/provider-workspace-20270102/list-light.jpg)
![模型选择](evidence/provider-workspace-20270102/editor-light.jpg)
![深色编辑](evidence/provider-workspace-20270102/editor-dark.jpg)

本记录是实现者的验证记录，不是独立 PR 复审；未创建或审查 PR。

## 发布复审后的修复（2027-01-02）

用户要求继续修复独立审查确认的两项问题。首轮修复 `431a041a`，父提交 `b57538f9`；再次复审发现整数 ID 编辑错位，追加修复 `1ad81d5d`。仅本地，未发布。

- MiniMax 首个模型 ID 清空再逐字输入时，原代码把空字符串误当作没有模型，丢弃元数据和其余模型。现在依据实际条目是否存在进行重命名；保留空 ID 编辑中间态的数据、其他模型及未知选项，名称冲突仍拒绝。
- 推荐识别保留 GPT/Gemini 完整规格后缀，区分 Flash-Lite/Flash、Codex-Mini/Codex、Mini/标准及自定义规格；仅移除已知发布标记和日期快照后缀。同规格内继续按整数版本排序，预览版不推荐，无同规格候选时不自动换档。
- 独立 React 复现发现：模型键为 `1`、`2` 时，连续输入 `first` 会因整数键重排提交错误的 `f`、`2irst`。追加修复在组件内保留正在编辑的键，并向 patch 函数显式传递；切换工具或外部原始 JSON 变化时重新定位，失效的显式目标拒绝修改。该状态不持久化。
- 没有新增持久化字段、数据库结构或接口契约；无需迁移或历史数据补齐。修复保护现存配置的编辑过程，不能恢复此前已保存且丢失的模型数据。

验证证据：

- 修复前新增回归运行 24 项，6 项失败、18 项通过，复现配置丢失、复合/未知规格混淆与新表单自动换档；日志 `/tmp/tuzi-provider-followup-before.log`。
- 首轮修复宿主全量 133 文件、1,144 项通过；整数 ID 修复后再次全量 133 文件、1,147 项通过。新增实际 React 字段清空、逐字输入、表单提交 payload 保留、外部原始配置更换及名称冲突测试；其余覆盖空目录、失效编辑目标、日期快照及同规格升级。最终日志 `/tmp/tuzi-provider-followup-tests-final.log`。
- 最终 TypeScript、Vite 生产构建与 `git diff --check` 通过；日志 `/tmp/tuzi-provider-followup-types-final.log`、`/tmp/tuzi-provider-followup-build-final.log`。测试 fixture 的 TypeScript 索引诊断修正后，类型检查及该组件 3 项另行复跑通过（`/tmp/tuzi-provider-followup-component-final.log`）。既有 jsdom/CodeMirror 测量、MSW 未匹配合成 IPC、浏览器数据和大分包提示仍存在。本次无原生改动，未重复全部 Rust 测试。

发布仍待 Linux 正式包双 Unix 用户隔离、Windows 文件/目录 ACL、三平台真实安装升级与接管恢复、原生余额 WebView 跨域/填充及真实 CLI 全流程验收。Docker 守护进程此前不可用，未以宿主测试替代 Linux 实机结果。没有核实真实供应商的“6.3”可用性，测试模型 ID 均为合成数据。

独立复审：按 `pr-break-review` 由另一审查者在 `/tmp/tuzi-ui-release-review-20270102` 核对精确提交 `1ad81d5d1c9c026db3d0cd10c668507d57a6345c`。7 个文件、38 项全部通过，无新增确认的阻塞项；包含原始两项复现、保持原样的 React 整数键输入复现，以及重复空/整数/文字编辑、失效目标、外部 JSON 重新格式化、工具切换、提交 payload 和规格/快照。无参 helper 的连续整数键用例按显式 `editingModel` 参数契约更新，实际组件复现未修改。独立日志 `/tmp/tuzi-ui-review-final-original-repros.log`（3 项）与 `/tmp/tuzi-ui-review-final-boundaries.log`（35 项）。作者全量测试、类型和构建不计入独立验证；该复审不代表平台发行验收通过。


## 关联项目核对与后续集成（2027-01-02）

此前 1,147 项统计仅对应 `1ad81d5d`。本轮追加 MiniMax 多 Key 与 SQL 恢复全局缓存刷新 `bb4356e1`；独立复审又复现迟到查询重新写入旧数据，已以 `6c9c8bd9` 取消在途查询后再失效。Claude/Codex 并行工具调用复现已以 `3ec22ed8` 修复。

`3ec22ed8` 全量宿主 134 文件/1,154 项、类型和生产 Vite 构建通过；扩展原生 865 项通过、1 项实际 CLI 测试忽略。独立审查缓存 3 项与流转换 17 项通过；不是作者测试的重复计数。最新配置修复、上游特性差异与构建入口限制统一见 [上游集成核对](2027-01-02-upstream-integration-check.md)。关联对话更新的是另一 CC Switch 仓库，不能推断本仓全部功能已同步；真实供应商目录、平台安装/升级与正式发布状态仍未通过。

OpenClaw 追加配置保护已集成 `f223dfa5`：带注释/转义字符串保存及无效输出不覆盖，最终扩展原生 874 项通过/1 项忽略，独立 OpenClaw 11 项通过。完整差异清单与最终状态仍以上述集成核对记录为准。
