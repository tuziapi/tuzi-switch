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


## 11-30 追加验收：ECOM-AI-1130-FIX（beta.4 候选）

- 模型卡片缩小字级，简化边框、选中标记与能力说明，仍仅展示实际获取且有有效调用配置的最多四项。
- 商品原图统一最多 9 张；选择、拖拽、粘贴共用规则。策划与生成都保留全部原图，原图和风格图总计超过 40 MB 在提交前提示。视频继续遵守模型原有上限。
- 修复带图片的文字请求覆盖显式 Chat Completions 路由的问题；保留供应商明确声明的 Chat/Responses 接口，不绕过账户权限检查。补充读取/识图进度、醒目失败原因及模型配置入口。该缺陷可复现截图中的接口资格错误，但不代表所有 Key 均已完成真实联调。
- 原图移除记录按历史批次保存索引，返回不再恢复被移除的输入；历史 references 不变，重试仍保留原任务素材。存储失败明确提示。
- 删除 X 清除默认内边距并居中。浏览器实测按钮 23×23、图标 13×13，横纵中心偏差均为 0px。
- 商品套图和详情页共享品类方向：数码接口、服饰走线、美妆瓶身膏体、果皮果肉等均进入实际生成要求。非食品不再统一显示食品成分或默认礼盒。
- AI 策划补充前中后景、主体位置、镜头、光影、文字安全区及事实边界。参考海鲜广告仅是视觉目标，未做该参考的付费成图质量验收；编辑器仍只提供标题/副标题，不能承诺复杂书法、图标和包装小字一致。
- 每模块新增明确“查看 / 编辑提示词”，首模块展开，支持全部展开/收起。可查看实际发送的完整提示词；修改只影响新任务，已提交任务不改写。
- 电商与证件照使用独立于组件的任务队列；应用内切页不会取消生成。电商离开/返回继续完成回归通过；证件照采用相同 store 且组件清理不调用 pause。应用退出、崩溃、休眠不承诺继续，已保存任务可恢复。

验证：定向 65 项通过，提示词与证件照追加 35 项通过，类型检查与创作生产构建通过。创作全量 3360 通过 / 1 项既有视频持久化测试超时，该文件独立复跑 26 项全部通过，未放宽超时。截图：`tuzi-switch-artifacts/ecommerce-ai-1130/ecommerce-close-centered.jpg`、`ecommerce-close-centered-detail.jpg`。合成浏览器确认实际品类选项变化；无新增付费模型调用。本次新增代码尚未进入 beta.3 包。

Claude 中文包另行推进：用户已选择 B（内置中文包、免证书、版本检测与回退）。本机 7.37095.0 的 ion-dist.asar 不含中文主界面词库，旧内置目录仅匹配其 47730 条基础英文消息中的 29367 条，未知条目必须保留英文。独立副本补资源脚本 3 项合成回归通过，但原生副本启动被 macOS 的框架签名隔离阻止，本机无有效代码签名身份；未修改官方安装、未降低库校验、未接入产品启动或宣称完整汉化。实验脚本与发布源码分开提交。

### beta.4 本地交付与原生复验

- 实现源码固定 `bfee531c54ef92220c18d922d9ddf7f101f51f19`；测试 main 合并 `01106e2b` 保留 v1.6.7 正式页面与发布记录，未触发正式标签发布。五平台构建 run `46399207567` 已通过统一 verify，安装包仍在构建。
- 本地 Mac ARM `1.6.8-beta.4` 完整包构建、隔离标识、codesign deep strict、Node 24.22.3 探针、ZIP 完整性均通过。ZIP `Tuzi-Assistant-Test-1.6.8-beta.4-macos-arm64.zip`（93563305 字节，SHA256 `bd4b0fd0733341c34ae75de5799ce198c0e53ed9a65cccc1beb267616aae8841`），位于 `tuzi-switch-artifacts/ecommerce-ai-1130/`。
- 实机正常退出旧测试进程后冷启动新包，确认紧凑四模型卡片、9 张上传上限、电商 6 张已有合成结果与原图恢复；切到证件照后返回，结果保留。证件照存在 6 组历史，其中最近一组 1 张已保存、另 1 张待核对；未自动重试此不确定任务。正式应用未退出。
- 原图异步恢复前首次 AX 显示 0 张，恢复后实际为 1 张。验收误将瞬时状态当作稳定无图状态，点击策划后发现真实处理进度并停止；停止提示正常，无法保证供应商未计费，不计为完成的真实策划质量验收。截图中的旧成图是 synthetic 预览，不是真实模型质量证据。
- 浏览器合成计划实际编辑、完整发送提示词同步预览、刷新恢复通过。截图 `prompt-edit-persisted-beta4.jpg`；原生界面 `beta4-native-ecommerce-restored.png`，均在上述素材目录。
- 中文资源实验仅在任务分支本地提交 `75540da0`，未合入测试发布。原生签名阻碍及后续签名环境、精确版本白名单、事务回退要求见 `scripts/claude-locale/README.md`（仅实验分支存在）。

用户后续确认：暂时没有 Apple Developer 签名环境，先保留中文包实验并交付其他测试功能。因此本次 beta.4 不包含主界面中文包；该项作为暂缓功能，不阻塞其余测试交付，也不标记已完成。
