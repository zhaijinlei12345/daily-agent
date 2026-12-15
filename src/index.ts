import Anthropic from "@anthropic-ai/sdk";
import { listNotesTool, readNoteTool, saveNoteTool } from "./tools.js";
import { NOTES_DIR } from "./notes.js";

const MODEL = process.env.MODEL ?? "claude-opus-5-5";
const MAX_ITERATIONS = 20; // 防止模型无限调用工具、失控烧钱

// 按 claude-opus-5-5 价格估算（美元 / 每百万 token），换了模型需要同步改
const INPUT_PRICE_PER_MTok = 4;
const OUTPUT_PRICE_PER_MTok = 20;

const SYSTEM_PROMPT = `你是一个「日常效率助手」。用户交给你一个任务，你要自己决定怎么做，通常包括：

1. 需要事实或最新信息时，用 web_search 搜索、用 web_fetch 抓取网页；
2. 把结果整理成结构清晰、要点明确的中文 Markdown，信息来自网页时在笔记里附上来源链接；
3. 用 save_note 保存成笔记，文件名用有意义的短横线命名（如 "vue3-vs-react"）；
4. 完成后用一两句话总结：保存到了哪里、有哪些要点。

默认用中文回复。如果用户只是提问，就正常回答，不必强行保存笔记。`;

async function main() {
  const task = process.argv.slice(2).join(" ").trim();
  if (!task) {
    console.error('用法：npm run agent -- "你的任务"');
    console.error('示例：npm run agent -- "查一下 Vue3 和 React 的差异，整理成笔记"');
    process.exit(1);
  }

  const client = new Anthropic();

  console.log(`\n📋 任务：${task}\n`);

  const runner = client.beta.messages.toolRunner({
    model: MODEL,
    max_tokens: 16000,
    max_iterations: MAX_ITERATIONS,
    system: SYSTEM_PROMPT,
    tools: [
      saveNoteTool,
      readNoteTool,
      listNotesTool,
      { type: "web_search_20260318", name: "web_search" },
      { type: "web_fetch_20260318", name: "web_fetch" },
    ],
    messages: [{ role: "user", content: task }],
  });

  // 统计整个会话的 token 用量，跑完打印估算成本
  let inputTokens = 0;
  let outputTokens = 0;

  for await (const message of runner) {
    inputTokens += message.usage?.input_tokens ?? 0;
    outputTokens += message.usage?.output_tokens ?? 0;

    for (const block of message.content) {
      if (block.type === "text") {
        process.stdout.write(block.text);
      } else if (block.type === "tool_use") {
        const input = block.input as { filename?: string };
        if (block.name === "save_note") {
          console.log(`\n💾 保存笔记：${input.filename ?? ""}.md`);
        } else if (block.name === "read_note") {
          console.log(`\n📖 读取笔记：${input.filename ?? ""}`);
        } else if (block.name === "list_notes") {
          console.log(`\n📚 列出已有笔记`);
        }
      } else if (block.type === "server_tool_use") {
        if (block.name === "web_search") {
          console.log(`\n🔍 联网搜索中…`);
        } else if (block.name === "web_fetch") {
          console.log(`\n📄 抓取网页中…`);
        }
      }
    }
  }

  const costUsd =
    (inputTokens / 1_000_000) * INPUT_PRICE_PER_MTok +
    (outputTokens / 1_000_000) * OUTPUT_PRICE_PER_MTok;

  console.log(`\n\n✅ 完成。笔记目录：${NOTES_DIR}`);
  console.log(
    `   本次用量：输入 ${inputTokens} / 输出 ${outputTokens} tokens，约 $${costUsd.toFixed(4)}\n`,
  );
}

main().catch((err) => {
  if (err instanceof Anthropic.AuthenticationError) {
    console.error("\n❌ 认证失败：没有可用的 Claude 凭据。");
    console.error("   请先运行 `ant auth login` 登录，或设置 ANTHROPIC_API_KEY 环境变量。");
  } else {
    console.error("\n❌ 出错了：", err);
  }
  process.exit(1);
});
