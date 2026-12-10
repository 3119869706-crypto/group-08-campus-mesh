# CampusMesh

> 基于 Web 的 P2P 私密通讯与自定义 AI 聊天系统
> 匿名进入 · 私聊不落库 · AI 辅助 · 二课活动一键总结

CampusMesh 是一个面向校园场景的轻量 Web 应用：把一对一私密聊天、匿名校园墙、AI 助手、第二课堂活动查询与总结放进同一个网页。无需安装客户端，打开浏览器即可使用。

## 当前状态（2026-12-10）

| 指标 | 结果 |
|---|---|
| main | `663880c`（已合并 #30/#31/#32/#34/#35） |
| 已合并 PR | 13 个 |
| Issue | 19 个，18 个关闭（#15 保留到 v0.2） |
| 服务端测试 | **80 个通过**，覆盖率 **88.83%** |
| 前端测试 | **27 个通过** |
| 质量门禁 | lint / typecheck / build / CI `build-test` 全部通过 |

> 二课 RSS 与总结生成在 PR #36；合并后 main 为最终答辩版本。

## 功能特性

- **匿名校园墙**：树洞 / 求助 / 闲置 / 活动 / 感想，支持分页、标签、最新/热度排序、点赞去重、评论回复、举报与敏感词提示。
- **P2P 私密通讯**：房间号 + 口令建连，WebRTC DataChannel 直传；服务端只转发 SDP/ICE 信令，不存储、不转发私聊消息。消息本地存 IndexedDB。
- **AI 助手**：SSE 流式对话；翻译 / 润色 / 总结三类技能；人设文本、模型、温度、额外要求本地保存。无 API Key 时返回 503，前端降级为模板。
- **二课工具**：抓取校园 RSS 公开活动，归一化并以 6 小时缓存；支持检索、总结生成、编辑与 Markdown 导出；源站失败返回 `stale` 旧数据。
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

没有 LLM Key 也能启动：私聊、校园墙、二课列表可用，AI 会明确提示不可用并降级。

### Docker

```bash
docker compose up --build
```

- 前端：<http://localhost:8080>
- 服务端：<http://localhost:3000>

详见 [docs/deployment.md](docs/deployment.md)。

### 常用命令

```bash
pnpm lint          # ESLint
pnpm typecheck     # tsc + vue-tsc
pnpm test          # 80 服务端 + 27 前端
pnpm test:cov      # 覆盖率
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
- [ ] v0.2：完整人设 CRUD（#15）、NFR 压测、Docker 实机验证、E2E

## 文档

- [软件需求规格说明书](docs/requirements/CampusMesh-SRS.docx)
- [架构设计](docs/architecture.md)
- [接口文档](docs/api.md)
- [数据库设计](docs/db.md)
- [测试计划](docs/testing/TEST-PLAN.md)
- [部署说明](docs/deployment.md)
- [贡献指南](CONTRIBUTING.md)
- [变更日志](CHANGELOG.md)

## 许可证

[MIT](LICENSE)
