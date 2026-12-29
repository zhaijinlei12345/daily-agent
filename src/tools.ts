import type Anthropic from "@anthropic-ai/sdk";
import { deleteNote, listNotes, readNote, renameNote, saveNote } from "./notes.js";

// 自定义工具定义（标准格式，DeepSeek 的 Anthropic 兼容接口支持）
export const noteTools: Anthropic.Tool[] = [
  {
    name: "save_note",
    description:
      "把整理好的内容保存成一篇 Markdown 笔记。当用户要求「记下来 / 整理成笔记 / 保存」时调用。",
    input_schema: {
      type: "object",
      properties: {
        filename: {
          type: "string",
          description:
            "笔记文件名，不带 .md 后缀。若用户指定了存放文件夹，用子目录表示，例如「保存到 1 文件夹」→ '1/ai趋势结论'",
        },
        content: { type: "string", description: "完整的 Markdown 内容" },
      },
      required: ["filename", "content"],
    },
  },
  {
    name: "read_note",
    description:
      "读取一篇已有笔记的内容。当用户要求「查看 / 回顾 / 基于旧笔记继续整理」时调用。",
    input_schema: {
      type: "object",
      properties: {
        filename: { type: "string", description: "笔记文件名，例如 'vue3-vs-react'" },
      },
      required: ["filename"],
    },
  },
  {
    name: "list_notes",
    description: "列出所有已保存的笔记文件名。当用户想知道「有哪些笔记」时调用。",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "delete_note",
    description: "删除一篇笔记。当用户要求「删除 / 删掉」某篇笔记时调用。",
    input_schema: {
      type: "object",
      properties: {
        filename: {
          type: "string",
          description: "笔记文件名，例如 'vue3-vs-react' 或 '前端/vue3-vs-react'",
        },
      },
      required: ["filename"],
    },
  },
  {
    name: "rename_note",
    description: "重命名一篇笔记。当用户要求「改名 / 重命名」某篇笔记时调用。",
    input_schema: {
      type: "object",
      properties: {
        old_name: { type: "string", description: "当前文件名" },
        new_name: { type: "string", description: "新文件名（不带 .md 后缀）" },
      },
      required: ["old_name", "new_name"],
    },
  },
  {
    name: "get_now",
    description: "获取当前日期和时间。当用户问「今天几号 / 现在几点 / 今天星期几」时调用。",
    input_schema: { type: "object", properties: {} },
  },
];

// 执行自定义工具：校验入参后调用对应的笔记操作，返回给模型的结果文本
export async function executeNoteTool(name: string, input: unknown): Promise<string> {
  switch (name) {
    case "save_note": {
      const { filename, content } = input as { filename?: string; content?: string };
      if (!filename || !content) {
        return "参数缺失：save_note 需要 filename 和 content";
      }
      const target = await saveNote(filename, content);
      return `已保存笔记：${target}`;
    }
    case "read_note": {
      const { filename } = input as { filename?: string };
      if (!filename) return "参数缺失：read_note 需要 filename";
      try {
        return await readNote(filename);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === "ENOENT") {
          return `笔记不存在：${filename}`;
        }
        return `读取失败：${(err as Error).message}`;
      }
    }
    case "list_notes": {
      const notes = await listNotes();
      return notes.length > 0 ? notes.join("\n") : "（还没有任何笔记）";
    }
    case "delete_note": {
      const { filename } = input as { filename?: string };
      if (!filename) return "参数缺失：delete_note 需要 filename";
      try {
        const target = await deleteNote(filename);
        return `已删除笔记：${target}`;
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === "ENOENT") {
          return `笔记不存在：${filename}`;
        }
        return `删除失败：${(err as Error).message}`;
      }
    }
    case "rename_note": {
      const { old_name, new_name } = input as { old_name?: string; new_name?: string };
      if (!old_name || !new_name) return "参数缺失：rename_note 需要 old_name 和 new_name";
      try {
        const target = await renameNote(old_name, new_name);
        return `已重命名为：${target}`;
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === "ENOENT") {
          return `笔记不存在：${old_name}`;
        }
        return `重命名失败：${(err as Error).message}`;
      }
    }
    case "get_now": {
      return new Date().toLocaleString("zh-CN");
    }
    default:
      return `未知工具：${name}`;
  }
}
