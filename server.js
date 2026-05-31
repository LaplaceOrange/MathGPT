const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

const root = __dirname;
const publicRoot = path.join(root, "public");
const port = Number(process.env.PORT || 3000);
const SESSION_COOKIE = "mathgpt_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;

loadEnv(path.join(root, ".env"));

const config = {
  apiKey: process.env.OPENAI_API_KEY || process.env.API_KEY || "",
  baseUrl: (process.env.OPENAI_BASE_URL || process.env.API_BASE_URL || "https://api.openai.com").replace(/\/$/, ""),
  model: process.env.OPENAI_MODEL || process.env.API_MODEL || "gpt-4.1-mini",
  sessionSecret: process.env.SESSION_SECRET || process.env.OPENAI_API_KEY || process.env.API_KEY || "mathgpt-local-session"
};

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon"
};

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
    if (req.method === "POST" && url.pathname === "/api/login") {
      await handleLogin(req, res);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/logout") {
      sendJson(res, 200, { ok: true }, {
        "Set-Cookie": `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`
      });
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/session") {
      const ok = await isAuthenticated(req);
      sendJson(res, ok ? 200 : 401, { authenticated: ok });
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/chat") {
      if (!(await isAuthenticated(req))) {
        sendJson(res, 401, { error: "请先登录。" });
        return;
      }
      await handleChat(req, res);
      return;
    }
    if (req.method === "GET" || req.method === "HEAD") {
      await serveStatic(url.pathname, req, res);
      return;
    }
    sendJson(res, 405, { error: "Method not allowed" });
  } catch (error) {
    sendJson(res, 500, { error: error.message || "Internal server error" });
  }
});

server.listen(port, () => {
  console.log(`MathGPT page: http://localhost:${port}`);
  console.log(`OpenAI model: ${config.model}`);
});

function loadEnv(filePath) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, "utf8");
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = value;
    }
  }
}

async function handleChat(req, res) {
  if (!config.apiKey) {
    sendJson(res, 500, {
      error: "未配置 OPENAI_API_KEY，请在环境变量或 .env 中设置。"
    });
    return;
  }

  const body = await readBody(req);
  let payload;
  try {
    payload = JSON.parse(body || "{}");
  } catch {
    sendJson(res, 400, { error: "请求体不是有效 JSON。" });
    return;
  }

  const prompt = String(payload.prompt || "").trim();
  if (!prompt) {
    sendJson(res, 400, { error: "请输入问题。" });
    return;
  }

  const instructions = [
    "你是九章大模型(MathGPT)页面中的数学学习助手。",
    "优先用中文回答，步骤清晰，适合学生理解。",
    "涉及数学推导时给出关键过程，避免过度冗长。",
    "回答尽量使用规范 Markdown 排版，例如标题、列表、表格、代码块。",
    "数学公式请使用标准 LaTeX：行内公式用 \\(...\\)，独立公式用 \\[...\\]。",
    "如果题目条件不足，先指出缺失条件再说明可行思路。",
    payload.thinking ? "用户开启了深度思考，请更细致地分析关键步骤。" : "",
    payload.search ? "用户开启了联网搜索，但当前复刻版未接入搜索工具；如需实时信息请说明无法直接联网。" : ""
  ]
    .filter(Boolean)
    .join("\n");

  const response = await fetch(`${config.baseUrl}/v1/responses`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model: config.model,
      instructions,
      input: prompt
    })
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    sendJson(res, response.status, {
      error: data?.error?.message || data?.message || "OpenAI Responses API 请求失败。"
    });
    return;
  }

  sendJson(res, 200, {
    reply: extractOutputText(data),
    id: data.id,
    model: data.model || config.model
  });
}

function extractOutputText(data) {
  if (typeof data.output_text === "string") return data.output_text;
  if (!Array.isArray(data.output)) return "";
  return data.output
    .flatMap((item) => item.content || [])
    .map((part) => part.text || part.output_text || "")
    .filter(Boolean)
    .join("\n");
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 1024 * 1024) {
        reject(new Error("请求体过大。"));
        req.destroy();
      }
    });
    req.on("end", () => resolve(body));
    req.on("error", reject);
  });
}

async function serveStatic(pathname, req, res) {
  const cleanPath = decodeURIComponent(pathname.split("?")[0]);
  const target = cleanPath === "/" ? "/index.html" : cleanPath;
  const filePath = path.resolve(publicRoot, `.${target}`);

  if (!filePath.startsWith(publicRoot)) {
    sendJson(res, 403, { error: "Forbidden" });
    return;
  }

  fs.stat(filePath, (error, stat) => {
    if (error || !stat.isFile()) {
      sendJson(res, 404, { error: "Not found" });
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      "Content-Type": mimeTypes[ext] || "application/octet-stream",
      "Cache-Control": "no-store"
    });
    if (req.method === "HEAD") {
      res.end();
      return;
    }
    fs.createReadStream(filePath).pipe(res);
  });
}

async function handleLogin(req, res) {
  const body = await readBody(req);
  let payload;
  try {
    payload = JSON.parse(body || "{}");
  } catch {
    sendJson(res, 400, { error: "请求体不是有效 JSON。" });
    return;
  }

  if (String(payload.username || "") !== "114" || String(payload.password || "") !== "514") {
    sendJson(res, 401, { error: "用户名或密码错误。" });
    return;
  }

  const now = Math.floor(Date.now() / 1000);
  const token = Buffer.from(JSON.stringify({
    sub: "114",
    iat: now,
    exp: now + SESSION_TTL_SECONDS
  })).toString("base64url");
  const signature = await hmac(token);
  sendJson(res, 200, { ok: true }, {
    "Set-Cookie": `${SESSION_COOKIE}=${token}.${signature}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_SECONDS}`
  });
}

async function isAuthenticated(req) {
  const cookie = req.headers.cookie || "";
  const value = cookie
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${SESSION_COOKIE}=`))
    ?.slice(SESSION_COOKIE.length + 1);
  if (!value) return false;

  const [body, signature] = value.split(".");
  if (!body || !signature) return false;
  const expected = await hmac(body);
  if (!cryptoSafeEqual(signature, expected)) return false;

  try {
    const session = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    return session.sub === "114" && Number(session.exp || 0) > Math.floor(Date.now() / 1000);
  } catch {
    return false;
  }
}

async function hmac(message) {
  const crypto = require("node:crypto");
  return crypto.createHmac("sha256", config.sessionSecret).update(message).digest("base64url");
}

function cryptoSafeEqual(a, b) {
  const crypto = require("node:crypto");
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function sendJson(res, status, data, headers = {}) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", ...headers });
  res.end(JSON.stringify(data));
}
