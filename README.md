# daily-agent · 日常效率助手

一个跑在命令行的 AI 智能体：给它一句话任务，它自己决定要不要联网搜索，然后把结果整理成结构清晰的中文 Markdown 笔记，保存到本地 `notes/` 目录。

> 本项目默认跑在 **DeepSeek 的 Anthropic 兼容接口**上（模型 `deepseek-v4-pro`），国内可直连、成本低。也可以切回真正的 Anthropic API（见文末）。

## 它能做什么

- 🔍 联网搜索（`web_search`，服务端自动执行）
- 📝 笔记管理（`save_note` / `read_note` / `list_notes` / `delete_note` / `rename_note` 五个自定义工具）
- 🤖 真正的 agent 循环：模型多步推理，自动决定每一步调用哪个工具
- 💰 每次运行结束打印 token 用量和估算成本

## 快速开始

### 1. 安装依赖

```bash
npm install
```

### 2. 配置凭据

创建 `.env` 文件（项目已内置 dotenv 自动加载）：

```bash
cp .env.example .env
```

编辑 `.env`，填入：

```
ANTHROPIC_BASE_URL=https://api.deepseek.com/anthropic
ANTHROPIC_AUTH_TOKEN=sk-你的DeepSeek密钥
```

> 如果这两个环境变量已经在你的 shell 里（比如你配过 Claude Code 走 DeepSeek），这一步可以跳过。

### 3. 运行

```bash
npm run agent -- "查一下 Vue3 和 React 的差异，整理成笔记"
npm run agent        # 不带参数 = 交互模式，连续多轮对话（exit 退出 / /clear 重置 / /help 帮助）
```

笔记会保存到 `./notes/`（可用 `NOTES_DIR` 改路径）。

## 更多示例

```bash
npm run agent -- "调研 2026 年前端构建工具趋势，写一篇笔记"
npm run agent -- "我有哪些笔记？"
npm run agent -- "读一下 vue3-vs-react 这篇笔记，补充状态管理部分的对比"
npm run agent -- "帮我看看 AI 趋势结论，保存到 前端 文件夹"
```

## 项目结构

```
src/
  index.ts    # 入口：解析参数、手动 agent 循环、打印进度与成本
  tools.ts    # 五个笔记工具的定义与执行（save / read / list / delete / rename）
  notes.ts    # 笔记文件读写 + 路径安全（防路径穿越）
```

## 工作原理

一个标准的手动 agent 循环：

1. 把任务发给模型；
2. 模型回答，或者返回「我要调工具」的请求；
3. 如果是工具请求，代码执行它（保存/读取笔记），把结果喂回去；
4. 重复 2-3，直到模型不再调工具，给出最终回答。

联网搜索用的是服务端工具（`web_search`），由 DeepSeek 在服务端自动执行、结果直接内联返回，代码不用管搜索本身。

## 技术栈

- TypeScript + Node.js（ESM）
- `@anthropic-ai/sdk`（走 DeepSeek 的 Anthropic 兼容接口）
- `dotenv`（加载 `.env`）
- 模型：`deepseek-v4-pro`（默认）

## 自定义

- 加新工具：在 `src/tools.ts` 里给 `noteTools` 加一个定义 + 在 `executeNoteTool` 里加一个分支。
- 换模型：设置 `MODEL` 环境变量。
- 笔记目录：默认 `./notes`，用 `--notes-dir` 参数或 `NOTES_DIR` 环境变量改。
- 切回真正的 Anthropic API：把 `.env` 里的 `ANTHROPIC_BASE_URL` 去掉（或改成 `https://api.anthropic.com`），`ANTHROPIC_AUTH_TOKEN` 换成你的 Anthropic key，`MODEL` 设成 `claude-opus-5-5`，并把 `index.ts` 里的 `web_search_20250305` 换成 `web_search_20260318`。
