# ECOM-AI-1130 电商 AI 策划与可编辑文字

## 授权与范围

用户选择 B：AI 策划、多模块独立提示词、批量生图、本地可编辑文字；沿用已有供应商 GPT Image 2.5/2.6，不接入飞象。允许推送测试仓库并构建测试版，不发布正式版本。分支 `codex/ecommerce-ai-planner-1130`，基线 `42fd0eafb5f51a99af20acf81fb9f3aa07bde309`。新增原生安装包版本 `1.6.8-beta.2`。

2026-11-30 补充：推荐区最多四张卡片，必须来自供应商实际获取且启用的模型目录，并具有可解析调用路径。排除静态兜底、手动填写模型和未配置占位；不足四个按实际数量展示，无结果时隐藏。相同模型 ID 不重复占位，完整供应商选择仍在原模型选择器。获取成功不等于逐模型生图实测通过。

## 实现与兼容

- 文字模型生成 1–3 个方向及独立模块 JSON；请求要求三方向、4/6/8/10/12 模块，严格校验字段。支持取消、120 秒超时、错误保留已有方案。选择后冻结本次商品资料。
- 每模块 1–4 个独立方案，一批最多 48 张；可全选、仅选首图、统一数量、逐模块改提示词。批量逐张调用，沿用现有保存、暂停、重试与计费保护。
- 本地 Canvas 新增标题/副标题，调整颜色、位置、对齐与字号。原图与排版分开保存，编辑后预览/复制/下载同步更新。不会修改已烘焙到原图的包装小字。
- 原图和参考图支持拖放及图片粘贴，统一格式/体积/数量限制，不拦截正文输入粘贴。
- 结果可复制真实图片、ZIP 打包、编辑提示词后重做单张。ZIP 限制 128 MB；文字排版限制 3200 万像素。
- 草稿使用独立版本键；任务可选新增 `posterLayout`、`originalImage` 字段，旧任务兼容。重启恢复原图字节，保存前检查账户及任务占用，失败保留旧结果。

## 验证

- 创作完整回归：224 文件、3356 项通过（`/tmp/tuzi-ai-full-final.log`）。包含 8 模块×2 的 16 个独立请求提示词、统一数量/选择、模型推荐真实来源过滤、图片输入、文字原图恢复、ZIP 与剪贴板。
- 宿主完整回归：122 文件、1043 项通过（`/tmp/tuzi-ai-host-tests.log`）。宿主类型检查通过。Python runtime 23 项、发布工具 4 项通过。
- 浏览器真实操作、合成素材：复制成图再粘贴到原图/参考区、编辑标题与底部位置、刷新恢复、保存 PNG、下载 ZIP、8×2 与仅首图切换、浅深色界面通过。PNG 与 ZIP 内两图均解码为 750×1000，保留原像素。
- 证据目录 `/Users/sdy09/Documents/tuzi-switch-artifacts/ecommerce-ai-1130/`，包含文字编辑恢复、浅深色 16 张计划截图和编辑导出原图。
- 最新原生测试包与测试仓库构建状态在下文追加。此前 beta.1 云端 run `46358225441` 五个平台全部成功，其源码为旧基线，不代表 beta.2。

## 实测边界

本轮策划执行器通过隔离模拟响应验证；没有新增付费模型调用。浏览器合成验收不等于真实供应商端到端策划质量验收；旧版真实商品图结果及包装小字偏差见电商视觉效果记录。新增推荐的每个模型未逐一实测，不宣称所有客户环境可直接正式上线。测试发行无正式更新推送。

## 交付追加

- 实现提交 `0b171faf` 已推送测试仓库 `AiW520/tuzi-switch` 的 `codex/ecommerce-ai-planner-1130`；未推送正式仓库。
- 本地 Mac ARM 测试包已完成，版本 `1.6.8-beta.2`、隔离标识 `com.tuziswitch.desktop.acceptance`；codesign 深度严格校验与 Node 24.22.3 探针通过。
- 新原生进程中实际显示四个供应商已获取模型：`gpt-image-2.5-sunburst`、`gpt-image-2.5-flare`、`gpt-image-2.6`、`gpt-image-2.6-1k`。实际点击 flare 后卡片、选择器及请求路径更新。原生复制图片成功提示已观察，未将此提示单独算作外部粘贴通过。
- 旧合成任务在当前账户下编辑被归属保护拒绝，原图未覆盖；此项不能记录为原生编辑保存成功。浏览器同归属保存/重载已通过。后续原生窗口捕获异常，未继续声称其余原生复验完成。
- 云端测试构建 run `46379326897` 已启动，源码 `0b171faf`；尚未将云端五平台状态记为完成。旧 run `46358225441` 全绿仅适用于 beta.1。
- 本地 ZIP：`/Users/sdy09/Documents/tuzi-switch-artifacts/ecommerce-ai-1130/Tuzi-Assistant-Test-1.6.8-beta.2-macos-arm64.zip`。四模型原生截图：同目录 `native-four-fetched-models.png`。

## beta.3 追加（2026-11-30）

- 用户要求 AI 基于商品原图和资料策划：默认发送商品原图，缺图阻止请求；明确关闭后才允许纯文字策划。风格参考图不作为商品事实。返回内容增加 `imageObservations`，旧内容兼容默认空数组；识图模式缺少观察结果则拒绝接受方案。显示观察依据、缺失信息并冻结到所选方案上下文。
- 客户端中文默认和真实支持状态按用户 A 方案修复，原因及兼容见 ADR-023 追加。
- beta.3 独立版本避免与已构建 beta.2 混淆；未新增数据库或账户字段。真实识图质量、逐供应商模型和跨平台客户端中文仍不可仅凭合成测试认定完成。

### beta.3 验证结果

- 宿主 122 文件 / 1044 项通过，类型检查通过。原生配置 23 项 + 启动/网关 8 项通过；Python runtime 23 项、发布工具 4 项及免证书检查通过。
- 创作全量首轮 3355 通过、3 项在构建并发时超时（图片压缩两项、Vidu 表单一项）；不修改断言或超时阈值，两个文件串行复跑 40 项全部通过。记录 `/tmp/tuzi-beta3-creative.log`、`/tmp/tuzi-beta3-rerun.log`。
- 中文默认、偏好保存与三项功能状态合成 UI 实点通过。本机 Claude 7.37095.0 使用新建隔离配置真实启动，菜单与登录页显示中文，未登录、未调用模型；不能据此认定供应商对话或 Windows/Linux 已验收。
- 版本 1.6.8-beta.3 已同步宿主、Rust、构建/收集/发布脚本、工作流及两份随包版本说明。完整 Mac ARM 包构建中。

### beta.3 final local acceptance

- Source 16074fb244947ec0d581827c4909c1da63a9124d was pushed to the fork test branch only. No production release.
- Full Mac ARM bundle completed; version, isolated identity, deep strict ad-hoc codesign, Node 24.22.3 probe and ZIP integrity passed.
- ZIP: /Users/sdy09/Documents/tuzi-switch-artifacts/ecommerce-ai-1130/Tuzi-Assistant-Test-1.6.8-beta.3-macos-arm64.zip
- Bytes: 93564224. SHA256: fe6570c8ef8f8284f8bb166e6f32dec1f99160c5839cf9b4fc86e2f3f9f6c9ad. Adjacent manifest records validation.
- Native cold launch confirmed Chinese preference enabled, accurate optional-feature states, original-image analysis enabled with one reference, four fetched model cards and previous image records restored. Screenshots: beta3-native-claude-options.png and beta3-native-ecommerce.png in the artifact directory. No paid generation requested.
- Superseded beta.2 cloud build cancelled. beta.3 run 46384998617 submitted against the implementation commit; last checked pending. Local Mac completion does not imply five-platform cloud completion.
