import "dotenv/config";
import Anthropic from "@anthropic-ai/sdk";
import { createInterface } from "node:readline";
import { executeNoteTool, noteTools } from "./tools.js";
import { notesDir } from "./notes.js";

// 主模型：可用 --model 参数 / MODEL 环境变量 / ANTHROPIC_MODEL 环境变量覆盖，否则用 DeepSeek v4-pro
function modelName(): string {
  return process.env.MODEL ?? process.env.ANTHROPIC_MODEL ?? "deepseek-v4-pro";
}
const MAX_ITERATIONS = 20; // 防止模型无限调工具、失控烧钱
const MAX_TOKENS = 16000;
const CONTEXT_WARN_TOKENS = Number(process.env.CONTEXT_WARN_TOKENS ?? 100_000); // 提示阈值
const COMPACT_THRESHOLD = Number(process.env.COMPACT_THRESHOLD ?? 300_000); // 自动压缩阈值（DeepSeek 1M 窗口）
// 摘要（上下文压缩）是轻量任务，用便宜的快速模型，省成本
const SUMMARIZE_MODEL =
  process.env.SUMMARIZE_MODEL ?? process.env.ANTHROPIC_DEFAULT_HAIKU_MODEL ?? "deepseek-v4-flash";

// DeepSeek 大致价格（美元 / 每百万 token），仅供参考，以官方为准
const INPUT_PRICE_PER_MTok = 0.27;
const OUTPUT_PRICE_PER_MTok = 1.1;

const SYSTEM_PROMPT = `你是一个「日常效率助手」。用户交给你一个任务，你要自己决定怎么做，通常包括：

1. 需要事实或最新信息时，用 web_search 搜索；
2. 把结果整理成结构清晰、要点明确的中文 Markdown，信息来自网页时在笔记里附上来源；
3. 用 save_note 保存成笔记，文件名用有意义的短横线命名（如 "vue3-vs-react"）；用户指定了存放文件夹时，用子目录表示（如 "1/ai趋势结论"）；
4. 完成后用一两句话总结：保存到了哪里、有哪些要点。

默认用中文回复。如果用户只是提问，就正常回答，不必强行保存笔记。`;

const tools = [
  ...noteTools,
  { type: "web_search_20250305", name: "web_search" } as const,
];

// 跑一轮：把用户消息追加进历史，循环「问模型 → 执行工具 → 喂回去」直到结束，最后打印本轮成本
async function runTurn(
  client: Anthropic,
  messages: Anthropic.MessageParam[],
  userMessage: string,
): Promise<number> {
  messages.push({ role: "user", content: userMessage });

  let inputTokens = 0;
  let outputTokens = 0;
  let lastInputTokens = 0; // 本轮最后一次请求的输入 token 数 = 当前上下文大小

  // finished = 有意结束（end_turn / refusal / max_tokens）；false 表示跑满轮次上限被迫退出
  let finished = false;
  for (let i = 0; i < MAX_ITERATIONS; i++) {
    // 流式输出：文字逐段实时打印，而不是等整轮跑完才一次性出现
    const stream = client.messages.stream({
      model: modelName(),
      max_tokens: MAX_TOKENS,
      system: SYSTEM_PROMPT,
      tools,
      messages,
    });
    stream.on("text", (delta) => process.stdout.write(delta));

    const response = await stream.finalMessage();

    inputTokens += response.usage.input_tokens;
    outputTokens += response.usage.output_tokens;
    lastInputTokens = response.usage.input_tokens;

    for (const block of response.content) {
      if (block.type === "tool_use") {
        const input = block.input as { filename?: string; old_name?: string; new_name?: string };
        if (block.name === "save_note") {
          console.log(`\n💾 保存笔记：${input.filename ?? ""}.md`);
        } else if (block.name === "read_note") {
          console.log(`\n📖 读取笔记：${input.filename ?? ""}`);
        } else if (block.name === "list_notes") {
          console.log(`\n📚 列出已有笔记`);
        } else if (block.name === "delete_note") {
          console.log(`\n🗑️ 删除笔记：${input.filename ?? ""}`);
        } else if (block.name === "rename_note") {
          console.log(`\n✏️ 重命名笔记：${input.old_name ?? ""} → ${input.new_name ?? ""}`);
        } else if (block.name === "get_now") {
          console.log(`\n🕐 获取当前时间`);
        }
      } else if (block.type === "server_tool_use") {
        console.log(`\n🔍 联网搜索中…`);
      }
    }

    if (response.stop_reason === "end_turn") {
      // 把最终回复也存进历史，这样交互模式下下一轮能引用之前的回答
      messages.push({ role: "assistant", content: response.content });
      finished = true;
      break;
    }

    // 服务端工具（web_search）达到轮次上限时，原样回传后继续
    if (response.stop_reason === "pause_turn") {
      messages.push({ role: "assistant", content: response.content });
      continue;
    }

    if (response.stop_reason === "refusal") {
      console.log("\n⚠️ 模型拒绝了本次请求。");
      finished = true;
      break;
    }

    // 输出被截断（达到 max_tokens），继续跑只会拿到残缺结果，直接结束
    if (response.stop_reason === "max_tokens") {
      console.log("\n⚠️ 输出达到上限被截断，请把任务拆小一点。");
      finished = true;
      break;
    }

    // 执行自定义工具（save_note / read_note / list_notes / delete_note / rename_note）
    const toolUses = response.content.filter(
      (b): b is Anthropic.ToolUseBlock => b.type === "tool_use",
    );

    messages.push({ role: "assistant", content: response.content });

    const toolResults: Anthropic.ToolResultBlockParam[] = [];
    for (const tool of toolUses) {
      let result: string;
      let isError = false;
      try {
        result = await executeNoteTool(tool.name, tool.input);
      } catch (err) {
        // 工具异常不崩溃整个流程，把错误喂回模型让它自己想办法
        result = `工具执行出错：${(err as Error).message}`;
        isError = true;
      }
      toolResults.push({
        type: "tool_result",
        tool_use_id: tool.id,
        content: result,
        is_error: isError,
      });
    }
    messages.push({ role: "user", content: toolResults });
  }

  if (!finished) {
    console.log("\n⚠️ 达到最大轮次上限，可能有任务没完成。");
  }

  const costUsd =
    (inputTokens / 1_000_000) * INPUT_PRICE_PER_MTok +
    (outputTokens / 1_000_000) * OUTPUT_PRICE_PER_MTok;

  console.log(
    `\n   本次用量：输入 ${inputTokens} / 输出 ${outputTokens} tokens，约 $${costUsd.toFixed(4)}\n`,
  );

  return lastInputTokens;
}

// 找到最后一个「真实用户输入」的位置（content 是字符串，而不是 tool_result 数组），
// 从这里开始保留最近一轮，更早的压缩掉。
function findLastTurnStart(messages: Anthropic.MessageParam[]): number {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role === "user" && typeof m.content === "string") {
      return i;
    }
  }
  return 0;
}

// 用模型把一段历史总结成摘要
async function summarize(client: Anthropic, msgs: Anthropic.MessageParam[]): Promise<string> {
  const response = await client.messages.create({
    model: SUMMARIZE_MODEL,
    max_tokens: 2000,
    messages: [
      ...msgs,
      {
        role: "user",
        content: "请把以上对话总结成简洁摘要，保留：用户偏好、已保存的笔记文件名、未完成的任务。",
      },
    ],
  });
  let summary = "";
  for (const block of response.content) {
    if (block.type === "text") {
      summary = block.text;
      break;
    }
  }
  return summary.trim();
}

// 压缩历史：保留最近一轮，更早的用摘要替换
async function compactHistory(client: Anthropic, messages: Anthropic.MessageParam[]): Promise<void> {
  const turnStart = findLastTurnStart(messages);
  if (turnStart <= 1) return; // 历史太短，没必要压缩

  const old = messages.slice(0, turnStart);
  const recent = messages.slice(turnStart);

  try {
    const summary = await summarize(client, old);
    messages.length = 0;
    messages.push({ role: "user", content: `【之前对话的摘要，供你参考】\n${summary}` });
    messages.push(...recent);
  } catch (err) {
    // 压缩失败就不动历史，别把整个会话搞崩
    console.log(`\n⚠️ 自动压缩失败，跳过：${(err as Error).message}`);
  }
}

// 解析命令行参数：把 --xxx 选项摘出来，剩下的拼成任务文本
function parseArgs(argv: string[]): { help: boolean; notesDir?: string; model?: string; task: string } {
  const rest: string[] = [];
  let help = false;
  let notesDir: string | undefined;
  let model: string | undefined;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      help = true;
    } else if (arg === "--notes-dir" && argv[i + 1]) {
      notesDir = argv[++i];
    } else if (arg === "--model" && argv[i + 1]) {
      model = argv[++i];
    } else {
      rest.push(arg);
    }
  }

  return { help, notesDir, model, task: rest.join(" ").trim() };
}

function printHelp(): void {
  console.log(`日常效率助手 —— 联网搜索 + Markdown 笔记

用法：
  npm run agent -- "任务"                          一次性执行任务
  npm run agent                                   交互模式（连续对话）
  npm run agent -- --notes-dir ~/我的笔记 "任务"     指定笔记目录

选项：
  --notes-dir <路径>   笔记保存目录（默认 ./notes，也可用 NOTES_DIR 环境变量）
  --model <名称>       覆盖主模型（默认 deepseek-v4-pro）
  --help, -h           显示本帮助

交互模式命令：/clear 重置对话 · /help 帮助 · exit 退出`);
}

async function main() {
  const { help, notesDir: customNotesDir, model: customModel, task } = parseArgs(process.argv.slice(2));

  if (help) {
    printHelp();
    return;
  }

  // --notes-dir 覆盖笔记根目录（notes.ts 的 notesDir() 会读到这个环境变量）
  if (customNotesDir) {
    process.env.NOTES_DIR = customNotesDir;
  }
  // --model 覆盖主模型（modelName() 会读到这个环境变量）
  if (customModel) {
    process.env.MODEL = customModel;
  }

  const client = new Anthropic();
  const messages: Anthropic.MessageParam[] = [];

  // 一次性模式：命令行带了任务，跑完退出
  if (task) {
    console.log(`\n📋 任务：${task}\n`);
    await runTurn(client, messages, task);
    return;
  }

  // 交互模式：不带参数启动，多轮连续对话（上下文保持），输入 exit 退出
  console.log(`\n🤖 日常效率助手 —— 连续多轮对话（笔记目录：${notesDir()}）\n`);
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  process.stdout.write("你> ");

  for await (const line of rl) {
    const input = line.trim();
    if (!input) {
      process.stdout.write("你> ");
      continue;
    }
    if (input === "exit" || input === "quit" || input === "退出") {
      console.log("再见 👋");
      rl.close();
      break;
    }
    if (input === "/clear") {
      messages.length = 0;
      console.log("对话已重置。");
      process.stdout.write("你> ");
      continue;
    }
    if (input === "/help") {
      console.log("命令：/clear 重置对话 · /help 帮助 · exit 退出");
      process.stdout.write("你> ");
      continue;
    }
    const lastInputTokens = await runTurn(client, messages, input);
    if (lastInputTokens > COMPACT_THRESHOLD) {
      console.log(`\n🔧 上下文已较长（约 ${lastInputTokens} tokens），自动压缩旧对话…`);
      await compactHistory(client, messages);
    } else if (lastInputTokens > CONTEXT_WARN_TOKENS) {
      console.log(`⚠️ 上下文已较长（约 ${lastInputTokens} tokens），可输入 /clear 重置对话。`);
    }
    process.stdout.write("你> ");
  }
}

main().catch((err) => {
  if (err instanceof Anthropic.AuthenticationError) {
    console.error("\n❌ 认证失败：没有可用的凭据。");
    console.error("   请设置 ANTHROPIC_BASE_URL 和 ANTHROPIC_AUTH_TOKEN（或 API key）。");
  } else if (err instanceof Anthropic.RateLimitError) {
    console.error("\n❌ 触发限流了，稍等一会儿再试。");
  } else if (err instanceof Anthropic.APIConnectionError) {
    console.error("\n❌ 网络连接失败，检查网络或代理设置。");
  } else if (err instanceof Anthropic.APIError) {
    console.error(`\n❌ 接口返回错误（HTTP ${err.status}）：${err.message}`);
  } else {
    console.error("\n❌ 出错了：", err);
  }
  process.exit(1);
});
