/**
 * push-one.js —— 单文件推送到飞书云盘并打印可点击链接
 *
 * 用途：演示模式 / 录屏时，把本地一个 md 成稿单独推上飞书，
 *      拿到飞书文件链接，由 bot 发回聊天，云间点开即看。
 *
 * 复用 sync.js 的：刷新 user_access_token、同名先删后传（覆盖效果）、drive 上传。
 * 不动 sync.js、不动 state.json，互不干扰。
 *
 * 用法：
 *   node push-one.js "<本地文件绝对路径>" ["<飞书目标子文件夹名，默认 Claudian成稿>"]
 *
 * 输出（最后一行固定为 JSON，便于上游程序解析）：
 *   PUSH_RESULT {"ok":true,"name":"...","file_token":"...","url":"https://feishu.cn/file/..."}
 */

const fs = require("fs");
const path = require("path");

const CONFIG_PATH = path.join(__dirname, "config.json");

function readJson(p) {
  return JSON.parse(fs.readFileSync(p, "utf-8"));
}
function saveJson(p, data) {
  fs.writeFileSync(p, JSON.stringify(data, null, 2), "utf-8");
}
function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function refreshUserAccessToken(appId, appSecret, refreshToken) {
  const resp = await fetch(
    "https://open.feishu.cn/open-apis/authen/v2/oauth/token",
    {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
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
    throw new Error(`刷新 user_access_token 失败: ${JSON.stringify(data)}`);
  }
  const accessToken = data?.data?.access_token ?? data?.access_token ?? "";
  const newRefreshToken =
    data?.data?.refresh_token ?? data?.refresh_token ?? refreshToken;
  if (!accessToken) {
    throw new Error(`刷新后未获取到 access_token: ${JSON.stringify(data)}`);
  }
  return { accessToken, refreshToken: newRefreshToken };
}

async function listFolderItems(token, folderToken) {
  const url = new URL("https://open.feishu.cn/open-apis/drive/v1/files");
  url.searchParams.set("folder_token", folderToken);
  url.searchParams.set("page_size", "200");
  const resp = await fetch(url, {
    method: "GET",
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await resp.json();
  if (data.code !== 0) {
    throw new Error(`读取文件夹失败: ${JSON.stringify(data)}`);
  }
  return (data.data?.files || []).map((i) => ({
    type: i.type || "",
    name: i.name || "",
    token: i.token || "",
  }));
}

async function ensureFolder(token, parentToken, folderName) {
  const items = await listFolderItems(token, parentToken);
  const existing = items.find(
    (i) => i.type === "folder" && i.name === folderName
  );
  if (existing && existing.token) {
    console.log(`命中已有目录: ${folderName} -> ${existing.token}`);
    return existing.token;
  }
  console.log(`新建目录: ${folderName}`);
  const resp = await fetch(
    "https://open.feishu.cn/open-apis/drive/v1/files/create_folder",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json; charset=utf-8",
      },
      body: JSON.stringify({ name: folderName, folder_token: parentToken }),
    }
  );
  const data = await resp.json();
  if (data.code !== 0) {
    throw new Error(`创建文件夹失败: ${JSON.stringify(data)}`);
  }
  return data.data?.token;
}

async function deleteSameName(token, folderToken, fileName) {
  const items = await listFolderItems(token, folderToken);
  const matched = items.filter((i) => i.name === fileName && i.type === "file");
  for (const m of matched) {
    if (!m.token) continue;
    const url = new URL(
      `https://open.feishu.cn/open-apis/drive/v1/files/${m.token}`
    );
    url.searchParams.set("type", "file");
    const resp = await fetch(url, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await resp.json();
    if (data.code !== 0) {
      throw new Error(`删除旧文件失败: ${JSON.stringify(data)}`);
    }
    console.log(`已删除旧同名文件: ${m.token}`);
    await sleep(300);
  }
}

async function uploadSmallFile(token, folderToken, filePath) {
  const stat = fs.statSync(filePath);
  const fileName = path.basename(filePath);
  const form = new FormData();
  form.append("file_name", fileName);
  form.append("parent_type", "explorer");
  form.append("parent_node", folderToken);
  form.append("size", String(stat.size));
  form.append("file", new Blob([fs.readFileSync(filePath)]), fileName);
  const resp = await fetch(
    "https://open.feishu.cn/open-apis/drive/v1/files/upload_all",
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    }
  );
  const data = await resp.json();
  if (data.code !== 0) {
    throw new Error(`上传文件失败: ${JSON.stringify(data)}`);
  }
  return data.data; // { file_token }
}

async function main() {
  const filePath = process.argv[2];
  const folderName = process.argv[3] || "Claudian成稿";

  if (!filePath) {
    throw new Error('用法: node push-one.js "<文件绝对路径>" ["<飞书子文件夹名>"]');
  }
  if (!fs.existsSync(filePath)) {
    throw new Error(`文件不存在: ${filePath}`);
  }

  const config = readJson(CONFIG_PATH);
  if (!config.refreshToken) {
    throw new Error("config.json 缺 refreshToken，请先 node auth.js 授权。");
  }

  console.log("0) 刷新 user_access_token ...");
  const refreshed = await refreshUserAccessToken(
    config.appId,
    config.appSecret,
    config.refreshToken
  );
  config.userAccessToken = refreshed.accessToken;
  config.refreshToken = refreshed.refreshToken;
  saveJson(CONFIG_PATH, config);
  const token = refreshed.accessToken;
  console.log("token 刷新成功");

  console.log(`1) 确认目标目录: ${folderName} ...`);
  const folderToken = await ensureFolder(
    token,
    config.feishuRootFolderToken,
    folderName
  );

  const fileName = path.basename(filePath);
  console.log(`2) 删除同名旧文件（如有）: ${fileName} ...`);
  await deleteSameName(token, folderToken, fileName);

  console.log(`3) 上传: ${fileName} ...`);
  const result = await uploadSmallFile(token, folderToken, filePath);
  const fileToken = result?.file_token || "";
  const url = fileToken ? `https://feishu.cn/file/${fileToken}` : "";

  console.log("===== 推送完成 =====");
  console.log(
    "PUSH_RESULT " +
      JSON.stringify({ ok: true, name: fileName, file_token: fileToken, url })
  );
}

main().catch((err) => {
  console.error("PUSH_RESULT " + JSON.stringify({ ok: false, error: err.message }));
  process.exit(1);
});
