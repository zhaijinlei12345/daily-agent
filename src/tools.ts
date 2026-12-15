import { betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { listNotes, readNote, saveNote } from "./notes.js";

export const saveNoteTool = betaZodTool({
  name: "save_note",
  description:
    "把整理好的内容保存成一篇 Markdown 笔记。当用户要求「记下来 / 整理成笔记 / 保存」时调用。",
  inputSchema: z.object({
    filename: z
      .string()
      .describe("笔记文件名，不要带路径和 .md 后缀，例如 'vue3-vs-react'"),
    content: z.string().describe("完整的 Markdown 内容"),
  }),
  run: async ({ filename, content }) => {
    const target = await saveNote(filename, content);
    return `已保存笔记：${target}`;
  },
});

export const readNoteTool = betaZodTool({
  name: "read_note",
  description:
    "读取一篇已有笔记的内容。当用户要求「查看 / 回顾 / 基于旧笔记继续整理」时调用。",
  inputSchema: z.object({
    filename: z.string().describe("笔记文件名，例如 'vue3-vs-react'"),
  }),
  run: async ({ filename }) => {
    try {
      return await readNote(filename);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        return `笔记不存在：${filename}`;
      }
      return `读取失败：${(err as Error).message}`;
    }
  },
});

export const listNotesTool = betaZodTool({
  name: "list_notes",
  description: "列出所有已保存的笔记文件名。当用户想知道「有哪些笔记」时调用。",
  inputSchema: z.object({}),
  run: async () => {
    const notes = await listNotes();
    return notes.length > 0 ? notes.join("\n") : "（还没有任何笔记）";
  },
});
