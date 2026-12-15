import { promises as fs } from "node:fs";
import path from "node:path";

const NOTES_DIR = process.env.NOTES_DIR ?? path.join(process.cwd(), "notes");

// 把模型/用户提供的文件名规范化，并限制在笔记目录内，防止路径穿越。
function resolveNotePath(filename: string): string {
  const base = path.basename(filename); // 去掉任何目录部分
  if (!base || base === "." || base === "..") {
    throw new Error(`非法的文件名：${filename}`);
  }
  const withExt = base.endsWith(".md") ? base : `${base}.md`;
  const target = path.resolve(NOTES_DIR, withExt);
  const relative = path.relative(NOTES_DIR, target);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`非法的文件名：${filename}`);
  }
  return target;
}

export async function ensureNotesDir(): Promise<void> {
  await fs.mkdir(NOTES_DIR, { recursive: true });
}

export async function saveNote(filename: string, content: string): Promise<string> {
  await ensureNotesDir();
  const target = resolveNotePath(filename);
  await fs.writeFile(target, content, "utf-8");
  return target;
}

export async function readNote(filename: string): Promise<string> {
  const target = resolveNotePath(filename);
  return fs.readFile(target, "utf-8");
}

export async function listNotes(): Promise<string[]> {
  await ensureNotesDir();
  const entries = await fs.readdir(NOTES_DIR);
  return entries.filter((f) => f.endsWith(".md")).sort();
}

export { NOTES_DIR };
