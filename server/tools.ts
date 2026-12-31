// Devin Tool Manager (DTM) の一覧と操作。台帳と MCP 設定は直接読み書きせず、dtm のコマンドだけを使う。
import { existsSync, statSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { hideSecrets } from "../shared/redact.ts";

export type Run = (args: string[], timeout: number) => Promise<string>;
export type Processes = (folder: string) => Promise<string[]>;
export type Action = "check" | "prepare" | "apply" | "cancel" | "pin" | "unpin" | "rollback" | "sync" | "unregister" | "unmanage";
export type ActionInput = { id: string; action: Action; current: string; target: string };
export type Job = { id: string; action: Action; running: boolean; ok: boolean; message: string };

export function dtmCommand(env: Record<string, string | undefined> = process.env): string[] | null {
  if (env.PASEO_DEVENV_DTM_CMD) {
    const parsed = JSON.parse(env.PASEO_DEVENV_DTM_CMD);
    if (Array.isArray(parsed) && parsed.length && parsed.every((x) => typeof x === "string")) return parsed;
    throw Error("PASEO_DEVENV_DTM_CMD が不正です");
  }
  const exe = env.LOCALAPPDATA && join(env.LOCALAPPDATA, "Programs", "DevinToolManager", "dtm.exe");
  return exe && existsSync(exe) ? [exe] : null;
}

const text = (v: unknown) => (typeof v === "string" ? v : "");
const clean = (v: unknown) => hideSecrets(text(v)).slice(0, 2000);
async function json(run: Run, args: string[], timeout = 60_000): Promise<any> {
  const out = await run([...args, "--json"], timeout);
  try {
    return JSON.parse(out);
  } catch {
    throw Error("DTM の応答を読めませんでした");
  }
}
// dtm 自身の更新は実行中の exe を置き換えるので扱わない。pkg: は npx や uv に任せる項目で、DTM に世代がない。
const methodOf = (t: any) => (t.name === "dtm" ? "self" : text(t.provider).startsWith("pkg:") ? "delegated" : "managed");

// keep は、書き換わる設定ファイルの控えを取る。
export function createTools(run: Run | null, processes: Processes, keep: (file: string, why: string) => Promise<void> = async () => {}) {
  let job: Job | null = null;
  let last: Awaited<ReturnType<typeof rows>> = [];
  // DTM が起動方法を書き換えた MCP。
  async function launchers(): Promise<{ installationId: string; serverName: string; configPath: string }[]> {
    const all = await json(run!, ["managed"]);
    if (!Array.isArray(all)) throw Error("DTM の応答を読めませんでした");
    return all.map((m: any) => ({ installationId: text(m.installationId), serverName: text(m.serverName), configPath: text(m.configPath) }));
  }
  async function rows() {
    const list = await json(run!, ["list"]);
    if (!Array.isArray(list)) throw Error("DTM の応答を読めませんでした");
    const managed = await launchers();
    return Promise.all(
      list.map(async (t: any) => {
        const method = methodOf(t);
        let other: { generation: string; version: string } | null = null;
        if (method === "managed") {
          const all = await json(run!, ["generations", t.id]);
          const found = (Array.isArray(all) ? all : [])
            .filter((g: any) => g.appliedAt && g.version !== t.current)
            .sort((a: any, b: any) => String(b.appliedAt).localeCompare(String(a.appliedAt)))[0];
          if (found) other = { generation: text(found.generationId), version: text(found.version) };
        }
        return {
          id: text(t.id), name: text(t.name), kind: text(t.kind), method: method as "self" | "delegated" | "managed",
          status: clean(t.status), current: text(t.current), prepared: text(t.prepared), candidate: text(t.candidate), pinned: text(t.pinned),
          lastChecked: text(t.lastChecked), lastError: clean(t.lastError), source: clean(t.provider), folder: text(t.installRoot), other,
          launchers: managed.filter((m) => m.installationId === t.id).map((m) => m.serverName),
        };
      }),
    );
  }
  function command(row: Awaited<ReturnType<typeof rows>>[number], { action, target }: ActionInput): string[] {
    const no = () => Error("この項目では実行できない操作です");
    if (action === "check") return ["check", row.id];
    if (action === "unmanage") {
      if (!row.launchers.includes(target) || !/^[^-]/.test(target)) throw no();
      return ["unmanage", target];
    }
    if (action === "unregister") {
      // 起動方法を書き換えたままの項目は、先に管理解除する。--force は使わない。
      if (row.method === "self" || row.launchers.length) throw no();
      return ["remove", row.id];
    }
    if (action === "sync") {
      if (row.method !== "delegated") throw no();
      return ["pm-sync", row.id];
    }
    if (row.method !== "managed") throw no();
    if (action === "prepare" && target && target === row.candidate && target !== row.current && !row.prepared && !row.pinned) return ["prepare", row.id];
    if (action === "apply" && row.prepared && target === row.prepared) return ["apply", row.id];
    if (action === "cancel" && row.prepared) return ["cancel", row.id];
    if (action === "pin" && !row.pinned && /^[^-]/.test(row.current)) return ["pin", row.id, row.current];
    if (action === "unpin" && row.pinned) return ["pin", row.id, "--clear"];
    if (action === "rollback" && row.other && target === row.other.generation && /^[^-]/.test(target)) return ["rollback", row.id, target];
    throw no();
  }
  async function perform(args: string[], input: ActionInput, folder: string) {
    try {
      const slow = input.action === "prepare" || input.action === "sync";
      if (input.action === "unmanage") {
        // dtm は指定がないと既定の設定ファイルしか見ないので、管理した時の場所を渡す。
        const m = (await launchers()).find((x) => x.installationId === input.id && x.serverName === input.target);
        if (!m) throw Error("管理の記録がありません");
        await keep(m.configPath, "DTM 管理解除 " + input.target);
        args = [...args, "--config", m.configPath];
      }
      const result = await json(run!, args, slow ? 900_000 : 120_000);
      let message = clean(result.ok ? result.message : result.error);
      if (!result.ok && ["apply", "rollback", "sync"].includes(input.action)) {
        const busy = await processes(folder).catch(() => []);
        if (busy.length) message += "\n使用中の可能性があるプロセス: " + busy.join(", ") + "\n会話を閉じるか解放してから、もう一度実行してください。";
      }
      job = { id: input.id, action: input.action, running: false, ok: !!result.ok, message };
    } catch (e) {
      job = { id: input.id, action: input.action, running: false, ok: false, message: clean((e as Error).message) || "DTM を実行できませんでした" };
    }
  }
  let starting = false;
  return {
    async list() {
      if (!run) return { available: false, tools: [], job: null };
      // 操作中に dtm を読むと途中の状態（「中断されました」）が見えるので、直前の一覧を返す。
      if (job?.running) return { available: true, tools: last, job };
      // 読み始める前の結果を返す。読んでいる間に終わった操作は、次の読込みで反映する。
      const seen = job;
      last = await rows();
      return { available: true, tools: last, job: seen };
    },
    /** DTM が起動方法を書き換えた MCP の名前。 */
    async launcherNames() {
      return run ? (await launchers()).map((m) => m.serverName) : [];
    },
    /** 一覧に加える。実ファイルと Devin の設定は変えない。 */
    async add({ kind, name, path }: { kind: "cli" | "mcp"; name: string; path: string }) {
      if (!run) throw Error("Devin Tool Manager がありません");
      if (starting || job?.running) throw Error("別の操作が実行中です");
      if (kind === "cli" && !(isAbsolute(path) && existsSync(path) && statSync(path).isFile())) throw Error("実行ファイルの絶対パスを指定してください");
      starting = true;
      try {
        const result = await json(run, kind === "cli" ? ["add-cli", name, path] : ["register-mcp", name]);
        if (result.ok === false) throw Error(clean(result.error));
        return { message: clean(result.message) || "登録しました" };
      } finally {
        starting = false;
      }
    },
    /** 画面が見た版と今の版が同じ時だけ始める。更新は時間がかかるので、結果は list で受け取る。 */
    async start(input: ActionInput) {
      if (!run) throw Error("Devin Tool Manager がありません");
      if (starting || job?.running) throw Error("別の操作が実行中です");
      starting = true;
      try {
        last = await rows();
        const row = last.find((t) => t.id === input.id);
        if (!row) throw Error("対象が見つかりません");
        if (row.current !== input.current) throw Error("状態が変わりました。一覧を更新してください");
        const args = command(row, input);
        job = { id: input.id, action: input.action, running: true, ok: false, message: "" };
        void perform(args, input, row.folder);
        return { started: true };
      } finally {
        starting = false;
      }
    },
  };
}
