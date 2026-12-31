import { execCommand, type PluginServerContext } from "@getpaseo/plugin/server";
import { join } from "node:path";
import { homedir } from "node:os";
import { devinCommand } from "./server/devin-command.ts";
import { createBackups } from "./server/files.ts";
import { takeInventory } from "./server/inventory.ts";
import { createDocument, deleteDocument, mcpArguments, readDocument, restore, saveDocument } from "./server/manage.ts";
import { allowedFor, mcpFiles, projectRoot } from "./server/places.ts";
import { readBytes } from "./server/files.ts";
import { createSessionReader } from "./server/session.ts";
import { createDoc, deleteDoc, inventory, listBackups, mcpChange, readDoc, restoreBackup, saveDoc, sessionContext } from "./shared/contract.ts";

type Api = Parameters<Parameters<PluginServerContext["handle"]>[1]>[1]["paseo"];

export default function contribute(server: PluginServerContext) {
  const home = () => {
    const h = process.env.PASEO_HOME;
    if (!h) throw Error("Paseo の保存先が分かりません");
    return h;
  };
  const backups = () => createBackups(join(home(), "plugin-data", "devin-environment", "backups"));
  async function workspaces(api: Api) {
    const out: { id: string; name?: string; workspaceDirectory: string; archivedAt?: string | null }[] = [];
    let cursor: string | undefined;
    for (let i = 0; i < 10; i++) {
      const page: any = await api.workspaces.list({ page: { limit: 200, cursor } });
      out.push(...page.entries);
      cursor = page.pageInfo?.nextCursor ?? undefined;
      if (!cursor) break;
    }
    return out.filter((w) => !w.archivedAt);
  }
  // 画面から受け取るのは Workspace の ID だけ。パスは daemon の台帳から引く。
  async function target(api: Api, id?: string) {
    const all = await workspaces(api);
    const found = id ? all.find((w) => w.id === id) : undefined;
    if (id && !found) throw Error("Workspace が見つかりません");
    const root = found ? projectRoot(found.workspaceDirectory) : null;
    return { all, root, cwd: found?.workspaceDirectory ?? homedir() };
  }
  async function command() {
    return devinCommand(process.env.PASEO_HOME, { provider: "devin-cli" });
  }
  async function devin(cwd: string, args: string[]) {
    const [exe, ...rest] = await command();
    // in-process を付けないと、答えるためだけに daemon が起動することがある。
    const { stdout } = await execCommand(exe, [...rest, ...args, "--process-model", "in-process"], { cwd, timeout: 30000, maxBuffer: 8 * 1024 * 1024 });
    return String(stdout);
  }
  async function list(api: Api, id?: string) {
    const t = await target(api, id);
    const found = await takeInventory((args) => devin(t.cwd, args), t.cwd, t.root, allowedFor(t.root));
    return { t, found, known: new Set([...found.rules, ...found.skills].map((i) => i.key)) };
  }

  server.handle(inventory, async ({ workspace }, { paseo }) => {
    const { t, found } = await list(paseo, workspace);
    return { root: t.root ?? "", cli: (await command()).join(" "), workspaces: t.all.map((w) => ({ id: w.id, name: w.name || w.workspaceDirectory })), ...found };
  });
  server.handle(readDoc, async ({ workspace, key }, { paseo }) => {
    const { t, known } = await list(paseo, workspace);
    return readDocument(key, known, allowedFor(t.root));
  });
  // 書込みは一つずつ。
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(run: () => Promise<T>) => {
    const next = queue.then(run, run);
    queue = next.catch(() => {});
    return next;
  };
  server.handle(saveDoc, ({ workspace, key, content, hash }, { paseo }) =>
    serial(async () => saveDocument(backups(), allowedFor((await target(paseo, workspace)).root), key, content, hash)),
  );
  server.handle(createDoc, ({ workspace, kind, scope, name }, { paseo }) =>
    serial(async () => {
      const t = await target(paseo, workspace);
      return createDocument(allowedFor(t.root), t.root, kind, scope, name);
    }),
  );
  server.handle(deleteDoc, ({ workspace, key, hash }, { paseo }) =>
    serial(async () => deleteDocument(backups(), allowedFor((await target(paseo, workspace)).root), key, hash)),
  );
  server.handle(mcpChange, (input, { paseo }) =>
    serial(async () => {
      const t = await target(paseo, input.workspace);
      if (input.scope !== "user" && !t.root) throw Error("プロジェクトを選んでください");
      const args = mcpArguments(input);
      const file = mcpFiles(t.root)[input.scope];
      const before = await readBytes(file);
      if (before) await backups().keep(file, before, "MCP " + input.action + " " + input.name);
      try {
        await devin(t.cwd, args);
      } catch {
        // CLI の出力には接続先が含まれ得るので、そのまま返さない。
        throw Error("Devin が MCP の変更に失敗しました");
      }
      return { done: true };
    }),
  );
  server.handle(listBackups, async () => ({ entries: await backups().list() }));
  server.handle(restoreBackup, ({ id }, { paseo }) =>
    serial(async () => {
      // 控えの場所が今も変更を許す範囲にあることを、どれかの Workspace で確かめる。
      const roots = [null, ...(await workspaces(paseo)).map((w) => projectRoot(w.workspaceDirectory))];
      const { entry } = await backups().get(id);
      for (const root of roots) {
        const allowed = allowedFor(root);
        const mcp = Object.values(mcpFiles(root)).filter(Boolean);
        try {
          return await restore(backups(), allowed, mcp, id);
        } catch (e) {
          if (!/変更できる場所にありません/.test((e as Error).message)) throw e;
        }
      }
      throw Error("戻し先は変更できる場所にありません: " + entry.path);
    }),
  );
  const session = createSessionReader();
  server.handle(sessionContext, ({ agent }, { paseo }) => session(paseo, agent));
  return () => {};
}
