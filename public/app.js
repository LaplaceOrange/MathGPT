const loginView = document.getElementById("loginView");
const appView = document.getElementById("appView");
const loginForm = document.getElementById("loginForm");
const loginError = document.getElementById("loginError");
const usernameInput = document.getElementById("usernameInput");
const passwordInput = document.getElementById("passwordInput");
const logoutBtn = document.getElementById("logoutBtn");
const promptInput = document.getElementById("promptInput");
const sendBtn = document.getElementById("sendBtn");
const clearBtn = document.getElementById("clearBtn");
const randomBtn = document.getElementById("randomBtn");
const newChatBtn = document.getElementById("newChatBtn");
const collapseBtn = document.getElementById("collapseBtn");
const historyPanel = document.querySelector(".history-panel");
const messages = document.getElementById("messages");
const thinkBtn = document.getElementById("thinkBtn");
const searchBtn = document.getElementById("searchBtn");
const chatView = document.getElementById("chatView");
const assistantView = document.getElementById("assistantView");

const randomPrompts = [
  "证明sqrt 2是无理数",
  "求解一元二次方程 x^2-5x+6=0，并说明每一步",
  "讲解勾股定理的证明思路",
  "已知等差数列首项为3，公差为4，求前20项和",
  "用初中生能懂的话解释函数单调性",
  "已知一次函数 y=2x+3，求当 x=-2 和 x=4 时的函数值",
  "解不等式 3x-7>2x+5，并在数轴上表示解集",
  "已知三角形三边长分别为 3、4、5，求它的面积并说明理由",
  "把分式 (2x^2-8)/(x^2-4) 进行化简，并说明定义域",
  "一个班有男生18人，女生22人，随机抽一人，抽到女生的概率是多少",
  "求函数 y=(x-1)^2+4 的顶点、对称轴和最小值",
  "若 2a-3b=7，且 a+b=5，求 a 和 b 的值",
  "化简并求值：当 x=3 时，2(x-1)-3(x-2)+4 的结果是多少",
  "已知圆的半径为 6，求圆的周长和面积，结果保留 pi",
  "甲乙两地相距 240 千米，一辆车以每小时 60 千米的速度行驶，需要多少小时到达",
  "求数列 2，5，8，11，... 的第 15 项，并说明求法",
  "解释为什么两个负数相乘等于正数，并举一个简单例子"
];

let busy = false;
let thinking = false;
let searchMode = false;
const mathTokenPrefix = "@@MATH_TOKEN_";
const mathTokenSuffix = "@@";
const markdown = window.markdownit({
  breaks: true,
  html: false,
  linkify: true
});

function showLogin(message = "") {
  document.body.classList.add("is-login");
  loginView.classList.remove("hidden");
  appView.classList.add("hidden");
  loginError.textContent = message;
  usernameInput.focus();
}

function showApp() {
  document.body.classList.remove("is-login");
  loginView.classList.add("hidden");
  appView.classList.remove("hidden");
  promptInput.focus();
}

async function checkSession() {
  try {
    const response = await fetch("/api/session", { cache: "no-store" });
    if (response.ok) {
      showApp();
      return;
    }
  } catch {
    // Show login below.
  }
  showLogin();
}

function resizeInput() {
  promptInput.style.height = "auto";
  promptInput.style.height = `${Math.min(promptInput.scrollHeight, 168)}px`;
}

function updateSendState() {
  sendBtn.classList.toggle("disabled", !promptInput.value.trim() || busy);
}

function setPrompt(text) {
  promptInput.value = text;
  resizeInput();
  updateSendState();
  promptInput.focus();
}

function escapeHtml(text) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function renderText(bubble, text, { markdown: useMarkdown = false, math = false } = {}) {
  clearMath(bubble);
  bubble.classList.toggle("markdown-body", useMarkdown);
  if (useMarkdown) {
    bubble.innerHTML = renderMarkdown(text);
  } else {
    bubble.innerHTML = escapeHtml(text);
  }
  if (math) {
    typesetMath(bubble);
  }
}

function renderMarkdown(text) {
  const source = String(text || "");
  const { maskedText, tokens } = maskMathSegments(source);
  const rendered = markdown.render(maskedText);
  const restored = restoreMathTokens(rendered, tokens);
  return window.DOMPurify.sanitize(restored);
}

function maskMathSegments(text) {
  const patterns = [
    /\$\$[\s\S]+?\$\$/g,
    /\\\[[\s\S]+?\\\]/g,
    /\\\([\s\S]+?\\\)/g,
    /\$(?!\s)(?:\\.|[^$\n\\])+\$(?!\w)/g
  ];
  const tokens = [];
  let maskedText = text;

  for (const pattern of patterns) {
    maskedText = maskedText.replace(pattern, (match) => {
      const token = `${mathTokenPrefix}${tokens.length}${mathTokenSuffix}`;
      tokens.push(match);
      return token;
    });
  }

  return { maskedText, tokens };
}

function restoreMathTokens(text, tokens) {
  return tokens.reduce((result, token, index) => {
    return result.replaceAll(`${mathTokenPrefix}${index}${mathTokenSuffix}`, token);
  }, text);
}

function clearMath(element) {
  if (window.MathJax?.typesetClear && element.isConnected) {
    window.MathJax.typesetClear([element]);
  }
}

function typesetMath(element) {
  const render = () => {
    if (!window.MathJax?.typesetPromise || !element.isConnected) return;
    window.MathJax.typesetPromise([element]).then(() => {
      messages.scrollTop = messages.scrollHeight;
    }).catch((error) => {
      console.error("MathJax render failed:", error);
    });
  };

  if (window.MathJax?.typesetPromise) {
    render();
    return;
  }

  window.addEventListener("load", render, { once: true });
}

function addMessage(role, text) {
  const item = document.createElement("div");
  item.className = `message ${role}`;
  item.innerHTML = `
    <div class="avatar">${role === "user" ? "付" : "M"}</div>
    <div class="bubble"></div>
  `;
  messages.appendChild(item);
  const bubble = item.querySelector(".bubble");
  renderText(bubble, text, {
    markdown: role === "assistant",
    math: role === "assistant"
  });
  messages.scrollTop = messages.scrollHeight;
  return bubble;
}

function extractReply(data) {
  if (typeof data?.reply === "string") return data.reply;
  if (typeof data?.output_text === "string") return data.output_text;
  if (Array.isArray(data?.output)) {
    return data.output
      .flatMap((item) => item.content || [])
      .map((part) => part.text || part.output_text || "")
      .filter(Boolean)
      .join("\n");
  }
  return "";
}

async function sendPrompt() {
  const prompt = promptInput.value.trim();
  if (!prompt || busy) return;

  busy = true;
  updateSendState();
  addMessage("user", prompt);
  setPrompt("");
  const replyBubble = addMessage("assistant", "正在生成...");

  try {
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        prompt,
        thinking,
        search: searchMode
      })
    });
    const data = await response.json().catch(() => ({}));
    if (response.status === 401) {
      showLogin("登录已过期，请重新登录。");
      return;
    }
    if (!response.ok) {
      throw new Error(data.error || `请求失败：${response.status}`);
    }
    renderText(replyBubble, extractReply(data) || "未返回有效内容。", {
      markdown: true,
      math: true
    });
  } catch (error) {
    renderText(replyBubble, error.message || "请求失败，请稍后再试。");
  } finally {
    busy = false;
    updateSendState();
    messages.scrollTop = messages.scrollHeight;
  }
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  loginError.textContent = "";
  const submit = loginForm.querySelector(".login-submit");
  submit.disabled = true;
  submit.textContent = "登录中...";

  try {
    const response = await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: usernameInput.value.trim(),
        password: passwordInput.value
      })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.error || "用户名或密码错误。");
    }
    passwordInput.value = "";
    showApp();
  } catch (error) {
    loginError.textContent = error.message || "登录失败。";
  } finally {
    submit.disabled = false;
    submit.textContent = "登录";
  }
});

logoutBtn.addEventListener("click", async () => {
  await fetch("/api/logout", { method: "POST" }).catch(() => {});
  clearMath(messages);
  messages.innerHTML = "";
  setPrompt("");
  showLogin();
});

promptInput.addEventListener("input", () => {
  resizeInput();
  updateSendState();
});

promptInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    sendPrompt();
  }
});

sendBtn.addEventListener("click", sendPrompt);

clearBtn.addEventListener("click", () => {
  setPrompt("");
});

randomBtn.addEventListener("click", () => {
  const prompt = randomPrompts[Math.floor(Math.random() * randomPrompts.length)];
  setPrompt(prompt);
});

newChatBtn.addEventListener("click", () => {
  clearMath(messages);
  messages.innerHTML = "";
  setPrompt("");
});

collapseBtn.addEventListener("click", () => {
  historyPanel.classList.toggle("collapsed");
});

thinkBtn.addEventListener("click", () => {
  thinking = !thinking;
  thinkBtn.classList.toggle("active", thinking);
});

searchBtn.addEventListener("click", () => {
  searchMode = !searchMode;
  searchBtn.classList.toggle("active", searchMode);
});

document.querySelectorAll(".history-item").forEach((item) => {
  item.addEventListener("click", () => {
    document.querySelectorAll(".history-item").forEach((node) => {
      node.classList.remove("active");
    });
    item.classList.add("active");
    setPrompt(item.dataset.prompt || item.textContent.trim());
  });
});

document.querySelectorAll(".nav-btn").forEach((button) => {
  button.addEventListener("click", () => {
    document.querySelectorAll(".nav-btn").forEach((node) => {
      node.classList.remove("active");
    });
    button.classList.add("active");
    const isAssistant = button.dataset.view === "assistant";
    chatView.classList.toggle("hidden", isAssistant);
    assistantView.classList.toggle("hidden", !isAssistant);
  });
});

resizeInput();
updateSendState();
checkSession();
