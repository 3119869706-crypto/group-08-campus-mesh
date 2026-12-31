# Changelog

本文件记录 CampusMesh 的版本变更，格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循语义化版本。

> 版本口径：以 `package.json` 的 `version` 为唯一准绳，仓库 tag 与之对应。当前已发布版本为 **`1.2.0`**（tag `v1.2.0`，2026-12-31）。

## [1.2.0] - 2026-12-31

### Added

- 校园墙：关键词搜索、我的帖子、收藏与收藏筛选（本地持久化）
- 私聊：2 分钟内消息撤回，双端同步；消息信封兼容旧版纯文本
- 群聊/频道：`/groups` 页面、服务端 WebSocket 内存转发、频道仅管理员发言、群聊/频道消息撤回；不落库、非端到端加密
- 个人资料：本机 ECDSA P-256 身份密钥、`CM-XXXX-XXXX-XXXX` 特征码、公开/匿名模式切换签名、公开模式写入 token 校验、墙帖/评论身份码徽标
- 本地 `.env` 自动加载（同名环境变量优先）；OpenCode Go 兼容的 `x-opencode-session` 会话头
- `loadDotEnv`、AI 配置与 LLM 请求头的单元测试；服务端测试增至 144 个
- 项目初始化：pnpm workspace、Vue 3 前端、Node.js 服务端
- 匿名身份与本地密钥
- 信令服务：房间创建、加入、SDP/ICE 转发
- 校园墙信息流与发帖
- WebRTC 1v1 私聊与本地消息存储
- AI 网关与流式对话

### Changed

- 演示与部署文档：补充一键演示（真实 API / 样例模式）、局域网访问、`.env` 自动加载、OpenCode Go 与 JXMedia token 说明，并更正旧环境变量名
- 一键启动支持真实 API / 局域网模式；新增样例模式启动器；服务端自动加载本地 `.env`

### Fixed

- 无

### Security

- 私聊消息不落库；LLM 密钥仅服务端持有

## [1.1.0] - 2026-12-31

### Added

- 二课真实接口可选数据源（`ACTIVITIES_SOURCE=auto|rss|jxmedia`）、7 类活动筛选，以及学生个人信息过滤
- “我的日程”中心：二课活动加入日程、课程表截图 OCR + 手动校正、周视图、冲突检测与空闲时间、提醒中心、`.ics` 导出
- AI 活动推荐与每周计划，支持规则推荐兜底
- 一键演示脚本与演示活动数据

### Fixed

- 二课活动日期显示完整年份
## [1.0.0] - 2026-12-31

### Added

- AI 人设/技能库：内置 10 个人设与 3 个技能，支持 CRUD、默认/当前切换、JSON 导入导出
- 校园墙：点赞本地持久化、评论分页加载、相对时间自动刷新、组件/composable 拆分
- Playwright E2E（6 个）、NFR 负载基线（`scripts/load-test.mjs`）、GitHub Actions Docker 构建
- 二课模板总结去重修复与 API 文档校准（DEF-01~05）

### Changed

- 校园墙重构：`WallView` 拆分 composable 与 `components/wall/*` 组件
- 版本口径统一为 `1.0.0`；README / 测试计划 / 用户手册 / 阶段报告更新

### Fixed

- 模板总结重复填充（DEF-05）
- 点赞状态刷新丢失、评论分页与时间刷新问题

## [0.1.0] - 2026-12-10

### Added

- Alpha 版本：匿名身份、校园墙 MVP、1v1 私聊、AI 对话、CI 流水线

### Known Limitations

- 未实现群聊与音视频
- 二课抓取仅覆盖公开页面
- 管理端仅支持基础审核

## [0.2.0] - 计划中（未发布）

### Added

- 评论、点赞、热度排序
- 举报与内容过滤
- AI 人设与技能配置
- 二课活动抓取、总结生成与导出
- 测试覆盖率 ≥40%

## [1.0.0] - 计划中（未发布）

### Added

- 安全与性能加固
- 完整文档与答辩材料
- 已知问题清单
