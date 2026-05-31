# MathGPT

一个模仿九章大模型(MathGPT)界面的轻量 Web 应用，支持本地 Node.js 服务和 Cloudflare Workers 部署。项目接入 OpenAI Responses API，当前前端已支持 AI 回复中的 Markdown 和 LaTeX 公式自动渲染。

## 功能

- 登录后使用数学问答助手
- AI 回复自动渲染 Markdown
- AI 回复自动渲染 LaTeX 公式
- 支持本地运行和 Cloudflare Workers 部署

默认登录信息：

- 用户名：`114`
- 密码：`514`

## 目录结构

```text
public/      前端静态资源
src/worker.js Cloudflare Workers 入口
server.js    本地 Node.js 服务入口
```

## 本地运行

1. 复制 `.env.example` 为 `.env`
2. 填入 `OPENAI_API_KEY`
3. 运行：

```bash
node server.js
```

4. 打开 `http://localhost:3000`

可选环境变量：

```bash
OPENAI_API_KEY=...
OPENAI_BASE_URL=https://api.openai.com
OPENAI_MODEL=gpt-4.1-mini
SESSION_SECRET=your-session-secret
PORT=3000
```

## Cloudflare Workers 部署

安装并登录 Wrangler：

```bash
npm install -g wrangler
wrangler login
```

配置密钥：

```bash
wrangler secret put OPENAI_API_KEY
wrangler secret put SESSION_SECRET
```

可选变量在 `wrangler.toml` 中配置：

```toml
OPENAI_BASE_URL = "https://api.openai.com"
OPENAI_MODEL = "gpt-4.1-mini"
```

部署：

```bash
wrangler deploy
```
