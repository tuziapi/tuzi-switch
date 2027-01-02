# CREATIVE-MODES-0102：复用现有页面的双模式桌面工作区

## 用户确认与实施边界

用户希望工作模式保持现状，创作模式服务电商和创作者；两类并重。明确卡顿是进入画布、打开历史项目、图片加载。用户在确认开发后补充：“创作模式，我不满意，里面不是有电商创作跟画布吗？可以复用一下就好了”。本轮据此收敛为复用已有页面，不增加新项目/素材数据体系。

- 分支：`codex/dual-mode-creative-0102`；基线：`e88200b6d23459cf51134795b4734f254ca58f1d`。
- 独立工作区：`/Users/sdy09/.codex/worktrees/tuzi-dual-mode-0102`，保留原发布工作区。
- 仅本地开发、合成测试、预览和提交；不 push、PR、发布或付费模型调用。
- 不涉及 API 仓库、账户认证或真实用户数据。

## 方案取舍

| 维度 | 原讨论方案：新增项目/素材工作台 | 用户确认方案：直接复用现有创作 |
| --- | --- | --- |
| 入口 | 新建创作首页及统一项目/素材模型 | 工作 / 创作开关，现有四个页面直接进入 |
| 电商与画布 | 重新组织业务归属与跨编辑器项目 | 原电商、画布、项目、证件照原样复用 |
| 优势 | 长期跨业务素材和项目能力统一 | 范围小、兼容性明确、已有流程可立即使用 |
| 缺点 | 数据迁移和兼容工作较多，容易扩大首期 | 跨业务素材管理仍使用现有方式 |
| 适用场景 | 明确跨业务协作需求后独立立项 | 当前先做好双模式和本地打开体验 |
| 维护成本/风险 | 两套导航、旧数据映射和迁移成本高 | 增加一层导航；重点检查模式切换生命周期 |

## 实现

- 工作模式保留工具/账户导航；侧栏增加工作 / 创作分段入口，折叠时提供可访问图标按钮。
- 创作采用两行紧凑顶部：品牌与模式切换一行，项目/画布/电商创作/证件照及配置一行。实际页面和功能继续复用。
- 返回工作时恢复本次运行内最后的工作页，并保留提示词/Skills 手动选择的目标工具及原生工具的空目标；创作沿用 `tuzi-creative-page` 保存最后子页面。已有后台任务运行时继续常驻，编辑器切出后仍按原逻辑卸载。
- 明确打开画布时，并行预载画布壳和渲染器；打开历史项目时，预载与项目读取重叠。项目列表本身不触发编辑器预载。异步打开/新建结束时检查页面代次，切页后不会抢回画布；后台已完成的数据操作保留。
- 缩略图与原图缓存并行读取。原图已接管后，迟到的缩略图直接释放；保留源版本、卸载保护及原图就绪语义。

## 数据与兼容

无新增数据库字段、持久化配置、服务端 DTO 或导出字段，无历史数据回填/迁移。modeSwitch 是可选 React 属性，lastWorkView 是内存引用；旧项目和旧配置仍由原服务读写。电商页仅导航名称由电商生图统一为电商创作，内部页面 ID 不变。撤回本地提交即可恢复旧导航与加载时序。

## 验证状态

- 宿主导航/集成：4 文件 55 项通过；追加工具上下文修复后，App 集成 37 项通过（原 35 项 + 2 项），合计 57 项不同用例。
- 创作定向：6 文件 64 项通过，覆盖历史项目打开/失败重试/切页迟到、图片先后顺序/异常恢复/卸载释放、后台运行时、更新保存门禁及媒体往返。
- 宿主 `tsc --noEmit` 通过。创作及宿主生产构建在最后竞态修正后均通过；保留既有 Sass/sourcemap/CSS 及大 chunk 提醒。
- 合成浏览器使用真实 CreativeWorkspace 和编译后的创作模块，验证项目→电商→工作→电商→画布→历史项目重新打开、折叠侧栏及浅/深色导航。实际 CSS viewport 宽度为 1333、960、666、506px；506px 顶部无横向溢出。检查的是浏览器与窗口按钮预留区，未替代 Mac/Windows 原生点击验收。
- 最终 OpenSpec 严格验证和 1,773 个嵌入文件逐字节来源重建通过。

主要命令：

~~~sh
# 仓库根目录
./node_modules/.bin/tsc --noEmit
./node_modules/.bin/vitest run tests/components/CreativeWorkspace.test.tsx tests/components/TuziNavigation.test.tsx tests/components/TuziSidebar.test.tsx tests/integration/App.test.tsx
./node_modules/.bin/vite build
python3 scripts/refresh-creative-provenance.py --source-repo /Users/sdy09/Documents/ChatGPT/opentu桌面版
# packages/creative-workspace
./node_modules/.bin/vitest run --config vitest.config.ts tests/workspace-loading.test.ts upstream/packages/drawnix/src/plugins/components/image.loading.test.tsx upstream/packages/drawnix/src/components/retry-image.test.tsx tests/tool-communication-lifetime.test.ts tests/update-guard.test.ts tests/project-media-roundtrip.test.ts
./node_modules/.bin/vite build
~~~

初轮测试问题均已修正：隔离工作区缺创作构建产物、测试查询同时命中打开与重命名按钮、新增用例遗留 sessionStorage，以及测试查询的多余 exact 类型参数。均不计入最终通过结果。依赖和锁文件未变。

## 独立审查

按 `/Users/sdy09/.codex/skills/pr-break-review/SKILL.md` 在独立 worktree 审查。已复现并修正：创作往返重置工作目标工具、图片错误恢复拿到原图后被迟到缩略图覆盖。另补修基线已有的慢项目切页后抢导航。修复后独立复验 105 项通过（宿主 4 文件 57 项、创作 3 文件 48 项），`git diff --check` 通过，无剩余阻塞问题；审查未重跑原生安装或真实素材库性能。独立复现测试和最终日志保留在审查工作区与 `/tmp/tuzi-mode-review-final-{host,creative}.log`。

审查 worktree：`/Users/sdy09/.codex/worktrees/tuzi-dual-mode-review-0102`。无数据库结构或原生改动，未启动外部数据库。

## 性能结论边界

本轮消除两处可复现串行等待，不承诺整体启动或真实素材库的速度百分比。已有项目元数据全量扫描、历史任务读取、旧 Base64 图片迁移仍可能是大库瓶颈；后续需基于真实规模独立评估。未修改保存/迁移保障，未验证真实模型质量或原生安装包冷启动。
