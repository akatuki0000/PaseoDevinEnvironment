import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

// JSON の設定ファイルの中身は画面へ渡さない。編集できるのは Markdown(Rules と SKILL.md)だけ。
const target = z.object({ workspace: z.string().max(200).optional() });
const item = z.object({
  key: z.string(),
  name: z.string(),
  source: z.string(),
  path: z.string(),
  detail: z.string(),
  editable: z.boolean(),
});
export const mcpRow = z.object({
  name: z.string(),
  enabled: z.boolean(),
  transport: z.string(),
  scope: z.enum(["user", "project", "local", "other"]),
  source: z.string(),
  note: z.string(),
});
export const inventory = defineRpc({
  name: "env.inventory",
  input: target,
  output: z.object({
    root: z.string(),
    cli: z.string(),
    workspaces: z.array(z.object({ id: z.string(), name: z.string() })),
    rules: z.array(item),
    skills: z.array(item),
    mcp: z.array(mcpRow),
    hooks: z.array(z.object({ file: z.string(), event: z.string(), matcher: z.string(), program: z.string() })),
    findings: z.array(z.object({ level: z.enum(["warn", "info"]), text: z.string() })),
  }),
});
export const readDoc = defineRpc({
  name: "env.read",
  input: target.extend({ key: z.string().max(1000) }),
  output: z.object({ path: z.string(), content: z.string(), hash: z.string(), editable: z.boolean() }),
});
export const saveDoc = defineRpc({
  name: "env.save",
  input: target.extend({ key: z.string().max(1000), content: z.string().max(400_000), hash: z.string().max(100) }),
  output: z.object({ hash: z.string() }),
});
export const createDoc = defineRpc({
  name: "env.create",
  input: target.extend({
    kind: z.enum(["rule", "skill"]),
    scope: z.enum(["global", "project"]),
    name: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,60}$/),
  }),
  output: z.object({ key: z.string() }),
});
export const deleteDoc = defineRpc({
  name: "env.delete",
  input: target.extend({ key: z.string().max(1000), hash: z.string().max(100) }),
  output: z.object({ done: z.boolean() }),
});
const serverName = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,60}$/);
export const mcpChange = defineRpc({
  name: "env.mcp",
  input: target.extend({
    action: z.enum(["enable", "disable", "remove", "add"]),
    name: serverName,
    scope: z.enum(["user", "project", "local"]),
    url: z.string().max(1000).optional(),
    command: z.array(z.string().max(1000)).max(30).optional(),
  }),
  output: z.object({ done: z.boolean() }),
});
export const listBackups = defineRpc({
  name: "env.backups",
  input: z.object({}),
  output: z.object({ entries: z.array(z.object({ id: z.string(), at: z.string(), path: z.string(), action: z.string() })) }),
});
export const restoreBackup = defineRpc({
  name: "env.restore",
  input: z.object({ id: z.string().regex(/^[0-9]{13}-[0-9a-f]{8}$/) }),
  output: z.object({ path: z.string() }),
});
export const sessionContext = defineRpc({
  name: "env.session",
  input: z.object({ agent: z.string().min(1).max(200) }),
  output: z.object({
    open: z.boolean().nullable(),
    rules: z.array(z.object({ name: z.string(), source: z.string(), when: z.string(), path: z.string() })),
    skills: z.array(z.object({ name: z.string(), description: z.string(), uses: z.number() })),
    mcp: z.array(z.object({ name: z.string(), state: z.string(), uses: z.number() })),
  }),
});
const action = z.enum(["check", "prepare", "apply", "cancel", "pin", "unpin", "rollback", "sync", "unregister", "unmanage"]);
export const toolList = defineRpc({
  name: "env.tools",
  input: z.object({}),
  output: z.object({
    available: z.boolean(),
    tools: z.array(
      z.object({
        id: z.string(), name: z.string(), kind: z.string(), method: z.enum(["managed", "delegated", "self"]),
        status: z.string(), current: z.string(), prepared: z.string(), candidate: z.string(), pinned: z.string(),
        lastChecked: z.string(), lastError: z.string(), source: z.string(), folder: z.string(),
        other: z.object({ generation: z.string(), version: z.string() }).nullable(),
        launchers: z.array(z.string()),
      }),
    ),
    job: z.object({ id: z.string(), action, running: z.boolean(), ok: z.boolean(), message: z.string() }).nullable(),
  }),
});
export const toolAction = defineRpc({
  name: "env.tool",
  input: z.object({ id: z.string().regex(/^[0-9a-f]{32}$/), action, current: z.string().max(200), target: z.string().max(200) }),
  output: z.object({ started: z.boolean() }),
});
export const toolAdd = defineRpc({
  name: "env.tool.add",
  input: z.object({ kind: z.enum(["cli", "mcp"]), name: serverName, path: z.string().max(1000) }),
  output: z.object({ message: z.string() }),
});
const pluginAction = z.enum(["install", "update", "remove"]);
export const pluginList = defineRpc({
  name: "env.plugins",
  input: z.object({}),
  output: z.object({ out: z.string(), job: z.object({ action: pluginAction, target: z.string(), running: z.boolean(), ok: z.boolean(), message: z.string() }).nullable() }),
});
export const pluginInfo = defineRpc({ name: "env.plugin.info", input: z.object({ name: z.string().max(200) }), output: z.object({ out: z.string() }) });
export const pluginRun = defineRpc({ name: "env.plugin", input: z.object({ action: pluginAction, target: z.string().max(1000) }), output: z.object({ started: z.boolean() }) });
