# CREATIVE-STUDIO-0102：作品工作室视觉改版

## 批准与边界

用户否定仅增加导航的第一版，确认可交互「作品工作室」视觉稿后明确要求“可以，现在开始去做吧”。本轮在 `codex/dual-mode-creative-0102`、基线 `35836ea0` 继续本地开发、验证和提交，原发布工作区不动；不包含推送、PR、安装覆盖、发布或付费模型调用。

已批准稿：`/Users/sdy09/.codex/visualizations/2027/01/02/01a2d523-fc98-7023-9779-186fa004adab/tuzi-studio-redesign.html`。产品中使用真实项目与素材，不携带稿件中的示例内容。

## 实施决策

- 创作壳改为单行顶部与紧凑侧栏，保留工作/创作切换、项目、电商、画布、证件照和配置；支持浅深色及原生窗口按钮预留。
- 电商采用中央大幅作品、右侧配置，任务类型收进选择菜单；素材、商品事实、画面要求继续分开，模型/视觉细节按需展开。原有全部图像、穿戴、视频、压缩、方案编辑、保存与任务恢复保持可达。
- 面板收起只改变布局，不卸载表单；右侧拖动及键盘方向与实际位置一致。小窗口改纵向布局。
- 图像预览保留原图管理与现有大图查看器，增加成果缩略图选择；复用已有预览 URL，不新增 Blob URL。
- 项目入口继续读取轻量元数据、搜索及分页，不为封面扫描全部画布或载入编辑器。没有真实封面时明确显示画布占位。
- 画布保留原生编辑器、保存和快捷键，统一周边面板/工具栏配色与间距。第一版的按需加载与后台任务生命周期继续使用。

## 数据兼容

无新增数据库字段、持久化配置、服务端接口或导出字段。新增组件状态仅在内存。旧项目、生成记录和素材读取路径不变，无迁移或历史数据回填。

## 验证记录

环境为 macOS 本地独立 worktree，使用现有依赖；浏览器预览使用实际宿主与创作组件，外部请求被合成 fixture 拦截。以下为定向验证，未宣称全量回归或原生实包验收。

| 检查 | 结果与覆盖 |
| --- | --- |
| 宿主定向回归 | 57 项通过：CreativeWorkspace 5、TuziNavigation 9、TuziSidebar 6、App 37；涵盖模式/子页切换、导航及挂载生命周期。主题组件引入后补齐测试 ThemeProvider/matchMedia 环境，5 项复跑通过。 |
| 创作定向回归 | 74 项通过：workbench-lifecycle 51、sidebar 4、image-preview 9、preview-performance 3、workspace-loading 7。覆盖草稿/任务恢复、迟到响应、原图/成果切换、资源回收、右侧拖动/取消/键盘和默认左侧兼容、项目轻量读取。 |
| 宿主类型检查 | `./node_modules/.bin/tsc --noEmit` 通过，包含新增合成预览入口；不等同于嵌入上游全量严格类型检查。 |
| 创作与宿主生产构建 | 两项 `vite build` 均通过。最终宿主构建前发现独立审查的依赖操作把本 worktree 的包链接指向审查副本；仅修复本 worktree 链接后，宿主构建通过（`/tmp/tuzi-studio-host-build-final2.log`），发布工作区未改。保留既有 Sass、sourcemap、Browserslist 与大 chunk 提示。 |
| 浏览器 | 实际 CSS 1440×900、1024×768、320×800 检查；浅深色、Mac/Windows 标题栏预留、项目进入画布、历史恢复、缩略图选择、侧栏折叠、任务菜单、穿戴/视频压缩、创作配置及工作/创作往返通过；窄布局无页面横向溢出。临时 viewport 已恢复。 |
| 独立审查 | 按 `pr-break-review` 在独立副本审查。发现并修复唯一 P2：先收起新任务预览，再恢复历史任务时，点击成果无法重新展开。`details.open` 与状态统一同步，保留复现测试；独立复跑 1 项通过，无剩余 P1/P2。 |
| OpenSpec 与来源 | `update-creative-studio --strict` 通过；4 份新增规范已登记到 `UPSTREAM.json`，`refresh-creative-provenance.py` 从固定源重建 1,777 份文件并逐字节核对通过，`UPSTREAM-PATCHES.patch` 同步更新。 |

定向命令（分别在仓库根和 `packages/creative-workspace` 执行）：

```sh
./node_modules/.bin/vitest run tests/components/CreativeWorkspace.test.tsx tests/components/TuziNavigation.test.tsx tests/components/TuziSidebar.test.tsx tests/integration/App.test.tsx
./node_modules/.bin/vitest run --config vitest.config.ts tests/ecommerce-workbench-lifecycle.test.ts tests/ecommerce-sidebar.test.ts tests/ecommerce-image-preview.test.ts tests/ecommerce-preview-performance.test.ts tests/workspace-loading.test.ts
```

关键本地日志：`/tmp/tuzi-studio-host-tests.log`、`/tmp/tuzi-studio-host-tests2.log`、`/tmp/tuzi-studio-creative-tests2.log`、`/tmp/tuzi-studio-final-behavior.log`、`/tmp/tuzi-studio-final-preview.log`、`/tmp/tuzi-studio-review-fix.log`、`/tmp/tuzi-studio-types3.log`、`/tmp/tuzi-studio-creative-build-final.log`。测试总数按不同用例计数，不累计复跑次数。

## 本地预览

- 页面：`http://127.0.0.1:5198/creative-studio.html?canvas=1&page=creative&theme=light&account=disconnected&native-titlebar=mac`。
- `tests/visual/creative-studio.tsx` 仅向本地浏览器保存一条明确标注的合成批次，不写入生产项目，不调用模型；杯子为几何绘制的 UI 验收图，非生成质量样张。
- 已留浅/深色实际页面截图：`/Users/sdy09/.codex/visualizations/2027/01/02/01a2d523-fc98-7023-9779-186fa004adab/creative-studio-implemented-{light,dark}.jpg`。

## 性能边界

沿用 `CREATIVE-MODES-0102` 的编辑器按需加载、项目/渲染器并行加载、图片缓存并行读取及 URL 清理。本轮项目列表不预读全部画布，缩略图不分配额外 Blob URL；未增加依赖或后台轮询。合成回归用于证明既有优化未被破坏，不作为真实大图库打开速度或内存改善的量化结论。

## 当前状态

代码、定向回归、宿主类型、双构建、浏览器、来源登记及独立审查完成。本地交付分支为 `codex/dual-mode-creative-0102`；该记录与实现一同提交，未合入原发布工作区。真实大图库性能、付费生成质量与原生安装包速度仍未验收；未推送、创建 PR、发布或覆盖已安装应用。

## B 版追加实施（CREATIVE-STUDIO-B-0102）

用户选择 B 视觉方向及服饰鞋包主题，认可交互稿后批准继续优化测试。随后将“提交 PR”更正为“没有问题可以发布版本就跟我说，要同步更新远程仓库代码”。本轮授权为实施、验证、提交并同步任务分支；不创建 PR、不合并主线、不发布版本。旧段落的“仅本地”描述为上一轮状态。

B 版使用 76px 图文导航、系列概览与单张编辑、288px 默认右侧配置、清晰的项目标题及导出入口。商品资料和视觉细节可展开；画面要求保持可见。系列仅呈现真实成果，最初挂载 12 张，逐批展开；单张缩略图限定 12 张窗口，前后导航仍覆盖全部作品。原图对照保留当前成果选择，不对原图提供成果编辑/保存操作。切换批次回到系列概览，任务列表定位作品会进入单张。

首屏采用本地 SVG 托特包构图插画，不捆绑演示稿外部摄影，不额外请求远程图片，不创建示例项目。服饰穿搭和自由画布入口复用现有工作区。实际浏览器 fixture 使用三张明确标注的自绘鞋包 UI 验收图片，无模型调用。

无持久化字段、数据库/接口变更、依赖或后台轮询；无迁移与历史数据回填。此前的按需编辑器、并行项目/图片缓存加载和 URL 清理保持不变。

B 版验证（macOS 独立 worktree、合成数据）：

| 检查 | 结果 |
| --- | --- |
| 宿主回归 | 57 项通过，模式/页面切换和挂载生命周期。 |
| 创作回归 | 87 项通过：lifecycle 53、config 6、preview 14、sidebar 4、preview-performance 3、workspace-loading 7。新增覆盖系列/单张、原图对照、37 张成果的分页与缩略图窗口、部分失败/迟到结果、空白首屏、欢迎入口及每次成果定位。 |
| 类型与构建 | 宿主 tsc --noEmit 通过；创作与宿主生产构建通过。保留既有 Sass、source map、Browserslist 和大 chunk 提示；不等同于嵌入上游全量严格类型检查。 |
| 浏览器 | 实际 CSS 1440×900、1024×768、320×800；系列/单张/原图回切、历史恢复、新建、侧栏收放、穿搭/商品切换、自由画布挂载、浅深色通过；无页面横向溢出。默认侧栏 288px，暗色画面要求文字已修正对比度，临时 viewport 恢复。 |
| 独立审查 | pr-break-review 独立 worktree 复现并修复 1 个 P2：原图对照时从任务卡查看成果未退出对照。显式查看请求现在无论是否切换图片均退出对照；保留回归含同一张再次查看。独立复验 1 passed / 52 skipped；无剩余 P1/P2。 |
| 规范与来源 | update-creative-studio --strict 通过；来源重建 1,777 文件通过，补丁同步更新。 |

首次回归的两个失败是改版后仍断言旧首屏/计数文案，已改为新区域和真实已保存计数后复跑通过；未删除行为断言。最终主要日志：`/tmp/tuzi-studio-b-review-fix.log`、`/tmp/tuzi-studio-b-config-lifecycle.log`、`/tmp/tuzi-studio-b-creative-tests.log`（含首次旧文案失败，其余 4 文件通过）、`/tmp/tuzi-studio-b-host-tests.log`、`/tmp/tuzi-studio-b-types-final.log`、`/tmp/tuzi-studio-b-build-reviewed.log`、`/tmp/tuzi-studio-b-host-build-reviewed.log`。统计按不同用例，不累计复跑。

截图保存于已批准稿的 `studio-b/implemented-start.jpg`、`implemented-series.jpg`、`implemented-dark.jpg`，为真实组件及自绘合成 UI 素材，不是模型生成质量验证。独立复现保留在 `/tmp/tuzi-studio-b-review-0102`，未启动数据库。

远程交付目标为 `origin/codex/dual-mode-creative-0102`，包含此前双模式及画布/图片加载优化、本轮 B 版代码；不合并 main、不创建 PR、不打 tag 或发布。同步后以 `git ls-remote --heads` 核对提交，本记录与实现一起提交。

原 v1.7.7 发布记录是其他固定源码的证据，不能覆盖本轮创作代码。此次没有生成新的签名原生候选，也未执行 Windows/Linux/macOS 安装升级门禁、真实大图库性能或付费生成质量验收；当前仅达到源代码测试交付条件，不宣称可正式发布。
