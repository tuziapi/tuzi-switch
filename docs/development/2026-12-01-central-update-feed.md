# UPDATE-FEED-1201：统一更新地址与自动同步

## 授权与范围

用户批准通过 GitHub Actions 自动同步正式发布信息，发布后同步、北京时间每日 12 点补查；选择 A：现有下载站迁移到 Actions 发布，保持地址。发现正式账户 Actions 账单限制后，用户选择“先完成本地实现和测试”。本轮不推送、不切换 Pages 来源、不部署、不发布安装包。

工作分支 `codex/fix-update-rate-limit`，基于限流修复 `5c35ef1e`。影响客户端更新发现、检查调度、正式下载站发布工作流；不涉及账户服务、模型调用或数据库。

## 实现

- 正式客户端优先读取 `https://tuziapi.github.io/tuzi-switch/update-release.json`，并核对固定 GitHub Releases 原生签名清单。正常路径不请求 GitHub REST API；静态服务或清单不可用时才回退 API。原有缓存、并发合并、限流冷却、超时和安装前保存/验签保留。
- 启动后检查一次；北京时间每日 12 点检查，与用户系统时区无关。休眠、离线错过后在恢复时补查，失败至少隔 15 分钟重试。安装仍需用户确认，不静默下载或安装。
- 新增 `Sync official update feed`，定时 `0 4 * * *`、正式发布、晋级流程成功、相关 main 文件更新及手动触发。GitHub 调度可能延迟，不承诺 12:00:00 准点执行。
- release 事件在 tag 上运行，仅转发 dispatch 到 main；GITHUB_TOKEN 创建的 release 由晋级流程的 workflow_run 补足。保留 main 分支与 github-pages 环境保护。
- 正式站仅由同步工作流部署。晋级工作流只发布验收后的安装包，通过 workflow_run 请求站点同步；正式手动下载页入口也转发到同步工作流。测试仓保留原下载页流程。
- 同步重新构建当前下载页，覆盖到保留历史安装脚本、旧资源及兼容路由的站点包，不拿仓内旧根页面覆盖新页面。下载页 release.json 与更新 feed 的版本必须一致。
- 自动同步使用 Actions 短期 GITHUB_TOKEN，仅获取公开发布信息。核对 reviewed acceptance 的 commit、密钥摘要、17 个附件摘要、latest.json 字节摘要、平台地址及签名声明。客户端仍对实际更新包验签。
- 同时与仓内和**线上实际 feed**比较：拒绝降版及同版本附件变化。线上非 404 错误、格式错误均中止；404 只允许首次部署回落到仓内基线。发布生成中途 Latest 变化则失败重试。独立 `official-update-site` 并发组避免定时任务挤占安装包构建队列。
- 部署后匿名读取 feed、下载入口、版本文件、安装加载器及页面引用的 JS/CSS，与部署工件逐字节核验。

## 本地验证

- 100 项客户端更新相关测试通过，覆盖 static-first、API 回退、签名路径、旧客户端兼容、每日检查、离线恢复、超时与清理；TypeScript 检查通过。
- 20 项同步/站点测试通过，包括线上已 v1.6.9、仓内仍 v1.6.8 时拒绝回退，网络失败保留输出、发布竞态、双发布入口统一、兼容路径和 symlink 排除。
- 下载页 27 项测试通过。首次匿名构建读取 API 返回 403，符合本次问题；改用本机已有 gh 登录态仅注入构建子进程后，真实 v1.6.8 元数据读取与下载页构建成功。未输出或保存令牌，生产工作流使用自身短期令牌。
- 应用宿主 `pnpm exec vite build` 通过（现有 creative 产物复用，未重新构建原生安装包）；有已有大 chunk/Browserslist 警告。
- actionlint 1.7.12 校验三个相关工作流通过（未安装 shellcheck，禁用其可选检查）。
- 真实公开 release、tag commit、latest.json 与已审阅 acceptance 的只读同步通过：v1.6.8，17 附件，feed SHA256 `11c1136f8cb6d7d251408e98a47146926edf7a549a954621e6b3d071b9ee66b9`。最终重新读取线上 feed 的完整同步也通过，输出同一摘要；新下载页构建覆盖兼容路由后的版本检查通过。本机首次直连 Pages 超时，显式使用既有网络代理后成功；没有部署到公网。
- 按 pr-break-review 独立审查，两项旧快照回退/双发布者覆盖问题已修复；复审 20 项通过，无剩余阻塞发现。未实际验证 GitHub 事件触发链及线上 Pages 部署。

## 当前上线阻碍及后续步骤

正式仓库 Actions run `46604218969`（2026-12-01）check run `142492768637` 的 annotation 为：`The job was not started because your account is locked due to a billing issue.` 这只证明 GitHub 账单限制阻止任务启动，不足以判断具体欠款/支付方式/风控原因；与客户匿名 API 每小时额度不同。当前 Pages 仍为 legacy，main 根目录；现有下载地址保留。

恢复流程：

1. 账户管理员检查 GitHub Billing & licensing 的具体提示，解决未结账单或付款异常；无法自行解除时联系 GitHub Support。不要把付款信息或 Token 发给开发会话。
2. 正常 PR 审查合入 main，不绕过保护；先确认 Actions runner 能启动并完成测试。首次源检查预期因 legacy 拒绝部署，这是迁移门禁，不应删掉。
3. 确认可执行后，将同一仓库 Settings → Pages → Source 切为 GitHub Actions；手动运行 Sync official update feed，检查全部发布后匿名核验成功。保持原域名和 main-only 环境策略。
4. 验证一次正式发布触发与定时补查。同步失败保持原站点，不把旧信息宣称为最新。
5. 构建包含客户端修复的**新版本**，通过现有签名候选/真实升级验收后发布。旧安装包不能因服务端新增文件而自动改用该地址；旧版可能需要限流重置后应用内更新，或手动安装一次新版。

无新增数据库字段、用户持久配置、迁移或凭证存储。feed 复用旧 release 公共字段，当前 v1.6.8 基线已补齐。回退使用常规 revert；如需恢复 legacy Pages，先确认 main 根目录快照已与当前正式版本同步，不能直接切回陈旧页面。保留已发布附件和用户数据。
