# 测试计划

## 1. 目标

- 核心模块（Service / API 层）测试覆盖率 ≥40%。
- CI 在 PR 与 push 时自动执行 lint、typecheck、test、build。
- 测试断言必须校验真实行为，禁止 `expect(true).toBe(true)`。

## 2. 分层策略

| 层级 | 范围 | 工具 | 负责人 |
|---|---|---|---|
| 单元测试 | 工具函数、Service、Prompt 组装 | Vitest | 各模块作者 |
| 接口测试 | REST API、鉴权、错误码 | Vitest + Fastify `app.inject`（进程内注入，不依赖外部 HTTP 客户端） | 陈永学 |
| E2E | 发帖、私聊、总结主流程 | Playwright（可选） | 陈永学 |
| 手工测试 | 双端联调、弱网、移动端 | 清单 | 全组 |

## 3. 核心用例清单

### 匿名身份
- [ ] 首次访问生成 ID；刷新后不变
- [ ] 令牌过期返回 401
- [ ] 本地存储被清除后重新生成

### 校园墙
- [ ] 发帖成功并出现在列表
- [ ] 含 `<script>` 的内容被转义
- [ ] 重复点赞不重复计数
- [ ] 3 次举报后自动隐藏

### P2P 私聊
- [ ] 双端建连并互发消息
- [ ] 错误口令无法加入
- [ ] 断网 10 秒内重连并补发
- [ ] 服务端日志无消息明文

### AI 与总结
- [ ] 未配置 Key 时返回 503 并降级
- [ ] SSE 流式输出可中断
- [ ] 800 字总结 30 秒内完成
- [ ] 导出 Markdown 与预览一致

## 4. 覆盖率与报告

```bash
pnpm test:cov
```

报告输出到 `apps/server/coverage/`，CI 中按以下两步处理：

1. `node scripts/coverage-summary.mjs` 把 `coverage-summary.json` 渲染成表格写入 `GITHUB_STEP_SUMMARY`，在 Actions 页面直接可见；
2. `actions/upload-artifact` 上传 `apps/server/coverage/`，保留 7 天。

阈值在 `apps/server/vitest.config.ts` 中声明，低于阈值时 `vitest` 直接失败，PR 无法合并。

### 当前基线（main，2026-12-23）

| 指标 | 覆盖率 | 阈值 |
|---|---|---|
| 语句 | 89.33% | 40% |
| 分支 | 80.40% | 30% |
| 函数 | 90.58% | 40% |
| 行 | 89.33% | 40% |

服务端共 14 个测试文件、101 个用例全绿（前端 6 个文件、46 个用例）。几个关键模块的实测行覆盖率：

| 模块 | 行覆盖率 | 说明 |
|---|---|---|
| `src/config/env.ts` | 100% | 默认值、占位符密钥、非法数值回退 |
| `src/ai/rate-limit.ts` | 100% | 固定窗口限流、窗口滑动、按 key 隔离 |
| `src/activities/*` | 96.1% | RSS 解析、缓存、总结生成（含去重与非重复补足） |
| `src/store.ts` | 95.9% | 发帖、点赞、评论、举报自动隐藏、审计 |
| `src/routes/*` | 88.57% | 鉴权、错误码、幂等 |
| `src/signaling/*` | 88.05% | 房间生命周期、信令转发 |
| `src/ai/*` | 80.65% | 网关 SSE、人设、上游调用与超时 |

> 覆盖率采集范围：根 `pnpm test:cov` 仅对 `apps/server` 执行 `vitest run --coverage`；`apps/web` 目前只跑用例、不采集覆盖率，需要时另行配置 coverage provider。

### 每人有效用例要求

考核要求每人至少 5 个有效用例。用例必须断言真实行为，例如：

- 断言 HTTP 状态码与错误码字段，而不是只断言 `truthy`
- 断言副作用（计数、存储内容、审计记录），而不是只断言返回值
- 断言边界（第 N 次触发上限、窗口过期后恢复）

`expect(true).toBe(true)`、无断言的 `it()`、只断言「不抛错」的用例不计入。

## 5. 缺陷管理

- 缺陷统一建 `[Bug]` Issue，附复现步骤、环境、截图。
- 修复 PR 关联 Issue，写 `Closes #`。
- 严重缺陷（无法启动、数据丢失、密钥泄露）立即停止合并，优先修复。
