# obsidian-to-feishu-sync

把本地 Obsidian 库**单向同步**到飞书文件库的 Node 脚本：自动建目录、上传文件、增量同步、自动刷新 token，支持 Windows 定时任务。

> 方向：Obsidian → 飞书（单向）。本地编辑，飞书云端留存/访问。

## 功能

- 自动刷新 `user_access_token`（基于 `offline_access` 的 refresh token）
- 自动识别飞书已存在目录，首次创建目录结构并上传
- 基于 `state.json` 的增量同步（未变化文件自动跳过，修改后重新上传）
- 支持黑名单（`exclude`）/ 白名单（`syncFolders`）控制同步范围
- Windows 定时任务自动执行，可选静默运行

**当前未做**：本地删除不联动删除飞书文件；大文件分片上传。

## 前置条件

- Node.js
- 一个本地 Obsidian 库
- 飞书账号 + 可访问飞书开放平台

## 一、飞书侧配置

1. 在飞书开放平台**创建自建应用**，添加「机器人」能力。
2. 配置 OAuth **重定向地址**（需与 `config.json` 的 `redirectUri` 完全一致），例如 `http://127.0.0.1:3333/callback`。
3. 开通用户身份权限（重点）：
   - `drive:drive`
   - `drive:drive:readonly`
   - `space:document:retrieve`
   - `offline_access`（关键，用于拿 refresh token 实现长期自动运行）
4. **发布版本**（权限/能力改完必须发布，否则不生效）。
5. 在飞书文件库手动建一个同步根目录（如 `Obsidian Vault Mirror`），从目录链接里取 **folder token**。

## 二、本地配置

复制模板生成自己的配置：

```bash
cp config.example.json config.json
```

填入 `config.json`：

| 字段 | 说明 |
|---|---|
| `vaultPath` | 本地 Obsidian 库绝对路径 |
| `feishuRootFolderToken` | 上一步拿到的飞书根目录 token |
| `appId` / `appSecret` | 飞书自建应用的 ID / Secret |
| `redirectUri` | 与飞书后台填写的回调地址一致 |
| `userAccessToken` / `refreshToken` | 留空，首次授权后自动写入 |
| `exclude` | 黑名单：跳过的目录/文件 |
| `maxDirectUploadMB` | 直传大小上限（MB） |

> `config.json` / `state.json` 已在 `.gitignore` 中，**不会上传，请勿提交你的真实密钥**。

## 三、首次授权

```bash
node auth.js
```

完成飞书登录授权后，`userAccessToken` 和 `refreshToken` 会自动写入 `config.json`。

## 四、同步

```bash
node sync.js
```

首次会刷新 token、识别飞书根目录、创建目录结构、上传文件。之后再跑即增量同步（未变化跳过，修改的重传）。

## 五、选择性同步

**黑名单**（默认整库同步，排除指定目录）：

```json
"exclude": [".trash", ".obsidian", "9-Attachments"]
```

**白名单**（只同步指定顶层目录，留空则关闭）：

```json
"syncFolders": ["2-SOP", "3-Workflows", "7-Resources"]
```

两者可同时使用：先用白名单决定同步哪些顶层目录，再用黑名单排除其中子目录。

## 六、Windows 定时任务

```bash
# 每天 09:00 同步一次（node 路径换成你机器上的 where node 结果）
schtasks /create /tn "ObsidianToFeishuSync" /sc daily /st 09:00 /tr "\"C:\path\to\node.exe\" \"D:\path\to\sync.js\"" /f

# 手动触发 / 查看 / 删除
schtasks /run   /tn "ObsidianToFeishuSync"
schtasks /query /tn "ObsidianToFeishuSync" /v /fo list
schtasks /delete /tn "ObsidianToFeishuSync" /f
```

静默运行：另写一个 `run_sync.vbs` 用 `WScript.Shell` 以隐藏窗口方式调 `node sync.js`，再让计划任务调 `wscript.exe` 执行该 vbs（这两个本地脚本含机器路径，未纳入仓库，按需自建）。

## 常见问题

- **`tenant_access_token` 能访问个人云盘吗**：不行，个人文件库同步用 `user_access_token`。
- **权限开了仍报错**：OAuth 授权时 `scope` 也要带上，且权限改完要重新发布应用。
- **scope 写错**：如 `drive:drive.readonly`（错）应为 `drive:drive:readonly`（对）。
- **改文件后飞书多出同名文件**：飞书上传接口默认新增，需先删旧同名文件才能覆盖。
- **何时清空 `state.json`**：要做一次全量重传时，清空为 `{}`。

## 文件说明

| 文件 | 作用 | 是否入库 |
|---|---|---|
| `auth.js` | 首次 OAuth 授权 | ✅ |
| `sync.js` | 主同步逻辑 | ✅ |
| `refresh-token.js` | 刷新 token | ✅ |
| `push-one.js` | 单文件推送 | ✅ |
| `config.example.json` | 配置模板 | ✅ |
| `config.json` | 真实配置（含密钥） | ❌ gitignore |
| `state.json` | 同步状态 | ❌ gitignore |

## License

MIT
