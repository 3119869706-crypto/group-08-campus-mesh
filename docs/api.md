# 接口文档

Base URL：`/api/v1`　|　传输：JSON（`POST /ai/chat` 为 SSE 流）

> 本文件按当前实现（`apps/server/src`）逐条核对生成，接口清单、错误码与传输方式均可在代码中找到对应实现；改动接口时请同步更新本文件。

## 1. 通用约定

- 除 `POST /ai/chat` 返回 `text/event-stream` 外，其余接口请求/响应均为 `application/json`。
- 时间使用 ISO 8601 UTC 字符串（如 `2026-12-10T11:57:19.000Z`）。
- **鉴权**：当前实现不做 Bearer/JWT 校验。需要身份的写操作在**请求体**里传 `anonId`（由 `POST /auth/anonymous` 下发），服务端校验该 `anonId` 是否存在，不存在返回 `401 NOT_AUTHENTICATED`。
- **错误响应体**：`{ "code": "...", "message": "..." }`，不含 `requestId`。部分错误附带额外字段：
  - `SENSITIVE_BLOCKED` 附带 `hits`（命中的敏感词列表）；
  - `AI_RATE_LIMITED` 附带 `retryAfterMs`（建议重试等待毫秒数）。
- 未注册的路径走 Fastify 默认 404：`{ "statusCode": 404, "error": "Not Found", "message": "Route ... not found" }`。

### 错误码

下表为服务端实际会返回的错误码（HTTP 接口）。

| 错误码 | HTTP | 含义 |
|---|---|---|
| `INVALID_PARAM` | 400 | 参数格式错误（如昵称超过 32 字符） |
| `INVALID_REQUEST` | 400 | 请求体缺失或必填字段为空（总结、AI 对话） |
| `CONTENT_EMPTY` | 400 | 帖子正文为空 |
| `CONTENT_TOO_LONG` | 400 | 帖子正文超过 2000 字 |
| `INVALID_TAG` | 400 | 帖子分类不在允许列表 |
| `COMMENT_EMPTY` | 400 | 评论内容为空 |
| `COMMENT_TOO_LONG` | 400 | 评论超过 500 字 |
| `PARENT_NOT_FOUND` | 400 | 回复的目标评论不存在 |
| `REASON_EMPTY` | 400 | 举报原因为空 |
| `INVALID_ACTION` | 400 | 举报处理动作非法 |
| `NOT_AUTHENTICATED` | 401 | 缺少有效匿名身份（`anonId` 不存在） |
| `NOT_FOUND` | 404 | 资源不存在或已被隐藏 |
| `SENSITIVE_BLOCKED` | 422 | 命中敏感词，附 `hits` |
| `AI_RATE_LIMITED` | 429 | AI 对话触发限流，附 `retryAfterMs` |
| `AI_UPSTREAM_ERROR` | 500 | AI 上游异常（在 SSE 头写出之前） |
| `AI_UNAVAILABLE` | 503 | 未配置 LLM 密钥，AI 不可用 |
| `AI_TIMEOUT` | 503 | AI 上游超时（在 SSE 头写出之前） |
| `ACTIVITIES_UNAVAILABLE` | 503 | 二课数据源抓取失败，请稍后重试 |

> SSE 中的错误不走 HTTP 状态码，而是以 `data: {"type":"error","code":"AI_TIMEOUT|AI_UPSTREAM_ERROR","message":"..."}` 事件下发，连接保持可用。

## 2. REST 接口

| 方法 | 路径 | 说明 | 需 `anonId` |
|---|---|---|---|
| POST | `/auth/anonymous` | 创建匿名身份，返回 `anonId` / `nickname` / `token` / `expiresIn` | 否 |
| GET | `/health` | 健康检查，返回 `status` / `time` | 否 |
| POST | `/wall/posts` | 发布帖子（`tag`、`content`、可选 `image`） | 是 |
| GET | `/wall/posts` | 帖子列表（`page`、`pageSize`、`tag`、`sort=latest\|hot`） | 否 |
| GET | `/wall/posts/{id}` | 帖子详情 | 否 |
| POST | `/wall/posts/{id}/like` | 点赞/取消点赞（同一接口幂等切换） | 是 |
| GET | `/wall/posts/{id}/comments` | 评论列表，返回 `{ items }` | 否 |
| POST | `/wall/posts/{id}/comments` | 发表评论或回复（可选 `parentId`） | 是 |
| POST | `/wall/posts/{id}/report` | 举报帖子（`reason` 必填） | 是 |
| POST | `/wall/comments/{id}/report` | 举报评论（`reason` 必填） | 是 |
| POST | `/moderation/check` | 实时敏感词检测，只检测不拦截，返回 `filtered` / `hits` | 否 |
| GET | `/reports` | 举报列表（可选 `status=open\|resolved\|dismissed`） | 否 |
| POST | `/reports/{id}/resolve` | 处理举报（`action=hide\|restore\|dismiss`，`actor` 必填） | `actor` 字段必填 |
| GET | `/audit` | 审计日志，返回 `{ items }` | 否 |
| GET | `/activities` | 二课活动列表（可选 `q` 关键词，匹配标题/描述/分类） | 否 |
| POST | `/activities/summaries` | 生成活动总结（**同步 JSON**，非 SSE） | 否 |
| POST | `/ai/chat` | AI 对话（**SSE** 流式返回） | 否（按来源 IP 限流） |
| GET | `/webrtc/ice-config` | 下发 STUN/TURN 配置，返回 `iceServers` / `turnConfigured` | 否 |

### 示例：创建匿名身份

```http
POST /api/v1/auth/anonymous
Content-Type: application/json

{ "nickname": "匿名同学#A3F" }
```

```json
{
  "anonId": "u_7f3a9c",
  "nickname": "匿名同学#A3F",
  "token": "4oQm...",
  "expiresIn": 86400
}
```

> `nickname` 可省略（服务端生成随机昵称），超过 32 字符返回 `400 INVALID_PARAM`。

### 示例：生成活动总结（同步 JSON）

```http
POST /api/v1/activities/summaries
Content-Type: application/json

{
  "title": "志愿服务",
  "meta": "2026年12月5日",
  "points": ["完成了场地布置", "协助维持了现场秩序"],
  "style": "正式",
  "target": 500
}
```

```json
{
  "summary": "2026年12月5日，我参加了「志愿服务」。\n\n在活动过程中，我完成了场地布置。\n...",
  "source": "template",
  "generatedAt": "2026-12-23T11:20:00.000Z"
}
```

字段约束：

| 字段 | 必填 | 说明 |
|---|---|---|
| `title` | 是 | 活动名称，为空返回 `400 INVALID_REQUEST` |
| `points` | 是 | 要点数组，最多 20 条，空白项会被过滤；过滤后为空返回 `400 INVALID_REQUEST` |
| `meta` | 否 | 时间/地点头信息，会拼在开头 |
| `style` | 否 | `正式`（默认）/ `朴实` / `生动`，决定收尾句 |
| `target` | 否 | 目标字数，仅接受 `500` / `800` / `1200`，其他值回退为 `800` |

响应 `Content-Type` 为 `application/json`，`source` 为 `template`（模板生成）或 `ai`（接入 LLM 后）。

## 3. WebSocket 信令

连接：`wss://<host>/ws/signal`（当前实现不校验令牌；连接建立后服务端先下发 `hello`）

消息封装：`{ "type": "...", "from": "...", "to": "...", "payload": {}, "ts": 0 }`

| 事件 | 方向 | 说明 |
|---|---|---|
| `hello` | S→C | 连接建立，返回本端 `peerId` |
| `room:create` | C→S | 创建房间 |
| `room:created` | S→C | 返回 `roomId` / `passcode` / `expiresAt` |
| `room:join` | C→S | 凭 `roomId` + `passcode` 加入房间 |
| `room:joined` | S→C | 加入成功，返回 `roomId` / `selfId` / 已在房间的 `peers` |
| `room:peer-joined` | S→C | 通知对端已加入（带 `peerId`） |
| `room:peer-left` | S→C | 通知对端离开（带 `peerId`） |
| `signal:offer` | C↔S↔C | 转发 Offer |
| `signal:answer` | C↔S↔C | 转发 Answer |
| `signal:ice` | C↔S↔C | 转发 ICE 候选 |
| `room:leave` | C→S | 主动离开（会销毁房间） |
| `room:left` | S→C | 已离开房间 |
| `error` | S→C | 错误，字段为 `code` + `message` |

WebSocket 错误码：

| 错误码 | 含义 |
|---|---|
| `ROOM_NOT_FOUND` | 房间不存在 |
| `INVALID_PASSCODE` | 房间号或口令不正确 |
| `ROOM_EXPIRED` | 房间已过期 |
| `ROOM_LOCKED` | 尝试次数过多，请 1 分钟后再试 |
| `NOT_IN_ROOM` | 请先加入房间 |
| `PEER_NOT_FOUND` | 对方不在当前房间 |
| `INVALID_MESSAGE` | 消息格式错误 |

> 信令服务只转发 SDP/ICE，不解析、不存储消息内容；私聊消息经 WebRTC DataChannel 直连传输，服务端不落库。


## 群聊/频道与个人资料增量

- `WS /ws/group`：群聊/频道服务端内存中继；`group:create` / `group:join` / `group:message` / `group:recall` 等消息。不落库、非端到端加密。
- `PUT /api/v1/profile`：使用本机 ECDSA P-256 私钥签名的资料注册/更新；`POST` 同义。
- `GET /api/v1/profile/:anonId`：仅公开模式资料可读。
- 公开模式发帖/评论需要请求头 `x-anon-token`；匿名模式保持兼容。
