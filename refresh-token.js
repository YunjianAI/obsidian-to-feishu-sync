/**
 * 轻量级飞书 Token 自动刷新脚本
 *
 * 用途：定期刷新 user_access_token 和 refresh_token，防止过期
 * 调度：Windows 计划任务每 5 天运行一次
 *
 * 用法：
 *   node refresh-token.js          # 正常刷新
 *   node refresh-token.js --force  # 强制刷新（忽略时间检查）
 *   node refresh-token.js --check  # 仅检查状态，不刷新
 */

const fs = require("fs");
const path = require("path");

const CONFIG_PATH = path.join(__dirname, "config.json");
const LOG_PATH = path.join(__dirname, "refresh-log.txt");

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf-8"));
}

function saveJson(filePath, data) {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), "utf-8");
}

function log(msg) {
  const timestamp = new Date().toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" });
  const line = `[${timestamp}] ${msg}`;
  console.log(line);
  // 追加写入日志文件，保留最近 50 条
  try {
    let lines = [];
    if (fs.existsSync(LOG_PATH)) {
      lines = fs.readFileSync(LOG_PATH, "utf-8").split("\n").filter(Boolean);
    }
    lines.push(line);
    if (lines.length > 50) {
      lines = lines.slice(-50);
    }
    fs.writeFileSync(LOG_PATH, lines.join("\n") + "\n", "utf-8");
  } catch (e) {
    // 日志写入失败不影响主流程
  }
}

async function refreshUserAccessToken(appId, appSecret, refreshToken) {
  const resp = await fetch(
    "https://open.feishu.cn/open-apis/authen/v2/oauth/token",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json; charset=utf-8",
      },
      body: JSON.stringify({
        grant_type: "refresh_token",
        client_id: appId,
        client_secret: appSecret,
        refresh_token: refreshToken,
      }),
    }
  );

  const data = await resp.json();
  if (data.code !== 0) {
    throw new Error(`刷新失败 (code=${data.code}): ${data.msg || JSON.stringify(data)}`);
  }

  const accessToken =
    data?.data?.access_token ?? data?.access_token ?? "";
  const newRefreshToken =
    data?.data?.refresh_token ?? data?.refresh_token ?? refreshToken;

  if (!accessToken) {
    throw new Error(`刷新后未获取到 access_token: ${JSON.stringify(data)}`);
  }

  return { accessToken, refreshToken: newRefreshToken };
}

async function main() {
  const args = process.argv.slice(2);
  const isForce = args.includes("--force");
  const isCheck = args.includes("--check");

  const config = readJson(CONFIG_PATH);

  if (!config.refreshToken) {
    log("❌ config.json 中没有 refreshToken，请先运行 node auth.js");
    process.exit(1);
  }

  // --check 模式：仅报告状态
  if (isCheck) {
    const lastRefresh = config.lastRefreshTime || "未记录";
    log(`📋 状态检查 - 上次刷新: ${lastRefresh}`);
    log(`   refreshToken 存在: ${Boolean(config.refreshToken)}`);
    log(`   userAccessToken 存在: ${Boolean(config.userAccessToken)}`);
    return;
  }

  // 检查距离上次刷新是否太近（防止频繁刷新消耗 refresh_token）
  if (!isForce && config.lastRefreshTime) {
    const lastTime = new Date(config.lastRefreshTime).getTime();
    const now = Date.now();
    const hoursSinceLast = (now - lastTime) / (1000 * 60 * 60);
    if (hoursSinceLast < 1) {
      log(`⏭️ 跳过：距离上次刷新仅 ${hoursSinceLast.toFixed(1)} 小时，不足 1 小时`);
      return;
    }
  }

  log("🔄 开始刷新飞书 Token...");

  try {
    const result = await refreshUserAccessToken(
      config.appId,
      config.appSecret,
      config.refreshToken
    );

    config.userAccessToken = result.accessToken;
    config.refreshToken = result.refreshToken;
    config.lastRefreshTime = new Date().toISOString();
    saveJson(CONFIG_PATH, config);

    log("✅ Token 刷新成功，已写入 config.json");
  } catch (err) {
    log(`❌ 刷新失败: ${err.message}`);
    log("👉 请手动运行: node auth.js 重新授权");
    process.exit(1);
  }
}

main().catch((err) => {
  log(`❌ 脚本异常: ${err.message}`);
  process.exit(1);
});
