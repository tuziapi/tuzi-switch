# UC-OPENTU-PARITY-1210：网页模型参数完整对齐

## 需求、基线及结果

用户指出桌面截图中的 `gpt261k` 仍只显示旧尺寸，要求逐个模型与网页对齐。沿用已选择的 B 方案增量适配；本轮完成代码、回归、Mac ARM 隔离包及本机打开检查。此前发布授权保留，最近要求先看界面；本轮未推送、未发布、未更新下载页，不能把本地包视为公开版本。

- 网页来源：`ljquan/opentu` 的 `origin/develop` 固定提交 `485876c1f93df7d125f2f7ea1109d836c816296b`，使用提交快照，没有导入网页工作树未提交修改。
- 桌面修改前：`489f0128`；分支 `codex/release-opentu-173-beta1-1209`。
- 120 个网页静态模型：107 个原本一致、9 个修复参数差异、4 个补入模型定义。包括参数字段、枚举、默认值、数值范围、步长、描述及高级参数标记。
- 参数 fixture 从固定网页源码独立导出并再次核对。完整逐模型结果见 [120 模型核查表](opentu-parameter-parity-1210-models.md)，逐文件摘要见 [来源记录](opentu-parameter-parity-1210-source.json)。

## 修复范围

| 模型或模块 | 结果 |
|---|---|
| GPT Image 2.6、1k、Flare、Sunburst | 补齐输出类型、比例、分辨率、画质、背景、格式、压缩、审核、用户标识及参考图保真度；按型号和 GIF/SVG 输出模式动态显示字段；校验实际返回格式，兼容 JPG/JPEG 等价名称 |
| Seedream 5.5 | 尺寸档位和比例独立选择，补背景、格式、水印；旧 `size` 比例与 `seedream_quality` 转成新配置，生成实际像素尺寸；非兔子自定义供应商保留 `/v1` |
| Seedream 5.0 Flash | 新模型、尺寸/格式/透明背景/水印/提示词优化参数；原生参考图读取及受控 `/api/v3/images/generations` 账户 action |
| HappyWan、HappyWan Prime | 时长、分辨率、比例、参考任务、音频、水印、尾帧和输出格式；参考媒体、请求、响应与历史恢复串通；MOV 格式在完成与恢复缓存时均保留 |
| Wan 3.0、Kling 4.0、HappyHorse 1.1 三型号 | 补齐或对齐水印和随机种子等参数定义与说明 |
| 参数面板 | 保持与网页相同的 320px 纵向分组；保留原生 portal，避免横向铺开或裁切 |

保留桌面原生传输、账户绑定、电商、证件照、GPT Image 2-1k 和 Gemini Omni 1.1 旧配置。GPT2.6 提示词处理只用于该模型适配器，没有改变通用图片适配器语义。

## 新字段、兼容与回退

- 新结果字段为可选媒体元数据，旧任务缺字段时保留原有回退行为，没有新增数据库表、列或服务端迁移。
- Seedream 5.5 旧比例与质量档位在读取/构造请求时规范化；GPT2.6 旧像素预设转换为比例和分辨率，避免静默丢失已保存选择。
- 新账户 action 固定方法和路径，要求图片 endpoint 资格，不允许视频资格代替，不接受任意目标路径。新旧 action 共存，不改变账户凭证机制。
- 若需回退，按提交使用 revert，保留用户数据；新增型号在旧版不可用，旧任务中的可选字段不要求破坏性清理。

## 验证

| 层级 | 证据及结果 |
|---|---|
| 静态参数对照 | `opentu-web-parameter-parity.test.ts` 覆盖 120 模型，另覆盖桌面旧型号及旧参数恢复；独立打包固定网页 `model-config.ts` 后与 fixture 序列化结果完全一致 |
| 创作全量 | 245 文件 / 4231 项：4230 通过，`settings-routing-performance.test.ts` 一项在全量负载下超过 35 秒；整个文件隔离重跑 5/5 通过（9.77 秒），不记作全量一次通过 |
| 宿主全量 | 124 文件 / 1087 项通过，包括账户媒体桥接 |
| 原生账户媒体 | `cargo test --lib tuzi_account::creative::tests`：16/16 通过；包括固定 v3 路由、图片资格、错误 endpoint/路径拒绝与合成 HTTP |
| 类型 | 宿主 `tsc --noEmit` 通过；创作严格类型当前与精确 HEAD 基线均有 27 条既有诊断，规范化行号后无新增诊断，不记作创作严格类型全绿 |
| 构建 | `pnpm build:creative`、`pnpm build:local --bundles app` 成功，后者为隔离 Mac ARM 测试包 |
| 既有网页同步界面 | Nano Banana 8K、FLUX 3.1、Wan Pro 参考图限制、电商与证件照合成流程通过；手动/账户两模式，无页面错误、无模型 POST |
| 新模型实际组件 | `tests/visual/creative-parameter-parity-1210.cjs`：10 型号 × 手动/账户模式，共 20 组通过；逐个实际选模型、检查基础/高级字段、320px 宽度和纵向分组；外部网络阻断、合成凭证、无页面错误、无模型 POST |
| Mac 原生运行 | 正常退出旧进程并从新构建包启动，原有画板与 `gpt261k` 选择恢复；实际原生 AX 确认输出类型、尺寸、画质、背景及展开后的格式、审核、用户标识、保真度。原生屏幕捕获因系统 ScreenCaptureKit -3811 失败；浏览器截图成功，未把浏览器截图称为原生截图 |
| 独立审查 | 参数审查代理复现 Seedream 自定义路由及 JPG/JPEG 问题，修复后 2 项独立复验通过；HappyWan 两处 MOV 缓存格式也已修复，最终无剩余阻塞。独立复现目录 `/private/tmp/review-opentu-parameters-1210` |
| 来源重建 | `refresh-creative-provenance.py --source-repo /Users/sdy09/Documents/ChatGPT/opentu桌面版`：1525 原来源文件、213 localFiles、1737 嵌入文件，补丁独立应用与逐字节重建通过 |

本机日志统一在 `/tmp/opentu-parity-*`；新面板截图及 JSON 结果在 `/tmp/opentu-parity-panels/`，旧同步界面截图在 `/tmp/opentu-parity-ui/`。`git diff --check` 对业务源码/文档通过；生成补丁文本的空上下文行是 patch 格式，来源正确性由独立 apply 与字节比较验证。

## 交付及剩余边界

本机已打开 `src-tauri/target/release/bundle/macos/Tuzi Assistant Test.app`，仍使用本地测试身份与当前 `1.7.3-beta.1` 标识，未覆盖正式应用。新包包含本轮全部业务修复；随后 Rust 改动仅为测试，后续文档/来源及浏览器测试不影响二进制行为。

本轮没有新增付费模型请求，没有对全部 120 模型进行真实供应商生成，也没有执行五平台公开候选、升级或发布验收。本轮状态是“参数定义对齐、请求/恢复回归与本机界面检查通过”，不是“所有模型实测出图/出视频通过”或“正式已上线”。
