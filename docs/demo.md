# CampusMesh 5 分钟演示脚本

> 目标：在 5 分钟内展示“匿名进入 → 校园墙 → 二课 → 私聊 → AI”的主链路，并演示两个降级能力。
> 演示前请确认 <http://localhost:5173> 可打开：推荐直接双击一键启动脚本，或手动执行 `pnpm install && pnpm dev`。

## 一键演示（真实 API / 样例模式）

- 真实 API：双击 `一键启动演示.cmd`（等价于 `node scripts\demo\start-demo.mjs --real-api --lan`）。需先在本地 `.env` 中配置 `LLM_API_KEY`（及 `LLM_BASE_URL` / `LLM_MODEL`）；配置 `JXMEDIA_TOKEN` 后二课使用 JXMedia 真实活动。
- 样例模式：双击 `一键启动演示-样例模式.cmd`，二课使用内置样例活动，离线可用。
- 停止：双击 `停止演示.cmd`。
- 局域网：启动窗口会打印 `http://<LAN-IP>:5173/chat`；另一台电脑用该地址访问后**加入房间（不要新建房间）**。两台电脑需在同一 Wi-Fi/热点，或通过 Tailscale 等组网，并放行防火墙；跨网络/严格 NAT 需配置 TURN。
- `.env` 已被 gitignore，切勿提交 token、API Key 或密码。JXMedia token 是个人登录态，会过期，失效后需重新登录并更新 `.env` 后重启。
- 服务端会自动加载本地 `.env`（同名环境变量优先）。OpenCode Go 示例：

  ```ini
  LLM_BASE_URL=https://opencode.ai/inference/go/openai/v1
  LLM_MODEL=deepseek-v4.1-flash
  LLM_SESSION_ID=ses_campusmesh
  ```

## 0. 准备（30 秒）

- 打开两个浏览器窗口（建议 Chrome + Edge，或两个无痕窗口），都访问 <http://localhost:5173>。
- 服务端健康检查：<http://localhost:3000/api/v1/health> 返回 `{"status":"ok"}`。
- 可选：在 `.env` 中配置 `LLM_API_KEY` 与 `LLM_BASE_URL`；不配置也可演示 AI 降级。服务端启动时自动读取 `.env`，修改后需重启。

## 1. 匿名身份（20 秒）

1. 首次打开首页，页面自动生成匿名身份。
2. 刷新页面，身份仍在（localStorage）。
3. 打开 DevTools → Application → Local Storage，指出只有匿名 ID、昵称、token、过期时间，没有手机号/学号。

**讲解点**：匿名不等于不可治理；举报与审核仍基于匿名 ID 追溯。

## 2. 校园墙（60 秒）

1. 进入“校园墙”，选择标签“树洞”，发一条测试帖。
2. 点赞、发表一条评论。
3. 切换“热度”排序，展示热度变化。
4. 发一条含敏感词的帖子，展示“提示但不阻断”。

**讲解点**：分页、标签、点赞去重、评论、举报、敏感词；服务端 29 个测试覆盖。

## 3. 二课活动与总结（60 秒）

1. 进入“二课”，展示从 RSS 加载的活动列表与分类。
2. 搜索一个关键词（如“AI”）。
3. 选中活动，填写 2–3 条个人要点，点击“生成总结”。
4. 修改生成结果，点击导出 Markdown。

**降级演示**：断网或把 `ACTIVITIES_RSS_URL` 指向不可用地址，刷新页面，仍显示上次缓存活动并标注 stale。

## 4. P2P 私聊（90 秒）

1. 窗口 A：进入“私聊”，创建房间，设置口令。
2. 窗口 B：输入房间号 + 口令加入。
3. 双方互发 2–3 条消息，展示连接状态（直连/中继）。
4. 打开 DevTools → Network → WS，指出服务端只转发 SDP/ICE，消息走 DataChannel。

**讲解点**：信令与媒体分离；消息不落服务端；本地 IndexedDB 持久化。

## 5. AI 助手（60 秒）

1. 进入“AI”，选择“翻译/润色/总结”技能。
2. 输入一段文本，展示 SSE 流式输出。
3. 打开网络面板，展示 `text/event-stream` 与 delta/done 事件。

**降级演示**：移除 `LLM_API_KEY`（或清空后重启服务端），AI 返回 503，前端提示不可用并使用本地模板。

## 6. 收尾（20 秒）

- 展示 GitHub 仓库：main 合并 PR、Issue 关闭、CI `build-test` 绿色。
- 展示 `pnpm test`：80 服务端 + 27 前端；`pnpm test:cov`：88.83%。

## 常见问题

| 现象 | 处理 |
|---|---|
| 二课列表为空 | 检查服务端网络；RSS 失败时会回退缓存并标 stale |
| AI 提示不可用 | 未配置 `LLM_API_KEY`，属预期降级 |
| 私聊连不上 | 确认两个窗口都加入同一房间；公网需配置 TURN；另一台电脑需先访问启动窗口打印的局域网地址 |
| JXMedia 无数据/回退 RSS | `JXMEDIA_TOKEN` 可能已过期，重新登录获取并在 `.env` 中更新后重启 |
| 端口占用 | 修改 `.env` 中 `PORT` / `VITE_API_BASE` |
