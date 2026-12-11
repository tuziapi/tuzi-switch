# OpenTu 网页增量同步（2026-12-09）

任务：`UC-OPENTU-SYNC-1209`。用户已选择 B：增量接入网页功能，保留桌面实现。仅本地代码、验证、构建和提交；未 push、PR、发布、部署或调用付费模型。

## 固定来源和范围

| 项目 | 固定值 |
| --- | --- |
| 来源会话 | `01a25a68-e392-73f0-8df0-9459b7956602`（同步远程 develop 分支） |
| 网页仓库 | `ljquan/opentu`，本地 `/Users/sdy09/Documents/ChatGPT/opentu1` |
| 本轮 develop / origin/develop | `3a13f069e384dc4cd017e8e5c024d46f87a00820`，1.2.22 |
| 上次桌面同步网页版本 | `9358b102ae4b26a65c2f371236afb2c79a802233`，1.2.20 |
| 桌面起点 | `6321a515ec8fdae7ffd8a97949aafbb4cf0a0d7e`，原工作区干净 |
| 本地集成分支 | `codex/sync-opentu-web-1209` |
| 嵌入来源原始固定点 | `f36267808b131c416e6d6efebce3259692ee40f8`，保持不变 |

核查并 fetch 网页远端后固定以上 SHA。7 个提交涉及 96 个文件；比较 68 个共享源码/测试路径，57 个进入三方适配，22 个冲突逐项处理。最终保留桌面原有资源按钮、品牌文案和 Seedream 分层控件；不导入网页部署配置、版本号、已排除的工作流和付费 live 测试。逐文件清单见 [来源记录](opentu-web-1209-source.json)。

## 本次新增与同步

| 模型 | 桌面接入能力 |
| --- | --- |
| `gemini-nano-banana-3` | 比例、1K/2K/4K/8K，最多 14 张模型参考图；Google 请求保留 `imageConfig.imageSize`；电商和证件照可选分辨率 |
| `flux-3.1-image` | 文生图、参考图/蒙版编辑、比例、分辨率、JPEG/PNG；适配最多 10 张参考图 |
| `wan2.7-image` | 文生图、参考图编辑、组图及参数验证 |
| `wan2.7-image-pro` | 同上；4K 仅无参考图且非组图，添加参考图时旧 4K 自动归一到 2K |

参考图数量属于模型协议能力；电商、证件照保留各自已有上传及任务数量限制。界面是否能使用模型仍取决于供应商目录和账户权限。本次没有新增 Vidu Q4 模型；网页该提交包含的真实调用记录不作为桌面验收证据。

同时同步：画布生成张数独立持久化、Seedance 2.5 小图参考预处理和视频分段取回、生成失败恢复/重试，以及 PNG 导出的实际编码修复。Seedream 5.5 分层沿用桌面已经实现的 `size`（auto/1K/1.5K/2K），补充共用类型和提供方回归，避免再引入另一套分层窗口及重复字段。

## 桌面适配与旧数据兼容

- 保留原生 HTTP、账户绑定、供应商隔离、MCP、项目、工具、任务恢复和原生保存入口。模型列表刷新保留原选择与自定义模型，不替换现有主模型。
- FLUX/Wan/Seedance 参考图沿用桌面资源准备流程，识别 `opentu-asset` 及 Windows localhost 形式；输出媒体使用原生下载回退，CDN 请求不带模型凭证。保留 Gemini Omni 原有授权内容下载行为。
- 修正 NB3 共用服务和电商直连路径的参数传递，8K 不会只显示在界面却丢失于真实请求构造。FLUX 原生保存与 ZIP 共用编码后的字节，浏览器不二次抓取已经准备好的 data URI。
- 新增画布数量存储键缺省为 1，仅接受既有允许值；不将讨论/生成卡的旧共享数量强行迁入画布。
- 模型参数继续存入已有可选 `paramsByModel`/任务参数结构。NB3 缺省 1K，FLUX 历史像素尺寸映射为比例；Wan Pro 非法 4K 回退 2K。电商没有自定义尺寸输入框，因此隐藏该处的 `custom` 选项；自由画布保留完整能力。
- Wan 旧缓存路由仅修复推断的绑定；`source: manual` 的协议、路径、请求格式保持用户配置。
- 账户模型 IPC 新增可选 `range`，Rust `serde(default)` 兼容旧请求缺字段。仅 `video.content` 允许封闭的整数范围，起点不大于终点、单段最多 1 MiB；仍先执行账户/Key/模型归属校验。两种原生传输回传 `Content-Range`、`ETag`，不放开任意 URL 或任意账户 Header。
- 无新增数据库列、生产迁移或凭证迁移。前端和原生层须作为同一桌面包交付；不能用新版分段下载前端配旧原生层宣称此能力已验收。

## 验证记录

所有模型网络结果均为合成 fixture 或本机 loopback HTTP，不使用真实凭证。

| 验证 | 结果与边界 |
| --- | --- |
| `pnpm test:creative` | 226 文件、3,512 项中 3,511 通过；既有 300 模型性能用例并发时超时。单独重跑该文件 5 项全部通过（目标用例约 12.4 秒） |
| 最终定向创作回归 | 184 项通过：Wan 手动绑定保护、提供方路由、电商参数；此前 Seedance 85 项和新模型/媒体定向 107 项通过 |
| `pnpm exec vitest run tests` | 宿主 121 文件、1,043 项通过，包括账户 Range 桥接；广义 `test:unit` 会误收集已有 `node:test` 脚本，因此使用明确测试目录 |
| `pnpm typecheck` | 通过 |
| 扩大创作严格类型扫描 | 24 条诊断，与同依赖、同配置下桌面起点完全一致（忽略文件行号）；没有新增诊断，但严格创作类型检查整体并非零错误 |
| Rust `creative_http::tests` | 9 项通过，覆盖手动原生传输的真实本机 Range HTTP |
| Rust `tuzi_account::creative::tests` | 15 项通过，覆盖账户动作限制、可选 Range、错误范围、Key 归属及真实本机 HTTP |
| 浏览器合成 UI | 手动和账户两条路径验证旧选择/自定义模型保留、四个新增模型、刷新一次及重启不重复刷新；电商 NB3 8K 保留、FLUX 参数、Wan Pro 参考图限制、证件照 NB3 参数；生成 POST 为零 |
| OpenSpec | `pnpm dlx @fission-ai/openspec@2.1.1 validate sync-web-models-1209 --strict` 通过 |
| 本地构建 | `pnpm build:local --debug --bundles app`，最终前端及原生 Mac ARM 测试 app 构建通过；ad-hoc 签名校验通过 |

可复跑 UI 脚本：`tests/visual/creative-web-model-sync-1209.cjs`，设置 `CREATIVE_QA_BASE_URL` 指向 UI04 测试入口、`PLAYWRIGHT_MODULE` 指向本地 Playwright。脚本只允许 localhost，使用合成值，拒绝外网。运行中修正了旧导航按钮和隐藏参数的测试选择器，未将测试选择器失败误记为应用失败。

本机日志：`/tmp/opentu1209-creative-final.log`、`/tmp/opentu1209-performance-isolated.log`、`/tmp/opentu1209-routing-final.log`、`/tmp/opentu1209-host-final.log`、`/tmp/opentu1209-types-final.log`、`/tmp/opentu1209-creative-strict-final.log`、`/tmp/opentu1209-creative-strict-baseline.log`、`/tmp/opentu1209-native-http.log`、`/tmp/opentu1209-native-account.log`、`/tmp/opentu1209-ui-controls.log`、`/tmp/opentu1209-native-build-final.log`。合成截图与结果在 `/tmp/opentu1209-ui/`。

## 来源重建与交付边界

`UPSTREAM.json` 追加本轮 `incrementalIntegrations` 及新增文件来源；保留原始固定点和此前集成记录。以包含固定点的本地只读仓库 `/Users/sdy09/Documents/ChatGPT/opentu桌面版` 执行 `scripts/refresh-creative-provenance.py --source-repo ...`，重建 `UPSTREAM-PATCHES.patch` 并逐字节核对 1,715 个嵌入文件，通过；记录见 `/tmp/opentu1209-provenance.log`。构建缓存所需媒体运行时来自现有缓存，使用固定 recipe/binary 校验，不改项目依赖。

本地候选：`src-tauri/target/debug/bundle/macos/Tuzi Assistant Test.app`。这是隔离配置的 debug 测试 app，未覆盖已安装版本，不是完整 Claude 运行时发行包，未公证。编译/浏览器合成测试不等于原生窗口全流程验收、真实模型质量验收或跨平台发行验收。

后续交付可基于本地提交复核，再单独授权发布。回退本轮代码使用对应提交的 `git revert`；无需回滚数据库或清空用户数据。旧版本无法识别新增模型能力时，应选择原有模型，不删除项目/凭证。
