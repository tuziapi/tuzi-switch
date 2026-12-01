# SITE-MENU-REPAIR-1129：菜单白屏修复与证件照交付复核

日期：2026-11-29。分支：`codex/site-menu-id-photo-20261129`。用户在交付核查后明确要求“现在就去实现修复”。本轮只做本地修改、测试、独立测试包构建及验收；没有付费生图、推送、PR 或发布。

## 实施

- 网站页导航使用显式开关与独立布局区域：宽窗口左侧 260px，窄于等于 760px 时上方滚动区域。网站保持可见，导航内 Esc/收起/选择目的地可关闭并恢复按钮焦点。
- 原生网站调整 bounds 时保留当前视图，只隐藏非当前网站；保持原有 WebView 实例，不通过刷新、跳转或清理会话实现布局变化。
- 真正覆盖网页的 Dialog/菜单/环境警告仍保留遮挡保护。账户及创作的原浮层导航、工具侧栏偏好保持既有行为。
- 原生验收发现导入照片后预览图被 flex 容器压缩，溢出遮挡缩放/旋转控件；已修正预览区域按内容高度布局且禁止裁切控件被压缩，小高度窗口通过主区域滚动访问全部内容。修复后重新构建并冷启动实测。
- 无新增持久字段、接口契约和数据库迁移。证件照多方案、逐张冻结规格和逐张持久化继续复用现有实现，未将模拟验证写为真实模型质量验收。

## 已执行验证

- 修复前全量复核：宿主 1,013 项、创作 3,318 项全部通过。
- 修复后 `pnpm test:unit`：119 文件 / 1,015 项通过，包含新增导航不隐藏网页、窄窗口 bounds 更新、Esc/焦点及切站返回创作/账户回归。
- 修复后证件照及共享队列专项：7 文件 / 67 项通过（`pnpm test:creative tests/id-photo tests/ecommerce-jobs.test.ts tests/ecommerce-executor.test.ts tests/ecommerce-sidebar.test.ts`）。
- `pnpm typecheck` 通过。
- `cargo test --manifest-path src-tauri/Cargo.toml commands::embedded_sites::tests --lib`：3 项通过。
- 日志：`/tmp/tuzi-repaired-host-tests.log`、`/tmp/tuzi-repaired-photo-tests.log`、`/tmp/tuzi-menu-typecheck.log`、`/tmp/tuzi-menu-native-tests.log`。

## 原生包及交付状态

两次 `pnpm build:local:full` 均成功，最终构建包含原生验收发现的预览重叠修复；构建日志 `/tmp/tuzi-menu-photo-final-build.log`。现存 Sass、分包体积、Rust 未使用项等警告不冒充零警告；Mac 本地 ad-hoc 签名，未公证、未作正式安装器。

最终候选：`/Users/sdy09/Documents/tuzi-switch-artifacts/menu-photo-20261129/Tuzi Assistant Test.app`。未安装覆盖正式应用。使用 `CC_SWITCH_TEST_HOME=/tmp/tuzi-menu-photo-acceptance-home` 启动，账户显示未连接；生成按钮未点击。WebKit 仍使用独立测试应用原有存储身份，未迁移/清理既有项目或模型配置。重启检查期间工具曾自动重新唤起默认测试配置，随后退出并重新使用上述独立 home 启动；未操作该账户或发起模型请求。

### 原生实测（macOS ARM）

- 直连站、兔小店加载真实公开网页。展开导航时网页保持可见、可交互；直连站输入合成字符串后收起/再次展开、切至兔小店再切回，字符串仍在，随后已清除，未提交登录。
- 导航内 Esc 关闭且焦点回到顶部按钮。窗口约 710px 宽时，上方导航可滚动至底部设置，网页显示在下方；恢复宽度后重新并排。
- 导入 `/tmp/tuzi-id-photo-synthetic.png`（几何合成人像，无真人照片）。原生保存 JPG 成功，读回 295×413px / 300×300 DPI；保存六寸 ZIP 成功，含 PDF、排版 JPG、单张 JPG、说明。排版图 1800×1200px / 300 DPI，PDF MediaBox 432×288pt。
- 白底原衣方案 2 张 + 蓝底西装方案 3 张，合计 5 张；侧栏键盘 304→328px、鼠标拖至 432px、Home 收起至 64px、展开后仍保留两方案和张数。
- 最终包退出后重启，合成原图、独立服装/底色及 2+3 张恢复。最终布局下照片与缩放/水平/垂直/旋转控件无重叠；约 600px 高窗口可滚动访问裁切和历史。
- 原生版本历程显示 52 条记录、当前/最新 v1.6.7。真实在线请求仍返回受限状态，正确显示 GitHub 暂时限制访问及重新同步；离线记录保留。本轮没有声称在线同步恢复成功。

### 仍未放行的交付项

真人身份保持、换装/背景效果和目标模型实际多张出图需获准样本与付费调用验收；本轮仅本地合成图片和 Mock 队列测试，未产生生图费用。Windows/Linux 安装升级、正式签名/公证/自动更新、最终客户验收及正式发布未执行。通用/自定义规格不等于覆盖全部机构的官方证件标准，不保证办证受理。
