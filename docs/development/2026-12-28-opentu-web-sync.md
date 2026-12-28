# CREATIVE-SYNC-PERF-1228 OpenTu 网页增量同步

- 日期：2026-12-28
- 分支：`codex/creative-sync-performance-1228`
- 助手基线：`60fae3d04ae119f4297a3e90475a94adc45f39dc`
- 网页仓库：`ljquan/opentu`，`develop` `6472181a8ecc731fce17f4652f8d4dd701224c85`（通过 git ls-remote origin refs/heads/develop 核实）
- 上次已同步网页快照：`be5812d1e4041c8fd7152e00d34178fa3d691ded`

本轮只应用网页已提交的 `dbea4d66` 与 `d4e689d1`，没有读取或覆盖网页工作区未提交内容。增量包括 Nano Banana 3 大响应限制、Seedance 2.6 标准版和 Flash、Muse Image 2.0，以及相关路由、请求格式、恢复和测试支持。桌面继续使用原生传输和既有任务/创作入口，没有真实模型请求。

网页提交 `d4e689d1` 改变了既有 Seedance 2.x 参数描述。本轮同步回归保留网页 `485876c1` 冻结参数快照，并仅为这些型号调整文案期望；所有参数值、选项和默认值仍逐项比较。

## 与性能优化联合快照的验证

- 创作包完整 Vitest：4,518 通过，1 个现有图片压缩用例在并发全量运行时超过 5 秒；该文件独立串行运行 12 项全部通过。
- 根目录 TypeScript 检查通过；宿主测试 128 文件、1,116 项通过。
- 原生 creative 测试 45 通过、2 忽略；账户 creative 测试 17 通过。两项忽略用例涉及预打包引擎及交互桌面/系统剪贴板。
- 创作 strict 入口检查在工作区起点与当前源码均有相同 34 条诊断，规范化路径和行号后无新增差异。故不记录为创作 strict 全绿。
- 创作包 Vite 构建与宿主生产构建通过，保留原有大型 chunk 等构建提示。
- `openspec validate refactor-creative-interaction-hotpaths --strict` 通过。
- `scripts/refresh-creative-provenance.py --source-repo ../ChatGPT/opentu桌面版` 对最终联合快照重建 1,769 个嵌入文件并逐字节校验通过；独立网页同步提交另重建 1,765 个文件，不含随后新增的 4 份性能 OpenSpec 文件。
- 隔离浏览器合成验收：电商草稿和证件照裁切刷新恢复；1000 元素画板连续 120 个快照只产生 1 次 IndexedDB put，恢复 revision 119、元素完整，页面错误为 0。浏览器外网请求全部拦截。

本轮没有真实模型调用、生产访问、发布、部署、push 或 PR。代码集成和合成验证完成，尚未进行用户手工创作体验验收。
