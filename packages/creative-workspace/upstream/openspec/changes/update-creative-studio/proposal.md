# Change: 将现有创作界面改为作品工作室

## Why
用户认为双模式第一版仅整理导航，现有创作界面不符合专业简洁的目标。用户已查看作品工作室交互视觉稿并批准开始实施。

## What Changes
- 单行顶部、紧凑侧栏与统一创作视觉。
- 电商使用中央作品区与右侧可收起配置，任务菜单收敛导航层级。
- 项目入口和画布周边外壳使用相同视觉，同时保留原有编辑、生成、存储和后台任务。

## Impact
- Affected specs: creative-studio
- Affected code: host creative shell, embedded workspace, ecommerce presentation and sidebar hook
- 无持久化字段和迁移；本地实现与验证，未授权发布。
