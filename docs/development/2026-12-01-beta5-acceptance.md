# PREVIEW-1685-1201：测试候选验收

用户于 2026-12-01 要求重点验收证件照，并交付测试仓库构建。本轮沿用此前测试发布授权；正式生产上线验收仍未通过，不发布稳定版。

## 来源与隔离

在既有干净测试发布 worktree 的 `fc30ec6b` 上挑入 `abaabd92`、`6321a515`，对应发布提交 `b5b2837b`、`46460e57`。本地实验 `75540da0` 不在祖先链，中文包实验文件不进入测试交付。创作源码与主工作区 `6321a515` 完全相同。仅手动同步 beta.5 版本、打包/发布脚本及随包版本说明，不使用会自动推送的 npm version。

## 本轮复验

- 主工作区创作全量 224 文件、3362 项通过，包含证件照、执行器、持久化和电商生命周期。不是新增真实模型调用。
- 发布 worktree 类型检查、完整 renderer 构建通过；发布脚本 4 项、原生运行时准备脚本 23 项通过。
- 主工作区宿主测试 1044 项通过，但误收录暂缓实验的 Node 测试导致文件级失败；实验已排除于发布 worktree。
- 发布 worktree 首次宿主测试 1038 项通过、2 个文件在创作 dist 生成前加载失败；完成构建后定向复跑，结果另行追加。未以首次测试作为全绿证明。
- 当前本地 Mac ARM 原生候选（`6321a515` 源码，沿用 beta.4 版本标识）打开证件照，三个方案和六组历史正常恢复。既有红底衬衫成功结果能选择并导出；上一轮中断的第二张仍为「待核对」，没有自动发起重试。
- 原生导出 `release-1201-id-photo-295x413.jpg`，Pillow 读回 295×413、300 DPI；`release-1201-photo-print.zip` CRC 通过，单图同规格，排版 JPG 为 1800×1200、300 DPI，PDF MediaBox 为 432×288 pt。未实物打印。
- 电商与证件照往返后结果/方案保留。完整退出并重新启动后再次进入证件照，六组历史、三方案和中断保护状态恢复。
- 原生截图、AX、导出保存在仓库外 `tuzi-switch-artifacts/ecommerce-ai-1130/release-1201-*`，不提交人像或凭证。本轮未新增付费生成。一次窗口捕获 -3811 后 AX 确认导航已成功，随后操作与截图恢复。

## 不能扩大为正式上线通过的事项

现有真实证件照样本证明生成、裁切、导出与恢复链路可用，但背景明暗、耳饰/遮挡及身份细节需人工核对，不保证官方受理。电商双模型八张自动提示词出图已保存，包装小字与模块差异不足仍存在；长篇策划有超时及 JSON/接口兼容失败记录，不能承诺每个模型、每张图达到参考图质量。Claude 主界面中文包按用户选择暂缓。其他操作系统客户实机和所有功能尚未逐项复验。

上一轮 beta.4 云端构建 `46399207567` 的四平台成功，Mac ARM 无 runner：GitHub 注释明确为 capacity constraints，未运行构建步骤。新候选必须使用新 run/source，不能将旧产物标作 beta.5，也不能跳过五平台发布门禁。

## 交付状态

构建后两个宿主文件的 6 项定向复跑通过，合计 1044 项宿主用例通过；下载页 19 项通过。准备提交至测试仓库并触发五平台测试构建。构建、预发布和下载页结果按实际执行追加；本记录不代表已经发布。

### beta.5 实际构建追加

测试仓库 main 已正常推送 `79958f7df0b03be9561de89fb75932198e05b5af`，五平台 run `46544338085` 已启动且 verify 门禁通过。未推送正式仓库。五个平台结果与下载页仍待最终核验。

同一提交在本机通过完整 `--opentu-preview --test-release` 构建，重用既有 Cargo 编译缓存，资源/源码来自发布 worktree。最终 DMG 94,199,609 字节，SHA256 `fcb4a09204529d13f9a411b40f56a642efef93ba82378d9e5a1f1d4c511d18f3`，位于仓库外 `tuzi-switch-artifacts/beta5-20261201/OpenTu-Preview-1.6.8-beta.5-macos-arm64-local.dmg`。本机产物不冒充云端 artifact。

实际挂载 DMG，包内版本 `1.6.8-beta.5`、标识 `com.tuziswitch.desktop.opentu-preview`、codesign deep/strict 检查与内置 Node 24.22.3 脚本/fetch/websocket 探针通过。只有 ad-hoc 签名，没有开发者签名或公证。将 DMG 中 app 复制到上述素材目录后实际启动，应用内版本历程正确显示 beta.5 及本次说明，证件照页面正常。

最终 beta.5 安装包另外导入先前已留存的白底模型原图，选择二寸 35×49 mm、PNG，实际导出 `beta5-native-two-inch.png`：Pillow 读回 413×579，299.9994 DPI（PNG 像素每米整数取整），验证通过。这是本地裁切导出复验，不是新一轮模型生成。截图和本机 manifest 在同目录。

本机发布功能组合下 `cargo test --locked --release --features claude-desktop-local,opentu-preview --lib creative_ -- --test-threads=1`：37 通过、2 项交互式剪贴板测试按原有规则忽略，0 失败。

### 云端发布阻塞

run `46544338085` 的 Mac ARM job `142294203643` 已取消，GitHub check 注释为 `The job was not acquired by Runner of type hosted even after multiple attempts` / `Due to capacity constraints, jobs targeting macOS arm64 runners may experience longer queue times.`，没有执行任何构建步骤。verify 已成功，其余四平台在本次交付检查时仍运行中，不能记为通过。

五平台公开发布门禁未满足，未执行 publish-opentu-preview，未修改 preview-release.json 或更新测试下载页；不把旧页面/旧构建作为 beta.5。本机 DMG 已提供作为独立本地测试交付。正式上线尚未验收通过，也未发布正式版。保留其余云端任务继续执行，不重复启动已知容量失败的 ARM 作业。
