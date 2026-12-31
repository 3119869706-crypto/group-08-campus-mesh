# CampusMesh

> 基于 Web 的 P2P 私密通讯与自定义 AI 聊天系统
> 匿名进入 · 私聊不落库 · AI 辅助 · 二课活动一键总结

CampusMesh 是一个面向校园场景的轻量 Web 应用：把一对一私密聊天、匿名校园墙、AI 助手、第二课堂活动查询与总结放进同一个网页。无需安装客户端，打开浏览器即可使用。

## 当前状态（2026-12-31，最终版）

| 指标 | 结果 |
|---|---|
| 服务端测试 | **190 个通过**（21 个测试文件），覆盖率 **87.96%**（分支 77.18% / 函数 93.01%） |
| 前端测试 | **137 个通过**（20 个测试文件） |
| E2E | **8 个通过**（Playwright：校园墙、二课、日程、人设/技能、双浏览器私聊、身份） |
| 质量门禁 | lint / typecheck / build / CI `build-test` / Docker build 全部通过 |
| Issue | 19 个，全部关闭 |
| 发布 | `v1.1.0`（tag `v1.1.0`，2026-12-31） |

> AI 人设库：内置 10 个人设，支持 CRUD、默认/当前切换、JSON 导入导出；AI 技能库支持自定义技能 CRUD。
> 性能基线：20 并发下 health 约 6,000 RPS（P95 6.1ms）、校园墙列表约 6,780 RPS（P95 4.9ms），详见 [docs/nfr-measurement.md](docs/nfr-measurement.md)。

## 功能特性

- **匿名校园墙**：树洞 / 求助 / 闲置 / 活动 / 感想，支持分页、标签、最新/热度排序、关键词搜索、我的帖子、收藏、点赞去重与本地持久化、评论回复/分页、时间自动刷新、举报与敏感词提示。
- **P2P 私密通讯**：房间号 + 口令建连，WebRTC DataChannel（DTLS）直传；服务端只转发 SDP/ICE 信令，不存储、不转发私聊消息。消息本地存 IndexedDB；支持 2 分钟内撤回、历史消息与重连补发。
- **群聊与频道**：Telegram 风格的多人群聊与只读公告频道，6 位群号 + 4 位口令；服务端 `/ws/group` 内存转发，不落库、非端到端加密，服务重启后清空；频道仅创建者发言，支持撤回。见 [docs/social-features.md](docs/social-features.md)。
- **个人资料与匿名切换**：本机 ECDSA P-256 密钥生成 `CM-XXXX-XXXX-XXXX` 身份特征码；公开资料/匿名模式切换与资料更新需本机私钥签名；公开模式发帖/评论要求 `x-anon-token`；他人无法用同一特征码顶替资料或公开发言。
- **AI 助手**：SSE 流式对话；内置 10 个人设与翻译/润色/总结技能；人设/技能支持 CRUD、默认/当前切换、JSON 导入导出；无 API Key 时返回 503，前端降级为模板。
- **二课工具**：抓取校园 RSS 公开活动，归一化并以 6 小时缓存；支持检索、总结生成、编辑与 Markdown 导出；源站失败返回 `stale` 旧数据。可按原站分类筛选（通知公告 / 竞赛相关 / 志愿实习 / 二课活动 / 问卷填表 / 其它分类）。可选接入赣青二课真实接口（`ACTIVITIES_SOURCE=jxmedia`，需本机配置 `JXMEDIA_TOKEN` / `JXMEDIA_SCHOOL_ID`，只映射公开活动字段并过滤学生个人信息；不可用时自动回退 RSS）。
- **我的日程**：课程表截图 OCR（逐格识别 + 手动校正）、二课活动一键加入、周视图、冲突检测与空闲时间、浏览器提醒、`.ics` 导出、AI 活动推荐与每周计划；日程保存在本机 localStorage，课表图片不落库。详见 `docs/schedule.md`。
- **匿名与隐私**：不采集手机号、学号；匿名身份可过期重置；AI Key 只在服务端环境变量中。
- **数据与交付**：Prisma 7 表（User / WallPost / Comment / Like / Report / Activity / Summary）、Docker Compose、Nginx、GitHub Actions 与 release 工作流。

## 技术栈

| 层 | 技术 |
|---|---|
| 前端 | Vue 3 · Vite · TypeScript · Vue Router |
| 服务端 | Node.js 20/22 · Fastify 5 · WebSocket |
| 通信 | WebRTC DataChannel · STUN/TURN（可选） |
| AI | OpenAI 兼容接口 · SSE 流式输出 |
| 数据 | Prisma · SQLite（开发）/ MySQL 8（部署）· IndexedDB（本地） |
| 工程 | pnpm workspace · ESLint · Vitest · GitHub Actions |

## 快速开始

### 环境要求

- Node.js >= 20
- pnpm >= 9
- （可选）Docker Desktop

### 启动

```bash
git clone https://github.com/3119869706-crypto/group-08-campus-mesh.git
cd group-08-campus-mesh
pnpm install
cp .env.example .env        # 可选：按需填写端口与 LLM 配置
pnpm dev                    # 同时启动前端与服务端
```

- 前端：<http://localhost:5173>
- 服务端：<http://localhost:3000>
- 健康检查：<http://localhost:3000/api/v1/health>

服务端启动时会自动加载本地 `.env`（同名环境变量优先，便于部署注入覆盖）；`.env` 已被 `.gitignore` 排除，切勿提交密钥。

没有 LLM Key 也能启动：私聊、校园墙、二课列表可用，AI 会明确提示不可用并降级。

### Docker

```bash
docker compose up --build
```

- 前端：<http://localhost:8080>
- 服务端：<http://localhost:3000>

详见 [docs/deployment.md](docs/deployment.md)。

### 一键演示（真实 API / 样例模式）

- 真实 API：双击 `一键启动演示.cmd`（等价于 `node scripts\demo\start-demo.mjs --real-api --lan`）。需先按 `.env.example` 配好本地 `.env` 中的 LLM 与 JXMedia 配置。
- 样例模式：双击 `一键启动演示-样例模式.cmd`，使用内置样例活动，离线可用，不依赖外部 API。
- 停止：双击 `停止演示.cmd`。
- 局域网：启动窗口会打印 `http://<LAN-IP>:5173/chat`；另一台电脑用该地址访问后**加入房间（不要新建房间）**。两台电脑需在同一 Wi-Fi/热点，或通过 Tailscale 等组网；并放行防火墙。跨网络/严格 NAT 场景需配置 TURN，否则可能无法直连。
- 密钥：`.env` 已被 gitignore，任何情况下都不要提交 token、API Key 或密码；JXMedia token 是个人登录态，会过期，失效后需重新登录并更新 `.env`。
- OpenCode Go 示例：

  ```ini
  LLM_BASE_URL=https://opencode.ai/inference/go/openai/v1
  LLM_MODEL=deepseek-v4.1-flash
  LLM_SESSION_ID=ses_campusmesh
  ```

### 常用命令

```bash
pnpm lint          # ESLint
pnpm typecheck     # tsc + vue-tsc
pnpm test          # 190 服务端 + 137 前端
pnpm test:cov      # 覆盖率（服务端 87.96%）
pnpm test:e2e      # Playwright E2E（8 个）
pnpm test:load     # NFR 负载测试（需要先启动服务端）
pnpm build         # 前后端构建
```

### 数据库

```bash
pnpm --filter @campusmesh/server db:migrate
pnpm --filter @campusmesh/server db:seed
```

开发默认 SQLite；部署通过 `DATABASE_URL` 指向 MySQL 8。详见 [docs/db.md](docs/db.md)。

## 5 分钟演示

见 [docs/demo.md](docs/demo.md)。主链路：

1. 首页自动生成/恢复匿名身份；
2. 校园墙发帖 → 点赞 → 评论；
3. 二课页加载 RSS 活动 → 生成/编辑总结；
4. 双浏览器创建房间 → 口令加入 → 互发消息；
5. AI 页选择技能 → SSE 流式返回；断开 Key 演示降级。

## 项目结构

```text
campusmesh/
├── apps/
│   ├── web/                 # Vue 3 前端
│   └── server/              # Fastify 服务端 + Prisma
├── packages/
│   └── shared/              # 前后端共享类型
├── docs/                    # 架构、接口、ADR、测试、会议
├── deploy/                  # Nginx 配置
├── Dockerfile
├── docker-compose.yml
└── .github/                 # Issue / PR 模板、CI、release
```

## 主要接口

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/v1/auth/anonymous` | 生成匿名身份 |
| GET/POST | `/api/v1/wall/posts` | 校园墙列表 / 发帖 |
| POST | `/api/v1/wall/posts/:id/like` | 点赞 |
| GET/POST | `/api/v1/wall/posts/:id/comments` | 评论 |
| POST | `/api/v1/wall/posts/:id/report` | 举报 |
| POST | `/api/v1/moderation/check` | 敏感词检测 |
| GET | `/api/v1/activities` | 二课活动列表 / 检索 |
| POST | `/api/v1/activities/summaries` | 生成活动总结 |
| POST | `/api/v1/ai/chat` | AI SSE 流式对话 |
| GET | `/api/v1/webrtc/ice-config` | ICE 配置 |
| WS | `/ws/signal` | 房间与 SDP/ICE 信令 |

详见 [docs/api.md](docs/api.md)。

## 团队与分工

| 成员 | 角色 | 主要交付 |
|---|---|---|
| 汪星同 | 组长 / 架构 / 平台 | 身份、信令、Docker/Release、报告与合并收口 |
| 黄仁才 | 前端负责人 | 应用框架、校园墙、设计系统 |
| 张米奇 | P2P / AI | WebRTC、私聊 UI、AI 网关与技能 |
| 陈永学 | 数据 / 质量 | Prisma、二课 RSS、测试与 ADR |

## 开发进度

- [x] 需求分析与 SRS V1.1
- [x] 架构与接口设计（SDS V1.0、ADR-001/002/003）
- [x] 工程脚手架与 CI（#19）
- [x] 匿名身份（#24）
- [x] 校园墙与互动（#30）
- [x] 信令 + WebRTC + 私聊 UI（#27、#33、#34）
- [x] AI 网关与技能（#31、#32）
- [x] Prisma 数据层（#35）
- [x] 二课 RSS + 总结（#36）
- [x] 完整人设/技能 CRUD、JSON 导入导出（#15）
- [x] NFR 负载基线、Docker 构建 CI、双浏览器 E2E
- [x] `v1.1.0` 发布（tag `v1.1.0`，2026-12-31）

## 文档

- [软件需求规格说明书](docs/requirements/CampusMesh-SRS.docx)
- [架构设计](docs/architecture.md)
- [接口文档](docs/api.md)
- [数据库设计](docs/db.md)
- [测试计划](docs/testing/TEST-PLAN.md)
- [NFR 性能基线](docs/nfr-measurement.md)
- [部署说明](docs/deployment.md)
- [贡献指南](CONTRIBUTING.md)
- [变更日志](CHANGELOG.md)

## 许可证

[MIT](LICENSE)
