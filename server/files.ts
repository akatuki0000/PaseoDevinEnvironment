import { createHash, randomBytes } from "node:crypto";
import { lstat, mkdir, readFile, readdir, realpath, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join, relative, resolve, sep } from "node:path";

/** 書込みを許す場所。root そのもの(file)か、その下(dir)。 */
export type Allowed = { files: string[]; dirs: string[] };
const fold = (p: string) => (process.platform === "win32" ? p.toLowerCase() : p);
const inside = (path: string, dir: string) => {
  const r = relative(fold(dir), fold(path));
  return r !== "" && !r.startsWith(".." + sep) && r !== ".." && resolve(fold(dir), r) === fold(path);
};
// 存在しない末尾を残したまま、存在する部分のリンクを解決する。
export async function real(path: string): Promise<string> {
  try {
    return await realpath(path);
  } catch {
    const parent = dirname(path);
    return parent === path ? path : join(await real(parent), basename(path));
  }
}
/** リンクをたどった先が許可範囲の Markdown のときだけ、その実体のパスを返す。 */
export async function writable(path: string, allowed: Allowed): Promise<string | null> {
  if (path.startsWith("\\\\") || !/\.(md|mdc)$|[\\/]\.windsurfrules$/i.test(path)) return null;
  const target = await real(resolve(path));
  if (target.startsWith("\\\\") || !/\.(md|mdc)$|[\\/]\.windsurfrules$/i.test(target)) return null;
  for (const file of allowed.files) if (fold(await real(file)) === fold(target)) return target;
  for (const dir of allowed.dirs) if (inside(target, await real(dir))) return target;
  return null;
}
export const hashOf = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
export async function readBytes(path: string): Promise<Buffer | null> {
  try {
    const s = await lstat(path);
    if (s.size > 2_000_000) throw Error("ファイルが大きすぎます");
    return await readFile(path);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
}
export async function replace(path: string, bytes: Buffer) {
  await mkdir(dirname(path), { recursive: true });
  const tmp = path + "." + randomBytes(4).toString("hex") + ".tmp";
  try {
    await writeFile(tmp, bytes, { flag: "wx" });
    await rename(tmp, path);
  } finally {
    await rm(tmp, { force: true });
  }
}
/** 画面の本文は LF・BOM なし。保存時は元の改行と BOM に戻す。 */
export const toText = (bytes: Buffer) => bytes.toString("utf8").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
export function toBytes(content: string, before: Buffer | null) {
  const old = before?.toString("utf8") ?? "";
  let text = content.replace(/\r\n/g, "\n");
  if (old.includes("\r\n")) text = text.replace(/\n/g, "\r\n");
  return Buffer.from((old.startsWith("\uFEFF") ? "\uFEFF" : "") + text, "utf8");
}

export type Entry = { id: string; at: string; path: string; action: string };
export function createBackups(dir: string) {
  async function keep(path: string, bytes: Buffer, action: string) {
    const id = Date.now() + "-" + randomBytes(4).toString("hex");
    await mkdir(join(dir, id), { recursive: true });
    await writeFile(join(dir, id, "data"), bytes);
    await writeFile(join(dir, id, "meta.json"), JSON.stringify({ id, at: new Date().toISOString(), path, action }));
    return id;
  }
  async function meta(id: string): Promise<Entry> {
    return JSON.parse(await readFile(join(dir, id, "meta.json"), "utf8"));
  }
  return {
    keep,
    async list(): Promise<Entry[]> {
      const ids = await readdir(dir).catch(() => [] as string[]);
      const out: Entry[] = [];
      for (const id of ids.sort().reverse().slice(0, 50)) out.push(...(await meta(id).then((m) => [m], () => [])));
      return out;
    },
    async get(id: string) {
      return { entry: await meta(id), bytes: await readFile(join(dir, id, "data")) };
    },
  };
}
