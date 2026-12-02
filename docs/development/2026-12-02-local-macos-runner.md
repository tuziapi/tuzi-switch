# LOCAL-RUNNER-1202：本机 Apple Silicon 临时执行器

用户选择 B：本机独立标准用户、临时运行，保留统一更新方案及原发布门禁。不是常驻服务，不将个人 GitHub 登录配置或长期 Token 复制到构建账户。

## 当前准备

- `tuzi-builder` 为 UID 502 标准账户，无 admin 组；初始化报告确认 ARM64、Runner 2.338.2、Node/Python/Git/Make/Apple Command Line Tools 可执行。
- 当前账户不能免密切换到构建账户；需要用户在构建账户终端启动一次 client。密码不进入脚本或聊天。
- 用户授权清理旧产物和缓存后，磁盘已超过 25 GB；启动时再次检查，不把一次测量当成构建峰值证明。
- 新增 `local_macos_preflight_only`，只在测试仓指定分支的手动事件运行，无 checkout、签名或安装包构建。
- 新增 `local_macos` 手动开关，仅 Mac ARM job 改用专用标签；默认仍使用 hosted，原验证、签名环境和组装门禁保留。测试版五平台工作流尚未接入该开关，先验证执行器通路。

## 凭证与执行约束

`scripts/local-macos-runner.py` 的 broker 在授权账户运行，Unix socket 通过内核 `getpeereid` 验证连接者 UID；client 同时验证 socket 所属和服务端 UID。注册令牌连接成功后才由 gh API 申请，仅经 socket 和配置进程的环境变量传递。共享目录不写凭证。环境变量名对照 actions/runner v2.338.2 源码确认为 `ACTIONS_RUNNER_INPUT_TOKEN`。

Runner 使用 `--ephemeral`，每次仅接一个 job。启动 hook 固定 repository/ref/SHA/run ID 和手动事件；专用 label 只是路由，不宣称安全沙箱。标准用户隔离弱于虚拟机，公开仓库的管理权限和工作流写权限仍属于信任边界。任务结束后核查执行器已注销、临时签名文件清理，不安装后台服务。

## 验证与限制

本地 actionlint、Python 语法和 Unix socket 内核 UID 读回通过；日常账户直接启动 client 被拒绝。独立 pr-break-review 已通过无签名 preflight 范围：真实 Runner env.sh 不落盘合成令牌、hook 五个字段逐一错误均拒绝；未经授权的 UID 无法触发凭证 API，SIGTERM 清理 socket。真实 GitHub runner preflight 待完成。当前没有新候选包、没有新升级验收，也没有合并/发布。

正式仓库此前的 Billing 锁定仍需单独恢复，不能由自托管方案推断解除。旧版到新版及新统一源下的真实升级仍是发布前置条件。

## 用户转回云端核查

2026-12-02 用户要求优先检查测试仓云端能否构建。已取消本机 preflight run `46804214942`，停止注册 broker；未注册任何本机 runner。测试候选 `46630027660` attempt 3 已实际取得 hosted Mac ARM runner，完成 checkout、Node/Rust 和缓存步骤，进入媒体引擎构建。正式候选 `46630021141` 同时补跑 attempt 3，按既有环境审批正常批准；应用候选 SHA 仍为 `80bc1207ffacc91e48a67e93724d8c82e16e4e80`。此时尚未完成构建、升级验收或发布，正式仓库 Billing 状态不据此认定解除。
