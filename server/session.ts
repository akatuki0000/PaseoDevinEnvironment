import { execCommand, type PluginServerContext } from "@getpaseo/plugin/server";
import { selectedChannel, type DevinChannel } from "./devin-cli.ts";
import { devinCommand } from "./devin-command.ts";
import { createContextReader } from "./devin-context.ts";
import { devinLogDirs, findLog, isAlive, isLogOwner, readLog, windowsFamily, type DevinLog } from "./devin-shells.ts";

type Api = Parameters<Parameters<PluginServerContext["handle"]>[1]>[1]["paseo"];
const slug = /^[A-Za-z0-9][A-Za-z0-9_-]{2,127}$/;

/** Paseo の会話の Devin 側の ID と、作った版。 */
export function devinSession(a: { provider: string; persistence?: { sessionId?: unknown; nativeHandle?: unknown } | null }) {
  if (!a.provider.startsWith("devin")) return null;
  const saved = String(a.persistence?.sessionId ?? "");
  if (saved.startsWith("plugin:")) {
    try {
      const data = JSON.parse(saved.slice(7)).data;
      if (slug.test(data?.sessionId)) return { id: String(data.sessionId), channel: (data.channel as DevinChannel) ?? null };
    } catch {}
    return null;
  }
  const handle = a.persistence?.nativeHandle;
  const id = typeof handle === "string" && slug.test(handle) ? handle : saved;
  return slug.test(id) ? { id, channel: null } : null;
}

// Devin が呼び出しに付ける名前から、使ったスキルと MCP を数える。
export function countUses(items: { type: string; name?: string; callId?: string }[]) {
  const calls = new Map<string, { kind: "skill" | "mcp"; name: string }>();
  for (const item of items) {
    if (item.type !== "tool_call" || !item.name) continue;
    const skill = /^Invoked skill (\S+)$/.exec(item.name);
    const mcp = /^Called \S+ from (\S.*)$/.exec(item.name);
    const key = item.callId ?? String(calls.size);
    if (skill) calls.set(key, { kind: "skill", name: skill[1].replace(/^.*:/, "") });
    else if (mcp) calls.set(key, { kind: "mcp", name: mcp[1] });
  }
  const count = (kind: "skill" | "mcp", name: string) => [...calls.values()].filter((c) => c.kind === kind && c.name === name).length;
  return count;
}

export function createSessionReader() {
  const processes = {
    dirs: process.platform === "win32" ? devinLogDirs() : [],
    alive: isAlive,
    family: windowsFamily(execCommand),
    now: Date.now,
  };
  const owned = new Map<string, { log: DevinLog; until: number }>();
  const read = createContextReader({
    async run([command, ...rest], args, cwd) {
      const { stdout } = await execCommand(command, [...rest, ...args, "--process-model", "in-process"], { cwd, timeout: 30000, maxBuffer: 8 * 1024 * 1024 });
      return String(stdout);
    },
    async log(session) {
      const known = owned.get(session);
      if (known && Date.now() < known.until && isAlive(known.log.pid)) return known.log;
      owned.delete(session);
      const log = await findLog(processes, session);
      if (!log || !isLogOwner(log, await processes.family(log.pid))) return null;
      owned.set(session, { log, until: Date.now() + 300000 });
      return log;
    },
    text: readLog,
    now: Date.now,
  });

  return async (api: Api, agent: string) => {
    const handle = api.agents.ref(agent);
    const a = (await handle.refresh())?.agent;
    const session = a && devinSession(a);
    if (!a?.cwd || !session) throw Error("Devin のセッションを特定できません");
    const command = await devinCommand(process.env.PASEO_HOME, { provider: a.provider, channel: session.channel ?? selectedChannel() });
    // 使用回数は直近 2000 件まで。
    const items: { type: string; name?: string; callId?: string }[] = [];
    let cursor: { epoch: string; seq: number } | undefined;
    for (let i = 0; i < 20; i++) {
      const page: any = await handle.timeline.refetch({ direction: cursor ? "before" : "tail", cursor, limit: 100 });
      items.push(...page.entries.map((e: any) => e.item));
      if (!page.hasOlder || !page.startCursor) break;
      cursor = page.startCursor;
    }
    const uses = countUses(items);
    const found = await read(session.id, a.cwd, command);
    return {
      open: found.open,
      rules: found.rules,
      skills: found.skills.map((s) => ({ name: s.name, description: s.description, uses: uses("skill", s.name) })).sort((x, y) => Number(y.uses > 0) - Number(x.uses > 0)),
      mcp: found.mcp.map((m) => ({ name: m.name, state: m.state, uses: uses("mcp", m.name) })),
    };
  };
}
