# 电商新建创作与历史记录隔离

## 问题

电商工作台把“没有选中批次”同时当作首次打开和新任务状态，并在该状态下自动回退到最近一条 `batches_v1` 记录。用户开始下一次创作时，上一批图片和商品素材因此继续出现在成果区，容易把新商品与旧结果混淆。

## 实现

- 为工作台会话增加 `workspaceMode`：`initial`、`fresh`、`record`。
- “新建创作”会清空当前商品图、参考图、策划草稿和当前批次；历史批次仍保留在本机。
- 新上传商品原图自动进入 `fresh`，不会继续显示最近批次的结果。
- 只有用户主动从“生成记录”选择批次时，才进入 `record` 并恢复该批次的商品素材和结果。
- 任务成功提交后进入 `record`，当前批次仍可继续暂停、删除、重做和导出。

## 验证

- `pnpm --filter @tuzi/creative-workspace exec vitest run --config vitest.config.ts tests/ecommerce-workbench-lifecycle.test.ts tests/ecommerce-product-guards.test.ts tests/ecommerce-jobs.test.ts`：65 项通过。
- `pnpm typecheck`：通过。
- `pnpm build:creative`：通过；仅有既有 Sass/CSS 优化警告。
- `git diff --check`：通过。

本轮只完成本地代码、测试和创作包构建，未 push、未创建 PR、未发布安装包。真实 DeepSeek Flash 策划仍受上游 `503 model_unavailable` 阻塞，未重复发起付费请求。
