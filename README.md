# opencli-plugin-douyin-pro

给 [opencli](https://github.com/jackwener/opencli) 的抖音扩展命令包：补齐官方内置 `douyin` 适配器缺失的能力——**评论读取与发布、粉丝数、点赞/关注列表、用户搜索**——覆盖抖音官方 CLI（douyin-open-cli）下线后遗留的大部分缺口。

与内置适配器共用同一套机制：驱动你**自己已登录的 Chrome**（Browser Bridge 扩展 + 本地守护进程），不模拟登录、不逆向签名协议、不读取或上传凭据。

## 安装

```sh
# 1. 安装 opencli（Node.js >= 20.18.1）
npm install -g @jackwener/opencli

# 2. 安装 Browser Bridge 扩展并登录（见 opencli 官方文档）
opencli doctor

# 3. 安装本插件
opencli plugin install github:WrBug/opencli-plugin-douyin-pro
```

## 命令

| 命令 | 说明 | 状态 |
| --- | --- | --- |
| `opencli douyin comments --video <id> --limit 20` | 查询视频评论列表（cid/昵称/内容/点赞/回复数/时间/IP） | ✅ 真机验证通过 |
| `opencli douyin comment-replies --video <id> --comment-id <cid>` | 查询一条评论的回复列表（展开回复，截获页面自身签名请求；预展开场景用 DOM 形状解析兜底，此时 cid 为空） | ✅ 真机验证通过 |
| `opencli douyin comment-post --video <id> --text '...'` | **发布评论**（浏览器 UI 自动化，真实写入） | 🧪 未真机测试 |
| `opencli douyin comment-reply --video <id> --nickname <昵称> --snippet <片段> --text '...'` | **回复指定评论**（按昵称+正文片段定位） | 🧪 未真机测试 |
| `opencli douyin follower-count` | 当前账号粉丝数/关注数/获赞总数 | ✅ 真机验证通过 |
| `opencli douyin likes --limit 20` | 自己点赞过的作品 | ✅ 端点连通（返回空与账号实际相符） |
| `opencli douyin following --limit 20` | 自己的关注列表 | ✅ 端点连通（返回空与账号实际相符） |
| `opencli douyin user-search --keyword '...'` | 按关键词搜索抖音用户 | ✅ 真机验证通过（DOM 提取） |

内置适配器已覆盖、无需本插件的能力：投稿/草稿/定时发布、作品列表与分析、视频详情、话题/位置/合集、关键词视频搜索、账号登录（`opencli douyin login`）。

## 与已下线的抖音官方 CLI（douyin-open-cli）对照

| 官方 CLI（已下线） | 本插件 / 内置适配器 |
| --- | --- |
| video publish / upload | `douyin publish` / `douyin draft`（内置，支持定时发布） |
| video list / get / text | `douyin videos` / `douyin detail` / `douyin stats`（内置） |
| search video / users | `douyin search`（内置）/ `douyin user-search`（本插件） |
| comment list / reply-list | `douyin comments` / `douyin comment-replies`（本插件） |
| comment create / reply | `douyin comment-post` / `douyin comment-reply`（本插件） |
| user profile / follower-count | `douyin profile`（内置）/ `douyin follower-count`（本插件） |
| user likes / following | `douyin likes` / `douyin following`（本插件） |
| history video / live / comment | ❌ 网页端无观看历史页面，无法恢复 |
| avatar（AI 分身全套） | ❌ App 内功能，网页端无入口，无法恢复 |

## 风险与使用须知

- 本插件通过**你自己的登录会话**操作你的账号。高频自动化操作可能触发抖音风控（评论限流、验证码、甚至账号限制），请保持人类节奏，写命令确认后再执行。
- 所有 `comment-*` 写命令**真实生效**：AI Agent 使用时必须先向用户展示目标视频、定位信息与完整文案，经确认后再调用。
- 🧪 标记的命令尚未经真机完整验证（端点/选择器基于 opencli 上游同源代码与公开网页行为推导），首次使用请以小 limit 试跑；如报 `BUTTON_NOT_FOUND`/选择器错误，欢迎提 issue 附报错信息。
- 不要把浏览器会话用于批量营销、刷量或任何违反抖音平台规则的行为。

## 开发

```sh
npm install        # 安装 @jackwener/opencli 以解析 registry/errors 导入
node --test        # 运行纯函数单元测试（参数解析、行归一化）
node --check comments.js   # 语法检查单个命令文件
```

命令实现遵循 opencli 内置适配器惯例：`cli({ site, name, access, domain, strategy, args, columns, func })`，读取走浏览器会话内的 `fetch`（Cookie 自动携带），写入走 UI 点按 + 状态校验（写接口需要 SPA 签名，刻意不走 API）。

## License

[MIT](LICENSE)
