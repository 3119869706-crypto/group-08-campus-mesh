# CampusMesh NFR 性能基线（2026-12-14）

## 1. 测试目标

验证 API 在本地单机、20 并发下的吞吐与尾延迟，作为 NFR“接口响应及时、无错误”的实测依据；不替代生产环境压测。

## 2. 环境

| 项 | 配置 |
|---|---|
| 机器 | 当前开发机（Windows 11，单机 localhost） |
| 运行时 | Node.js（见 `node -v`），pnpm monorepo |
| 服务 | `apps/server/dist/index.js` 单进程，Fastify 5 |
| 网络 | localhost，无 TLS、无代理 |
| 数据 | 校园墙为内存存储（未走数据库），真实业务负载会更高 |
| 工具 | `scripts/load-test.mjs`（Node 原生 http，keep-alive） |

## 3. 结果

测试参数：并发 20，预热 2 秒，正式测量 10 秒。

| 接口 | 请求数 | RPS | 平均 | P50 | P90 | P95 | P99 | 错误 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `GET /api/v1/health` | 59,952 | 5,995.2 | 3.32 ms | 2.66 ms | 5.20 ms | 6.10 ms | 7.88 ms | 0 |
| `GET /api/v1/wall/posts?page=1&pageSize=10&sort=latest` | 67,824 | 6,782.4 | 2.94 ms | 2.56 ms | 4.40 ms | 4.88 ms | 5.63 ms | 0 |

验收线（项目自定）：20 并发下 API 无错误，P95 ≤ 200 ms。两项均满足。

## 4. 复现

```bash
pnpm build
node apps/server/dist/index.js
node scripts/load-test.mjs http://127.0.0.1:3000/api/v1/health 20 10 2
node scripts/load-test.mjs "http://127.0.0.1:3000/api/v1/wall/posts?page=1&pageSize=10&sort=latest" 20 10 2
```

## 5. 解释与边界

- 该结果证明“服务端框架与基础读接口”在当前开发机上的吞吐/尾延迟良好；不代表生产容量。
- 写接口（发帖/评论/点赞）、WebRTC 信令并发、AI 上游、真实 Prisma/MySQL 和 TLS 代理未纳入本次基线；这些列入后续压测计划。
- 校园墙当前使用内存存储，重启后数据不保留；生产部署应切换到 Prisma/MySQL（#35 已提供 schema）。
- 结果由 2026-12-14 的本机运行产生；不同机器/并发/数据量会变化。
