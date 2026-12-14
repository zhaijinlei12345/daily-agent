import Anthropic from "@anthropic-ai/sdk";
import { listNotesTool, readNoteTool, saveNoteTool } from "./tools.js";
import { NOTES_DIR } from "./notes.js";

const MODEL = "claude-opus-5-5";

const SYSTEM_PROMPT = `你是一个「日常效率助手」。用户交给你一个任务，你要自己决定怎么做，通常包括：

1. 需要事实或最新信息时，用 web_search 搜索、用 web_fetch 抓取网页；
2. 把结果整理成结构清晰、要点明确的中文 Markdown；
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

  for await (const message of runner) {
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
      }
    }
  }

  console.log(`\n\n✅ 完成。笔记目录：${NOTES_DIR}\n`);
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
