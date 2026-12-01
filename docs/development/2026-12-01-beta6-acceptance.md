# PREVIEW-1686-1201：beta.6 测试候选包

日期：2026-12-01。用户授权新测试版本构建，并要求使用 Downloads 中 1.png、2.jpg 至 8.jpg 实际执行 AI 帮我设计及生图。应用源码 b457206d83a65e638caf10152e5c09250e80b851，分支 codex/ecommerce-commercial-art-direction。

## 已通过

- 宿主单元测试：122 文件 / 1051 项。
- 打包脚本回归：27 项。
- 精简流程阶段：电商 171 项、类型及创作构建通过，详见精简流程记录。
- 独立 pr-break-review 审查 79958f7..66984c2c：未发现确认 P1/P2；电商 51 项、广场 41 项共 92 项通过。该审查不覆盖后续版本元数据、原生成图与安装验收。
- 完整 Mac ARM64 release 构建完成；DMG 只读挂载校验、包内版本 1.6.8-beta.6、codesign --verify --deep --strict 通过；内置 Node 24.22.3 运行探测通过。
- 新增字段为可选静态元数据或会话内存状态，不涉及数据库迁移或历史数据回填。

## 产物

本地目录：/Users/sdy09/Documents/tuzi-switch-artifacts/beta6-20261201

安装包：OpenTu-Preview-1.6.8-beta.6-macos-arm64-local.dmg

大小：94199746 字节。SHA256：0c83a53b55026a96463994447ed1a76dd13aeb7f756944005019846633b9b8f7。目录内 build-manifest.json 记录来源与限制，input-manifest.json 仅记录用户八张原图路径、大小及摘要。

## 尚未通过与交付边界

原生应用窗口连续两次读取 timeoutReached，已请求用户恢复桌面窗口，等待回复。本轮八张原图尚未上传策划或实际生图；没有本轮真实生成结果或质量达标证据。食品旧广告中的产地、加工及营养/医疗陈述需与已确认商品事实分开，不应自动作为真实卖点。

本包使用 ad-hoc 本地签名，未 Developer ID 签名或公证。安装启动、AI 策划编辑确认、真实模型成图及证件照在新包上的原生复验待完成。此前 beta.5 记录不能代替 beta.6 验收。尚未推送本轮提交或更新公网下载页，不宣称正式上线验收通过。

## Native real-test follow-up, December 1, 11:40 CST

- Resolved window access by quitting the old application running from /Volumes and launching the exact beta6 artifact. The new native UI loaded successfully.
- Eight supplied product images entered real gpt-6-sol planning. It returned three directions and four modules, correctly distinguishing the actual packaged product, shell-on references, serving suggestions, and unverified claims.
- gpt-image-2.5-flare: first image HTTP 403 after 25 seconds, started 11:36:50, local request aaa186f3-3a54-4ef9-b5bf-2d38b1b42c14. Remaining three images were not sent.
- gpt-image-2.5-sunburst: same main-image prompt returned HTTP 503 after 11 seconds, started 11:39:49, local request 882faba8-463e-4c41-b52d-f2c4dcd1d2ef. No new image returned. HTTP status alone does not establish root cause.
- Navigating to ID photos and back preserved eight inputs, selected prompt draft, and failed job. Existing ID-photo history loaded; no new ID-photo generation/export is claimed.
- Remaining UX limitation: alternative directions, image observations and missing-fact list did not survive page unmount; module-count setting reset from four to eight. Selected prompt draft did survive.
- Artifact directory now contains real-test-results.json and ai-planner-main-prompt.txt. Screenshots were captured in conversation, not exported as local files. No credentials were copied to artifacts.

Real planning passed; real image generation and visual-quality acceptance did not pass. This remains a test candidate, not an approved production release.
