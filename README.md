# daily-agent · 日常效率助手

一个跑在命令行的 AI 智能体：给它一句话任务，它自己决定要不要联网搜索、抓取网页，然后把结果整理成结构清晰的中文 Markdown 笔记，保存到本地 `notes/` 目录。

## 它能做什么

- 🌐 联网搜索（`web_search`）和抓取网页（`web_fetch`），由 Claude 在服务端自动完成
- 📝 把信息整理成 Markdown 笔记（`save_note` / `read_note` / `list_notes` 三个自定义工具）
- 🤖 真正的 agent 循环：模型多步推理，自动决定每一步调用哪个工具

## 快速开始

### 1. 安装依赖

```bash
npm install
```

### 2. 配置凭据（二选一）

```bash
# 方式一：浏览器登录（推荐，无需手动管理 key）
ant auth login

# 方式二：环境变量
export ANTHROPIC_API_KEY=sk-ant-...

# 方式三：.env 文件（项目已内置 dotenv 自动加载）
cp .env.example .env   # 然后把 key 填进去
```

### 3. 运行

```bash
npm run agent -- "查一下 Vue3 和 React 的差异，整理成笔记"
```

运行后，笔记会保存到 `./notes/` 目录（可用 `NOTES_DIR` 环境变量改路径）。

## 更多示例

```bash
# 研究一个主题并整理成笔记
npm run agent -- "调研 2026 年前端构建工具趋势，写一篇笔记"

# 查看已有笔记
npm run agent -- "我有哪些笔记？"

# 基于旧笔记继续整理
npm run agent -- "读一下 vue3-vs-react 这篇笔记，补充状态管理部分的对比"
```

## 项目结构

```
src/
  index.ts    # 入口：解析命令行参数、组装 agent、打印进度
  tools.ts    # 三个笔记工具（save_note / read_note / list_notes）
  notes.ts    # 笔记文件的读写和路径安全处理
```

## 工作原理（一句话版）

它用的是 Claude 的 **Tool Runner**：你只需要定义「工具有哪些 + 每个工具怎么执行」，SDK 负责「问模型 → 模型说要调工具 → 执行工具 → 把结果喂回去 → 直到模型不再调工具」的循环。代码里没有手写循环。

## 技术栈

- TypeScript + Node.js（ESM）
- `@anthropic-ai/sdk`（Tool Runner，beta）
- `zod`（工具入参校验）
- 模型：`claude-opus-5-5`

## 自定义

- 想加新工具？在 `src/tools.ts` 里用 `betaZodTool` 再定义一个，然后加进 `index.ts` 的 `tools` 数组即可。
- 想换模型？设置 `MODEL` 环境变量（默认 `claude-opus-5-5`），或改 `index.ts` 顶部。
- 笔记目录：默认 `./notes`，可用 `NOTES_DIR` 环境变量改。
- 每次运行结束会打印本次的 token 用量和估算成本（按 `claude-opus-5-5` 价格）。
