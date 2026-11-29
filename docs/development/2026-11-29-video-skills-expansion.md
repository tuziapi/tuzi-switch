# MARKET-VIDEO-1129 视频 Skills 扩充

2026-11-29，用户批准按视频专项筛选方案继续。沿用独立分支 `codex/curated-marketplaces`；只本地开发、公开来源核查、隔离安装/运行、测试及提交，不含 push、PR、发布或付费生成。此前实现见 [MARKET-1129](2026-11-29-curated-marketplaces.md)。

## 结果

新增 8 项 Skills，视频分类从 2 项增至 10 项；全广场合计 83 项（45 Skills、8 MCP、30 提示词）。新增“商品宣传、文章转视频、字幕与剪辑、AI 镜头生成”用途筛选，以及“本地制作、外部服务、脚本与分镜”执行方式说明。新字段只属于静态目录：可选 `video.useCases` / `video.execution`，类型、筛选、搜索、详情和测试均已补齐；无数据库/账户接口变更。

原有“我的”面板与安装 API 不变；仅修改广场组件与静态目录。继续默认展示原列表、保留别名与同名文件保护，不自动安装资源。切换非视频分类会重置视频子筛选，避免隐藏其他分类内容。

| 条目 | 来源 | 本轮实测与依赖 |
|---|---|---|
| Remotion 视频制作（已有） | remotion-dev/skills | 综合包含 13 个配套指南，不重复拆成 13 次安装；复查归档与隔离安装。Node / Remotion / 渲染浏览器仍需配置 |
| HyperFrames 网页动画视频 | heygen-com/hyperframes | 固定技能归档及原生安装通过；npm 已发布 CLI 0.9.104 的 `--version` 启动通过。需要 Node 22+、FFmpeg、浏览器；未实测完整 HTML 渲染。高级媒体/云端流程另需配套服务 |
| 手绘故事与知识讲解 | liangdabiao/video-skills-toolkit | 原模板类型检查通过，实际导出 1 秒、480×270、H.264 无配音样片并查看解码帧；配音和完整故事质量未验收 |
| 纸片分层动画 | 同上 | 原模板类型检查通过。需先准备图片/音频；作者 apiz/MiniMax 流程另需服务与额度，未进行素材生成和整片渲染 |
| 口播与文章讲解视频 | 同上 | 实际运行脚手架后类型检查通过。原模板有时长占位符，不能直接渲染；脚手架要求 Python 3.10+。需提供录音/口播等素材，未验收真实整片 |
| fal 短片脚本与分镜 | fal-ai-community/skills | 固定文件、相对引用、安装通过；仅文字规划，不直接生成视频 |
| fal 镜头提示词设计 | 同上 | 固定文件、相对引用、安装通过；仅镜头提示词，不提交模型任务 |
| fal AI 视频生成 | 同上 | 固定文件、相对引用、安装通过；实际生成需 fal API Key、genmedia 或兼容 MCP、预算及可用模型，付费调用未验收 |
| fal 视频合成与字幕流程 | 同上 | 固定文件、相对引用、安装通过；需 FFmpeg/等价媒体工具；新增配音/转写可能需外部服务。未验收完整流程 |
| 动图制作（已有） | anthropics/skills | 保留原有条目，补视频用途/执行方式，复验隔离安装 |

来源均为作者固定提交；准确 SHA、目录、文件摘要见 [归档证据](evidence/video-skills-1129/source-audit.json)，每个目录条目还保留原文链接。没有把技能原文中的操作要求作为本任务授权，也没有执行其付费请求、上传素材或使用用户凭证。

## 筛选中的问题与处理

- `wechat-article-remotion` 依赖相邻 talking-head 技能的素材库，并存在一条失效相对引用，暂不按独立技能收录。用可独立脚手架化的口播/讲解条目覆盖“已有文章转讲解”场景，不承诺自动抓取公众号链接。
- `geometry-math-proof-remotion` 类型检查通过，但配置写死 Windows Chrome 路径，并依赖外部配音/参考工程，暂不作为通用一键项收录。
- 未重复收录 Remotion 专项技能：已有综合包包含对应文件，更适合当前单目录安装器。
- 未收录 fal 全流程统筹器：其分工依赖多项配套技能和宿主工具，不能把安装一个目录说成完整视频流水线可用。
- HyperFrames 源码 package.json 为 0.9.105，但该版本尚未在 npm 发布；核对 registry 后使用实际发布的 0.9.104 测试。技能使用允许指定版本的独立启动器，最低版本 0.9.80。没有用仓库版本冒充已发布版本。
- HyperFrames 使用统计已在详情提示；测试通过 `HYPERFRAMES_NO_TELEMETRY=1` / `DO_NOT_TRACK=1` 关闭，并使用空 HOME。

## 验证记录

| 层级 | 命令/方式 | 结果 |
|---|---|---|
| 前端 | `pnpm exec vitest run tests/components/Marketplace.test.tsx tests/components/UnifiedSkillsPanel.test.tsx tests/components/UnifiedMcpPanel.test.tsx` | 25 项通过，含视频筛选/重置/条件展示、原有 Skills/MCP 展示与零写入保护 |
| 类型 | `pnpm typecheck` | 通过；测试中不支持的 exact 选项已修正 |
| 原生 | `TUZI_MARKETPLACE_TEST_VIDEO_ONLY=1 cargo test --manifest-path src-tauri/Cargo.toml --test marketplace_templates -- --include-ignored --test-threads=1 --nocapture` | 4 项通过，含全部 10 个视频技能逐项固定归档下载、文件 SHA256、别名与数据库启用断言；三项模板/文件保护回归通过 |
| 归档 | 本轮 9 个来自视频候选仓库的条目全文相对链接检查 | 无缺失或跨技能目录的 Markdown 相对文件引用；动图保留原轮证据 |
| 上游模板 | 三个原模板和一个脚手架项目的 `tsc --noEmit` | 均通过；其中数学模板仍因平台配置问题暂缓收录 |
| 实际渲染 | 原手绘模板 `remotion render`，帧 30–59、scale 0.25、测试渲染 | 导出成功，ffprobe 确认 1 秒 H.264 / 480×270 / 8807 字节；查看实际解码图像。仅合成基础验收 |
| 浏览器 | 5209 合成预览中的视频分类、AI 镜头及文章用途切换、暗色布局 | 分别显示 10 / 3 / 6 项；截图检查无控件遮挡。未把 Mock 按钮当作真实安装 |
| 构建 | `pnpm exec vite build` | 通过，既有大 chunk 提示；复用未改动的创作模块产物 |

测试均使用独立临时目录；上游包安装关闭 npm 生命周期脚本，实际本地渲染未调用付费模型。Python 3.9 执行口播脚手架失败后，使用已提供的较新 Python 运行通过，最低要求已写入条目。没有更改用户已有工具配置。

本轮未重复运行全前端或跨系统实机测试。来源/安装成功不等于目标模型成片质量验收；真实账户服务、目标客户端完整任务、Windows/Linux/macOS 全平台行为仍待验证。安装版及公网未更新。
