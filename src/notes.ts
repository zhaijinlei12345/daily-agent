import { promises as fs } from "node:fs";
import path from "node:path";

// 笔记根目录：可用 NOTES_DIR 环境变量或 --notes-dir 参数覆盖
export function notesDir(): string {
  return process.env.NOTES_DIR ?? path.join(process.cwd(), "notes");
}

// 把模型/用户提供的文件名规范化：允许根目录内的子目录，但拒绝逃出根目录。
function resolveNotePath(filename: string): string {
  const withExt = filename.endsWith(".md") ? filename : `${filename}.md`;
  const target = path.resolve(notesDir(), withExt);
  const relative = path.relative(notesDir(), target);
  if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error(`非法的文件名：${filename}`);
  }
  return target;
}

export async function ensureNotesDir(): Promise<void> {
  await fs.mkdir(notesDir(), { recursive: true });
}

export async function saveNote(filename: string, content: string): Promise<string> {
  const target = resolveNotePath(filename);
  await fs.mkdir(path.dirname(target), { recursive: true }); // 自动创建子目录
  await fs.writeFile(target, content, "utf-8");
  return target;
}

export async function readNote(filename: string): Promise<string> {
  const target = resolveNotePath(filename);
  return fs.readFile(target, "utf-8");
}

export async function deleteNote(filename: string): Promise<string> {
  const target = resolveNotePath(filename);
  await fs.unlink(target);
  return target;
}

export async function renameNote(oldName: string, newName: string): Promise<string> {
  const oldTarget = resolveNotePath(oldName);
  const newTarget = resolveNotePath(newName);
  await fs.mkdir(path.dirname(newTarget), { recursive: true });
  await fs.rename(oldTarget, newTarget);
  return newTarget;
}

// 递归遍历目录，收集所有 .md 文件的相对路径（含子目录）
async function walk(dir: string, prefix = ""): Promise<string[]> {
  const results: string[] = [];
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      results.push(...(await walk(path.join(dir, entry.name), rel)));
    } else if (entry.name.endsWith(".md")) {
      results.push(rel);
    }
  }
  return results;
}

export async function listNotes(): Promise<string[]> {
  await ensureNotesDir();
  return (await walk(notesDir())).sort();
}
