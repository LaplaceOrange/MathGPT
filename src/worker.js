const SESSION_COOKIE = "mathgpt_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;
const LOGIN_USER = "114";
const LOGIN_PASS = "514";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/login" && request.method === "POST") {
      return handleLogin(request, env);
    }

    if (url.pathname === "/api/logout" && request.method === "POST") {
      return json({ ok: true }, 200, {
        "Set-Cookie": `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Secure; Max-Age=0`
      });
    }

    if (url.pathname === "/api/session" && request.method === "GET") {
      const ok = await isAuthenticated(request, env);
      return json({ authenticated: ok }, ok ? 200 : 401);
    }

    if (url.pathname === "/api/chat" && request.method === "POST") {
      if (!(await isAuthenticated(request, env))) {
        return json({ error: "请先登录。" }, 401);
      }
      return handleChat(request, env);
    }

    if (url.pathname.startsWith("/api/")) {
      return json({ error: "Not found" }, 404);
    }

    return env.ASSETS.fetch(request);
  }
};

async function handleLogin(request, env) {
  let payload;
  try {
    payload = await request.json();
  } catch {
    return json({ error: "请求体不是有效 JSON。" }, 400);
  }

  if (String(payload.username || "") !== LOGIN_USER || String(payload.password || "") !== LOGIN_PASS) {
    return json({ error: "用户名或密码错误。" }, 401);
  }

  const now = Math.floor(Date.now() / 1000);
  const token = {
    sub: LOGIN_USER,
    iat: now,
    exp: now + SESSION_TTL_SECONDS
  };
  const value = await signSession(token, getSessionSecret(env));

  return json({ ok: true }, 200, {
    "Set-Cookie": `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Secure; Max-Age=${SESSION_TTL_SECONDS}`
  });
}

async function handleChat(request, env) {
  const apiKey = env.OPENAI_API_KEY || env.API_KEY || "";
  const baseUrl = stripTrailingSlash(env.OPENAI_BASE_URL || env.API_BASE_URL || "https://api.openai.com");
  const model = env.OPENAI_MODEL || env.API_MODEL || "gpt-4.1-mini";

  if (!apiKey) {
    return json({ error: "未配置 OPENAI_API_KEY 或 API_KEY。" }, 500);
  }

  let payload;
  try {
    payload = await request.json();
  } catch {
    return json({ error: "请求体不是有效 JSON。" }, 400);
  }

  const prompt = String(payload.prompt || "").trim();
  if (!prompt) {
    return json({ error: "请输入问题。" }, 400);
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

  const response = await fetch(`${baseUrl}/v1/responses`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model,
      instructions,
      input: prompt
    })
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    return json(
      { error: data?.error?.message || data?.message || "OpenAI Responses API 请求失败。" },
      response.status
    );
  }

  return json({
    reply: extractOutputText(data),
    id: data.id,
    model: data.model || model
  });
}

async function isAuthenticated(request, env) {
  const cookie = request.headers.get("Cookie") || "";
  const value = getCookie(cookie, SESSION_COOKIE);
  if (!value) return false;

  const session = await verifySession(value, getSessionSecret(env));
  if (!session || session.sub !== LOGIN_USER) return false;
  return Number(session.exp || 0) > Math.floor(Date.now() / 1000);
}

function getSessionSecret(env) {
  return env.SESSION_SECRET || env.OPENAI_API_KEY || env.API_KEY || "mathgpt-worker-session";
}

async function signSession(payload, secret) {
  const body = base64UrlEncode(JSON.stringify(payload));
  const signature = await hmac(body, secret);
  return `${body}.${signature}`;
}

async function verifySession(value, secret) {
  const [body, signature] = value.split(".");
  if (!body || !signature) return null;
  const expected = await hmac(body, secret);
  if (!safeEqual(signature, expected)) return null;
  try {
    return JSON.parse(base64UrlDecode(body));
  } catch {
    return null;
  }
}

async function hmac(message, secret) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return base64UrlEncodeBytes(new Uint8Array(signature));
}

function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i += 1) {
    result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return result === 0;
}

function getCookie(cookieHeader, name) {
  return cookieHeader
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`))
    ?.slice(name.length + 1);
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

function stripTrailingSlash(value) {
  return value.replace(/\/$/, "");
}

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...headers
    }
  });
}

function base64UrlEncode(value) {
  return base64UrlEncodeBytes(new TextEncoder().encode(value));
}

function base64UrlEncodeBytes(bytes) {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function base64UrlDecode(value) {
  const padded = value.replaceAll("-", "+").replaceAll("_", "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}
