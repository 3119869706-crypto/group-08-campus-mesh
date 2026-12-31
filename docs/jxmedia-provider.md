# 二课真实接口适配器（可选）

## 1. 数据源选择

| `ACTIVITIES_SOURCE` | 行为 |
|---|---|
| `rss` | 使用 `ACTIVITIES_RSS_URL` 或默认公开 RSS |
| `jxmedia` | 调用赣青二课 H5 的活动列表接口；失败时回退 RSS |
| `auto` | 配置了 `JXMEDIA_TOKEN` + `JXMEDIA_SCHOOL_ID` 时优先 jxmedia，否则 RSS |

默认 `auto`：**有登录配置才用真实接口**，没有配置时保持原有 RSS 行为。

## 2. 配置

```ini
# .env.example 中有占位，不要把真实 token 提交到仓库
ACTIVITIES_SOURCE=auto
JXMEDIA_SCHOOL_ID=10414      # 江西师范大学
JXMEDIA_TOKEN=<已登录用户的 Bearer token>
```

- token 来自赣青二课 H5 登录后的浏览器本地存储 `App-Token`；它属于个人登录态，会过期。失效后请重新登录 H5，复制新的 token 到 `.env` 并重启服务端。
- 服务端只从环境变量读取 token，不写日志、不返回给前端、不写入源码包；本地 `.env` 会在服务端启动时自动加载（同名环境变量优先）。
- 也可以只在命令行临时注入，例如 PowerShell：
  ```powershell
  $env:JXMEDIA_SCHOOL_ID='10414'
  $env:JXMEDIA_TOKEN='<token>'
  pnpm dev
  ```
- 推荐只在本机演示使用；生产部署应换成学校授权的正式 API 或由管理员统一配置。

## 3. 接口与隐私边界

- 请求地址：`https://gqhw.jxmediacenter.com/prod-api/activity/activityInfo/listByMobile`
- 该接口不是公开文档 API：参数需要 AES-ECB 加密，并携带 RSA 的 `encrypt-flag` 与 `Signature`；响应可能为加密内容。
- 适配器只读取活动公开字段：活动 ID、名称、主办方、分类、起止时间、地点、活动说明、报名时间。
- **明确丢弃**：`studentName`、`studentPhone`、`studentId`、`studentName` 等学生个人信息；测试用例专门断言输出中不会出现这些字段。
- 数据源不可用（token 过期、学校配置缺失、接口变化、网络失败）时回退 RSS；RSS 也失败时返回缓存或 `503`。

## 4. 测试

```bash
pnpm test
```

`apps/server/tests/jxmedia.test.ts` 覆盖：

- 活动公开字段映射
- 学生姓名/手机号/学号过滤
- 重复活动去重
- 请求加密 Header/params 的存在性
- 缺少登录配置时报错
- `auto` 与显式 `rss` / `jxmedia` 的选择

`apps/server/tests/activities.test.ts` 覆盖 jxmedia 不可用时回退 RSS。

## 5. 演示环境

- 真实 API：双击 `一键启动演示.cmd`（等价于 `node scripts\demo\start-demo.mjs --real-api --lan`），脚本以 `ACTIVITIES_SOURCE=jxmedia` 启动服务端，并从本地 `.env` 读取 `JXMEDIA_TOKEN` / `JXMEDIA_SCHOOL_ID`；未配置 token 时自动回退 RSS。
- 样例模式：双击 `一键启动演示-样例模式.cmd`，二课使用内置样例活动，不依赖登录态。
- 也可手动启动：

```powershell
$env:ACTIVITIES_SOURCE='jxmedia'
$env:JXMEDIA_SCHOOL_ID='10414'
$env:JXMEDIA_TOKEN='<token>'
pnpm dev
```

使用真实接口时，前端活动页会显示当前学校的活动列表；总结功能通过 `deriveActivityPoints` 从活动公开说明、标题、地点、分类生成要点，不依赖任何学生个人信息。`.env` 已被 gitignore，切勿提交真实 token；token 过期后更新 `.env` 并重启即可。
