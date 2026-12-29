# CREATIVE-SYNC-PERF-1228：网页同步与三页面定向性能优化

## 状态与来源

用户已选择 A 并确认实施。本轮代码和本地验证完成，没有 push、PR、发布、部署或付费调用。按测量证据选择局部重构，不代表所有卡顿已消除。

- 分支：codex/creative-sync-performance-1228
- 助手起点：60fae3d04ae119f4297a3e90475a94adc45f39dc
- 网页仓库：ljquan/opentu
- 网页 develop 同步目标：6472181a8ecc731fce17f4652f8d4dd701224c85，远端 heads 核实一致
- 上次网页快照：be5812d1e4041c8fd7152e00d34178fa3d691ded

仅使用网页已提交快照，网页脏工作区保持原样。增量包括 Seedance 2.6 标准版/Flash、Muse Image 2.0、Nano Banana 3 非流式成功响应增大支持，详见[网页同步记录](2026-12-28-opentu-web-sync.md)。

## 实际性能范围

| 页面 | 已实施 | 保留的机制与边界 |
|---|---|---|
| 电商创作 | 侧栏拖动每帧最多更新一次，松手立即提交最后宽度，取消恢复旧宽度；成果筛选与 Blob 列表按任务快照 memo | 内部对象可能原地变更，依赖完整快照而非仅对象身份；保留 Blob URL 释放、任务状态机、导出与草稿格式 |
| 证件照创作 | 预览尺寸未变时不重设 canvas backing buffer；方案和排版计算 memo | 现有动画帧绘制和串行草稿保存已存在，本轮保留；导出仍用完整目标尺寸 |
| 自由画布 | 每块画板仅一个活动写入和一个最新待写快照；覆盖该版本的写入成功后才完成调用；仅最新持久化版本通知同步和其他标签页 | 删除/清空等待旧队列；错误仍拒绝并保留未保存标记；不更换编辑器、画板格式或同步协议 |

没有证据支持全量重写或另建渲染引擎，本轮未扩大范围。无新增数据库列、服务端 DTO、用户持久化配置或导出字段；原有 PhotoDraft、EcommerceBatch、任务和画板结构兼容，无历史数据回填或迁移需求。模型型号、能力和响应大小属于现有请求链路控制；旧型号保持原路径。

## 测量与回归

同一合成用例在助手基线 60fae3d0 与当前代码对照：

| 热点 | 基线 | 优化后 | 场景 |
|---|---:|---:|---|
| 侧栏工作台 render | 120 | 1 | 同一帧内 120 次 pointermove，最终宽度正确 |
| 证件照 canvas 尺寸 setter | 240 | 2 | 120 次相同输出尺寸裁切，仍绘制 120 次；全尺寸导出保持 2400×3200 |
| 画板存储 setItem | 121 | 2 | 一次活动写入期间到达 120 个完整快照；最终版本 120 |

以上是重复工作次数，不是整页帧率或真实用户端延迟百分比。没有宣称 FPS、内存峰值或付费生图速度的提升。复杂素材和长时创作体验仍需用户验收。

隔离 Chrome 合成检查验证电商草稿刷新恢复、证件照缩放 1.75 刷新恢复。1000 元素画板连续 120 快照仅产生 1 次真实 IndexedDB put，最终 revision 119、1000 元素完整。该场景与上表活动写入测试不同，写入次数因此不同。页面异常为 0，外网请求全部拦截。证据位于 /tmp/creative-ui-1228.json，回归用例位于 packages/creative-workspace/tests/creative-hotpaths.test.ts。

## 最终验证结果

- 创作全量（包内 Vitest 3.2.4）：258 文件，4,518 通过，1 个既有 Gemini Omni 图片压缩用例超过默认 5 秒；该文件单 worker 独立复跑 12 项全部通过。
- 热点与侧栏最小回归：8 项通过；电商/证件照等定向回归：254 项通过。
- 宿主 Vitest：128 文件、1,116 项通过。
- Rust creative：45 通过、2 忽略；账户 creative：17 通过。两项忽略用例涉及预打包引擎及交互桌面/系统剪贴板。
- 宿主 TypeScript 检查通过。独立创作入口 strict 检查在精确起点和当前均为 34 条既有诊断，规范化路径与行列号后相同，不记录为 strict 全绿。
- 创作包 Vite library build 和宿主生产 build 均通过；保留既有 Sass、sourcemap、CSS 与较大 chunk 提醒。
- OpenSpec 严格验证和 1,769 个嵌入文件来源补丁逐字节重建通过。
- 按 pr-break-review 技能独立审查，6 文件 348 项定向测试通过，未确认阻塞问题。审查的删除竞态只在不代表 IndexedDB 事务顺序的 mock 中出现，用户路径可达性未证明，不作为已确认缺陷或修复成果。

复现主要命令（使用现有本地二进制，避免 pnpm 自动安装钩子）：

~~~sh
# 仓库根目录
./node_modules/.bin/tsc --noEmit
./node_modules/.bin/vitest run
# packages/creative-workspace 目录
./node_modules/.bin/vitest run --config vitest.config.ts
./node_modules/.bin/vitest run --config vitest.config.ts upstream/packages/drawnix/src/services/gemini-omni-request-budget.test.ts --maxWorkers=1 --minWorkers=1
# src-tauri 目录
cargo test --locked --lib creative_ -- --test-threads=1
cargo test --locked --lib tuzi_account::creative::tests -- --test-threads=1
~~~

初次创作测试误用根 Vitest 2，出现 matcher 不支持等失败，已用包内声明的 Vitest 3 重跑。初次 Rust 测试闭包编译问题已修正并重新验证。pnpm exec 触发已有 allowBuilds 门禁，自动生成的两个临时配置项已精确移除，依赖与锁文件无改动。收尾磁盘不足，使用 cargo clean -p tu-zi-switch --profile dev 清理 1.2 GiB 包编译缓存后恢复写入，源码、测试日志和前端构建保留。

日志：/tmp/creative-v3-complete-1228.log、/tmp/creative-isolated-timeout-1228.log、/tmp/host-unit-1228.log、/tmp/creative-rust-confirmed-1228.log、/tmp/creative-account-confirmed-1228.log、/tmp/creative-strict-current-1228.log、/tmp/creative-strict-baseline-1228.log。临时日志非仓库长期附件，上表为持久验证记录。

## 回退与交付边界

网页同步和性能优化分别本地提交，使用 git revert 按提交回退；嵌入来源补丁随提交保持可重建。没有生产迁移，无需历史数据回填。本轮没有构建或安装新的签名应用包，没有修改已安装的兔子助手，因此已打开的正式版不会自动获得这些改动。尚未做新模型付费生成、原生完整交互或用户手工验收。
