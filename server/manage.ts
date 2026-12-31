import { rm, readdir, rmdir } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { createBackups, hashOf, readBytes, replace, toBytes, toText, writable, type Allowed } from "./files.ts";
import { places } from "./places.ts";

export type Backups = ReturnType<typeof createBackups>;
async function allowedPath(key: string, allowed: Allowed) {
  const path = await writable(key, allowed);
  if (!path) throw Error("このファイルは変更できる場所にありません");
  return path;
}
export async function readDocument(key: string, known: Set<string>, allowed: Allowed) {
  const target = await writable(key, allowed);
  if (!known.has(key) && !target) throw Error("一覧にないファイルは開けません");
  if (!/\.(md|mdc)$|[\\/]\.windsurfrules$/i.test(key)) throw Error("Markdown 以外は開けません");
  const bytes = await readBytes(target ?? key);
  if (!bytes) throw Error("ファイルがありません");
  return { path: target ?? key, content: toText(bytes), hash: hashOf(bytes), editable: !!target };
}
async function current(path: string, hash: string) {
  const bytes = await readBytes(path);
  if (!bytes || hashOf(bytes) !== hash) throw Error("開いた後にファイルが変わりました。開き直してください");
  return bytes;
}
export async function saveDocument(backups: Backups, allowed: Allowed, key: string, content: string, hash: string) {
  const path = await allowedPath(key, allowed);
  const before = await current(path, hash);
  const next = toBytes(content, before);
  await backups.keep(path, before, "編集");
  await current(path, hash);
  await replace(path, next);
  return { hash: hashOf(next) };
}
export async function createDocument(allowed: Allowed, root: string | null, kind: "rule" | "skill", scope: "global" | "project", name: string) {
  const p = places();
  if (scope === "project" && !root) throw Error("プロジェクトを選んでください");
  const base = scope === "global" ? (kind === "skill" ? p.devin : join(p.home, ".devin")) : join(root!, ".devin");
  const path = kind === "skill" ? join(base, "skills", name, "SKILL.md") : join(base, "rules", name + ".md");
  const target = await allowedPath(path, allowed);
  if (await readBytes(target)) throw Error("同じ名前のファイルがあります");
  const body = kind === "skill" ? `---\nname: ${name}\ndescription: ここに、使う場面を書く\n---\n\n` : `# ${name}\n\n`;
  await replace(target, Buffer.from(body, "utf8"));
  return { key: target };
}
export async function deleteDocument(backups: Backups, allowed: Allowed, key: string, hash: string) {
  const path = await allowedPath(key, allowed);
  const before = await current(path, hash);
  if (basename(path) === "SKILL.md" && (await readdir(dirname(path))).length > 1) throw Error("このスキルには付属ファイルがあります。フォルダを確認して手作業で削除してください");
  await backups.keep(path, before, "削除");
  await rm(path);
  if (basename(path) === "SKILL.md") await rmdir(dirname(path)).catch(() => {});
  return { done: true };
}
/** 控えの内容を元の場所へ戻す。今の内容も控えに残す。 */
export async function restore(backups: Backups, allowed: Allowed, mcp: string[], id: string) {
  const { entry, bytes } = await backups.get(id);
  const path = mcp.includes(entry.path) ? entry.path : await allowedPath(entry.path, allowed);
  const before = await readBytes(path);
  if (before) await backups.keep(path, before, "復元の前");
  await replace(path, bytes);
  return { path };
}
export function mcpArguments(input: { action: "enable" | "disable" | "remove" | "add"; name: string; scope: string; url?: string; command?: string[] }) {
  const { action, name, scope } = input;
  if (action !== "add") return ["mcp", action, "-s", scope, name];
  if (input.url) {
    const url = new URL(input.url);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.search) throw Error("URL は http(s) で、ログイン情報と ? 以降を含めないでください");
    return ["mcp", "add", "-s", scope, name, "--url", input.url];
  }
  const command = (input.command ?? []).filter(Boolean);
  if (!command.length) throw Error("URL かコマンドを指定してください");
  return ["mcp", "add", "-s", scope, name, "--", ...command];
}
