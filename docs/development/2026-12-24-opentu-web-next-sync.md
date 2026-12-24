# OPENTU-WEB-NEXT-1224 网页特性分批同步

- 日期：2026-12-24
- 兔子助手分支：`codex/opentu-web-next-1224`
- 兔子助手起点：`2a781a66dfd8805b44b6969a42b665f780450d0f`
- 网页仓库：`https://github.com/ljquan/opentu.git`
- 网页分支：`develop`，本地核对及远端 heads 均为 `be5812d1e4041c8fd7152e00d34178fa3d691ded`，版本 `v1.2.27`
- 既有桌面 OpenTu 来源基线：`f36267808b131c416e6d6efebce3259692ee40f8`
- 网页功能提交范围：`485876c1..be5812d1`，包含 Nano Banana 3 扩展控制、Midjourney V9、Kling 4.5 Preview 和 Muse Video 2.0。

网页工作区含大量未提交改动，本记录只引用 `origin/develop` 已提交快照。兔子助手本地工作区起始时干净。网页仓库和 API 仓库没有被修改。

## 第一批完成：Midjourney V9

网页提交 `844277bc` 为 `mj_v` 参数增加值 `9`。桌面现有模型参数已通过 `buildMJPrompt` 序列化版本值，无需改路由或持久化结构。因此只为现有参数目录增加 V9，并更新目录测试及桌面同步测试。默认值、V8.2/V8.1/V8/V7/V6 均保持不变。

验证结果：

- `./node_modules/.bin/vitest run --config packages/creative-workspace/vitest.config.ts packages/creative-workspace/tests/mj-version-sync.test.ts packages/creative-workspace/upstream/packages/drawnix/src/constants/__tests__/model-config.test.ts`：2 个文件、78 项通过。
- `git diff --check`：待提交前核验。
- 无新增字段，无数据库迁移、历史数据回填或生产兼容动作。
- 未调用真实模型、未使用账户凭证、未发送模型请求。

常规 `pnpm --filter @tuzi/creative-workspace exec vitest ...` 在运行测试前触发锁文件检查和自动依赖安装，随后因 `@parcel/watcher` 与 `core-js` 被工作区 `allowBuilds` 安全规则标记为未批准而退出。该尝试生成的 `pnpm-workspace.yaml` 变更已恢复。改用现有本地 Vitest 二进制运行同一测试范围，结果通过。

## 后续批次与契约门槛

| 网页特性 | 已确认的客户端范围 | 继续集成前的检查 |
|---|---|---|
| Kling 4.5 Preview，网页提交 `edd9bcba` | 模型发现和绑定、首帧/首尾帧、4–45 秒、比例、480p 样片、1080p 正片、任务恢复与显式转正 | 与现有 Kling 4.0 统一视频构造器隔离协议；确认桌面参数、批量/MCP入口、任务 ID 和可选 `videoTaskId` / `upgradeExpiresAt` 的旧记录读取。只用合成响应测试。 |
| Muse Video 2.0，网页提交 `bce3b9cf` | `/v1/videos` 异步任务、参考图片/视频/音频、续接、状态查询和内容下载 | 核对 `tuzi-api3` 当前分支的公开 DTO、同渠道/同 Key 来源检查、媒体大小限制、取消及只 GET 恢复行为。API 记录的本地 HEAD 为 `649e1cb7`，分支 `codex/tuzi-assistant-system-token`，该工作区只读。真实服务是否已在目标环境发布不能从本地源码推断。 |
| Nano Banana 3 高级控制，网页提交 `0da3402a` | 背景、放大、多层回填，以及视频/PDF 输入 | 逐渠道核对原生 Gemini、AI Gateway 和兔子模型目录能力。网页说明指出部分思考/搜索/PDF能力没有公开渠道证据，在证据不足前不开放 UI 或请求字段。 |

上表为接入前的核查清单。四批本地结果见下文。


## 第二批完成：Kling 4.5 Preview

按已选择的分批契约方案，第二批固定网页 `develop` 提交 `be5812d1e4041c8fd7152e00d34178fa3d691ded`，将 `kling-4.5-preview` 增量接入兔子助手内嵌 OpenTu。适配范围包括模型发现和绑定、统一 `/v1/videos` JSON 请求、首帧/首尾帧公网地址校验、4–45 秒与六种比例、480p 样片、1080p 正片、样片转正、MCP、工作流、批量预检、任务恢复及取消/迟到回执保护。

实现保留桌面原生桥和旧 Kling 4.0 协议。Kling 4.5 的受理回执兼容 `id` / `task_id`，结果保留实际秒数、`videoTaskId` 和 `upgradeExpiresAt` 可选字段。样片转正只提交 `model`、`draft_task_id` 和 `resolution=1080p`，单独创建本地任务。已获任务 ID 后的恢复和重试只发 GET，取消后迟到回执不会自动重复 POST。

验证使用合成响应完成，创作包 13 个 Kling 相关测试文件共 387 项通过。没有真实凭证、真实供应商请求、付费模型调用、原生桌面 UI 验收或发布操作。真实接口联调需另行授权。

## 第三批 Muse Video 2.0 完成（本地集成与发布准备）

网页来源仍固定于 `develop` `be5812d1e4041c8fd7152e00d34178fa3d691ded`，本批实现来源为 `bce3b9cfe2e54ffaf220547421488b2a3ff9d3bd`。按服务端契约适配到助手现有视频路由，保留 Kling 4.0/4.5、HappyWan 和桌面原生媒体桥。

已接入精确型号发现与绑定、`POST /v1/videos` JSON 请求、4–30 秒或 `auto`、默认 10 秒、720p 六比例、参考图片/视频/音频、本站视频任务引用和续接、MCP 与工作流入口、已受理任务恢复、结果尺寸/实际时长及同源鉴权内容下载。请求构造会先拒绝未知字段、冲突参数、非法 URL、超量媒体和过大的内联数据。模型偏好只保留尺寸/时长/比例等控制，不把上一任务媒体引用带入其他供应商或后续任务。取消后已受理回执继续绑定原任务，恢复只查询已有任务。

### 本地验证

- Muse 请求与结果/下载测试：73 项通过。
- Muse、运行时发现、MCP、任务恢复与偏好隔离专项合计：271 项通过。
- 根目录 `./node_modules/.bin/tsc --noEmit -p tsconfig.json`：通过。
- 创作包 `../../node_modules/.bin/vite build --config vite.config.ts`：通过。构建输出仍有 Sass 弃用、CSS `:export` 兼容和既有 chunk 分组警告。
- `openspec validate add-muse-video-2-0 --strict`：通过。
- `scripts/refresh-creative-provenance.py --source-repo ../ChatGPT/opentu桌面版`：固定桌面原始文件 1,527 项、登记本地来源 234 项、重建嵌入文件 1,758 项，逐字节恢复通过。

### 数据和正式上线门槛

API 仓库 `tuzi-api3` 当前分支 `codex/tuzi-assistant-system-token`、HEAD `649e1cb733ee64c46cf1f6e9d40a48d353113752` 的 Muse 文档说明没有新增数据库列、迁移或历史数据回填。本批沿用现有任务 ID 和可选结果字段，旧任务缺失新字段仍兼容。

尚未做真实 ePhone 账号联调、付费生成、原生桌面 UI 实测或生产 API 节点核验。API 文档中的测试站部署记录不能证明正式环境已上线。正式放量前需在授权环境确认同版本提交/轮询/结算/下载节点全部具备 `ephone_muse2` 支持、账号权限、供应商实际费用与失败退款、引用任务权限及多节点部署顺序。当前结论是源码集成及本地自动验证通过，具备继续进入发布验收的基础，不代表生产就绪或已发布。

## 第四批 Nano Banana 3 高级控制（本地集成）

网页来源固定为 `develop` `be5812d1e4041c8fd7152e00d34178fa3d691ded`，功能提交 `0da3402a`。服务端对照 `../ChatGPT/tuzi-api3` 的 `codex/tuzi-assistant-system-token`，HEAD `649e1cb733ee64c46cf1f6e9d40a48d353113752`。画布只在所选兔子 Gemini 原生协议上显示背景和放大。放大需单张原图、自动比例、2K/4K/8K，缺省 2K，可不传提示词。与放大不相容的比例或 1K 会自动取消操作。蒙版、SVG 操作、思考/搜索和视频/PDF 输入不开放。网页 PNG 拆层依靠提示词表达，并无单独服务端操作，因此没有照搬为菜单。最终返回多图按顺序和重复项逐张回填，丢弃思考图、非图片 MIME 与说明文本。

保留已有参数目录、其它供应商和模型行为。MCP 参数 schema 公开已确认的操作和背景，异步及队列均复用统一校验。新增可选参数 bananaBackground 和 bananaOperation 存入现有任务 params。旧任务缺省走普通生成，无新增数据库列，无需迁移或回填。跨批回归保留 485876c1 原始参数快照，仅对 mj_v 叠加网页提交 844277bc 确认的 V9 选项。本批额外补齐 Muse 的 `VideoProvider` 联合类型，这是严格创作类型对照发现的上批遗漏。

### 本地验证

- 创作全量 Vitest 256 个文件、4,467 项通过。性能专项 5 项通过。
- Nano Banana 菜单、MCP async/queue、恢复校验、Gemini 响应和多图画布的 8 文件专项 425 项通过。边界独立复测 3 文件 199 项通过。
- 宿主 Vitest 128 文件、1,116 项通过。
- 根目录 TypeScript `tsc --noEmit -p tsconfig.json` 通过。以相同临时 strict 配置对比创作入口和 2a781a66 基线，修复 Muse 的型号及供应商类型后，双方均有 35 条既有诊断。去掉路径前缀与行列号后逐项一致，创作严格类型尚未全绿。
- 创作 Vite library build 与宿主生产 Vite build 通过。现存 Sass、Browserslist 数据陈旧、chunk size 提醒仍在。
- OpenSpec 严格校验和来源清单重建通过。基线原文件 1,527 个、登记本地文件 240 项、重建 1,764 项逐字节匹配。
- 源码和文档通过 git diff --check。生成文件 UPSTREAM-PATCHES.patch 的 13 条空白提示均为统一差异格式中的空白上下文标记，保留生成器原始输出并用逐字节重建验证。
- 初次 Rustup 1.95 安装遇组件目录冲突；卸载不完整工具链后重新安装成功，未改 Rust 代码。
- `cargo test --locked --release --features claude-desktop-local,opentu-preview --lib creative_ -- --test-threads=1`：43 passed、0 failed、2 ignored。忽略项分别需要预打包引擎和交互桌面/系统剪贴板。
- 同一测试二进制单独运行 `creative_compression::tests::packaged_engine_compresses_and_cancels`：1 passed。
- 同一测试二进制运行 `tuzi_account::creative::tests`：16 passed。
- Playwright 在本地构建上通过 10 个模型 × 2 种模式的 20 组面板检查。合成兔子账户显示背景与操作，非兔子手动渠道隐藏。单击放大切到 2K，改回 1K 取消放大。外部网络已阻断，页面错误和模型 POST 均为 0。未使用真实凭证。

这代表源码集成及本地自动回归完成，**仍不能认定正式上线就绪**。上线前仍需在授权环境实测原生桌面操作，确认渠道账号与各服务节点支持、透明背景/放大/多图 MIME、费用与失败退款、结果保存及重启恢复。没有 push、PR、部署、生产调用或生产迁移。

## 2026-12-24 真实原生视频联调补充

用户随后授权使用其提供的兔子 API 账户线路做真实测试。使用当前源码构建并单独运行的 `Tuzi Web Next 1224` 隔离验收包，在 OpenTu 自由画布分别从界面提交了两个小规格任务：

- Kling 4.5 Preview：4 秒、480p、16:9。模型搜索、时长/清晰度/比例选择正常，界面显示首帧和尾帧公网 URL 字段及尾帧依赖首帧的说明。任务经队列提交，经历提交中和渲染中后显示完成，视频对象回填到画布，出现播放/预览、下载和转为 1080p 正片操作。
- Muse Video 2.0：10 秒、720p、16:9。模型搜索正常，模型说明显示支持参考媒体与续接，界面正常呈现可选参考图片区。任务提交后显示完成，视频对象回填画布并出现播放/预览、下载和插入操作。

两个任务均使用短英文提示词，无参考媒体。此次实际结果证明该隔离验收包到当前兔子 API 线路的提交、异步状态推进、完成结果回填流程均跑通。随后点开 Muse 预览并启动播放，原生播放器报告媒体时长为 4 秒，与请求的 10 秒不一致；当前尚未判明是上游成片、结果字段、预览对象绑定还是播放器展示问题，列为阻断发布的待查项。Kling 预览界面也显示 4 秒，与其请求时长一致。尚未取得账户日志中的 HTTP 状态码或独立验证下载字节，因此下载链路不记为已验收。此前章节关于“没有真实调用/真实联调尚未做”的状态由此补充更新，但不表示生产发布或全部上线门槛通过。

验证包 bundle id 为 `com.tuziswitch.desktop.webnext1224`，使用隔离验收配置数据目录；未覆盖 `/Applications/兔子助手.app`。本轮没有修改源码，没有推送、PR、部署或发布，也没有生产配置或数据库操作。工作区在记录前干净，当前 HEAD 为 `05745164c1874d34150a26a3ed292d81f6902b0a`。

## 正式候选准备

已获发布授权。v1.7.5 以正式 v1.7.4 主线 e6ceda00 为基线，移入本次四批功能与测试，保留 Seedream 5.5 档位修复。验收时画布和预览同时存在多个播放器，4 秒读数的归属仍待核实。

## 视频时长复核与批量任务修复

重新分别操作预览内的播放按钮，Muse 显示 10 秒，画布底层播放器仍显示 4 秒。两个文件分别从预览原生导出，ffprobe 读回 Muse 1280×720、10.000 秒、12,902,287 字节，Kling 848×480、视频流 4.017 秒、容器 4.040 秒、3,560,685 字节。之前归错了播放器，撤销时长异常判断。使用原任务，没有重新生成。

发布前独立复现了两个分镜批量入口的 Muse 单条取消及本地轮询超时自动重提。首轮候选停用。修复复用 Kling 4.5 的单次提交保护，缺失结果不重建，未收到受理编号的取消任务隐藏重试，任务卡可显示智能时长与实际秒数。未改数据库和持久化结构。
