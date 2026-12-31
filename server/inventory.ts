import { existsSync } from "node:fs";
import { basename, delimiter, isAbsolute, join } from "node:path";
import { parseRules } from "./devin-context.ts";
import { hashOf, readBytes, writable, type Allowed } from "./files.ts";
import { parseJsonc } from "./jsonc.ts";
import { hookFiles, mcpFiles, places } from "./places.ts";

export type Run = (args: string[]) => Promise<string>;
export type Item = { key: string; name: string; source: string; path: string; detail: string; editable: boolean };
export type Finding = { level: "warn" | "info"; text: string };
type Skill = { name: string; description?: string; provider?: string; base_dir?: string; warnings?: unknown[]; errors?: unknown[] };
type Server = { name: string; enabled?: boolean; transport?: string; command?: string | null; source?: string; disabled_reason?: string | null };

// CLI の表示は、ホーム配下を ~、プロジェクト配下を相対にすることがある。
export function absolute(path: string, cwd: string, home: string) {
  if (path.startsWith("~")) return join(home, path.slice(1));
  if (isAbsolute(path)) return path;
  // "proj\AGENTS.md" のように、作業フォルダ名から始まる表示もある。
  const [first, ...rest] = path.split(/[\\/]/);
  const direct = join(cwd, path);
  return !existsSync(direct) && rest.length && first === basename(cwd) ? join(cwd, ...rest) : direct;
}
function json<T>(text: string, what: string, findings: Finding[]): T[] {
  try {
    const v = JSON.parse(text.slice(text.indexOf("[")));
    if (Array.isArray(v)) return v;
  } catch {}
  findings.push({ level: "warn", text: what + " の一覧を読み取れませんでした" });
  return [];
}
function onPath(command: string, env = process.env) {
  if (isAbsolute(command)) return existsSync(command);
  const extensions = process.platform === "win32" ? ["", ".exe", ".cmd", ".bat", ".ps1"] : [""];
  return (env.PATH ?? env.Path ?? "").split(delimiter).some((d) => d && extensions.some((e) => existsSync(join(d, command + e))));
}
const scopeOf = (source: string, root: string | null): "user" | "project" | "local" | "other" => {
  const s = source.replace(/\\/g, "/").toLowerCase();
  if (s.endsWith("/appdata/roaming/devin/mcp_config.json")) return "user";
  if (root && s.endsWith(".devin/mcp_config.local.json")) return "local";
  if (root && s.endsWith(".devin/mcp_config.json")) return "project";
  return "other";
};

export async function takeInventory(run: Run, cwd: string, root: string | null, allowed: Allowed) {
  const p = places();
  const findings: Finding[] = [];
  const [ruleText, skillText, mcpText] = await Promise.all([run(["rules", "list"]), run(["skills", "list", "--json"]), run(["mcp", "list", "--json"])]);

  const rules: Item[] = [];
  const contents = new Map<string, string>();
  for (const r of parseRules(ruleText)) {
    const path = absolute(r.path, cwd, p.home);
    const bytes = await readBytes(path).catch(() => null);
    rules.push({ key: path, name: r.name, source: r.source, path, detail: r.when, editable: !!bytes && !!(await writable(path, allowed)) });
    if (bytes?.length) {
      const hash = hashOf(bytes);
      const same = contents.get(hash);
      if (same && same !== path) findings.push({ level: "warn", text: `同じ内容のルールが二重に読まれます: ${same} と ${path}` });
      contents.set(hash, path);
    }
  }
  if (!rules.length && /\S/.test(ruleText)) findings.push({ level: "info", text: "読み込まれるルールはありません" });

  const skills: Item[] = [];
  const names = new Map<string, number>();
  for (const s of json<Skill>(skillText, "Skills", findings)) {
    if (!s.base_dir) continue;
    const path = join(s.base_dir, "SKILL.md");
    skills.push({ key: path, name: s.name, source: s.provider ?? "", path, detail: s.description ?? "", editable: existsSync(path) && !!(await writable(path, allowed)) });
    names.set(s.name, (names.get(s.name) ?? 0) + 1);
    if (s.errors?.length || s.warnings?.length) findings.push({ level: "warn", text: `スキル ${s.name}: ${(s.errors?.length ?? 0)} 件のエラー、${s.warnings?.length ?? 0} 件の警告` });
    if (!s.description) findings.push({ level: "warn", text: `スキル ${s.name} に説明がありません` });
  }
  for (const [name, n] of names) if (n > 1) findings.push({ level: "warn", text: `同じ名前のスキルが ${n} 件あります: ${name}` });
  skills.sort((a, b) => a.name.localeCompare(b.name));

  // コマンド、引数、URL は秘密値を含み得るので、ここから外へ出さない。
  const mcp = json<Server>(mcpText, "MCP", findings).map((s) => {
    const scope = scopeOf(s.source ?? "", root);
    const missing = s.enabled !== false && !!s.command && !onPath(s.command);
    if (missing) findings.push({ level: "warn", text: `MCP ${s.name}: 起動するプログラムが見つかりません` });
    return {
      name: s.name,
      enabled: s.enabled !== false,
      transport: s.transport ?? "",
      scope,
      source: s.source ?? "",
      note: [missing ? "プログラムなし" : "", s.disabled_reason ?? ""].filter(Boolean).join(" · "),
    };
  });

  for (const file of Object.values(mcpFiles(root, p))) {
    const bytes = file ? await readBytes(file).catch(() => null) : null;
    if (!bytes) continue;
    try {
      parseJsonc(bytes.toString("utf8"));
    } catch {
      findings.push({ level: "warn", text: "JSON として読めません: " + file });
    }
  }
  const hooks: { file: string; event: string; matcher: string; program: string }[] = [];
  for (const file of hookFiles(root, p)) {
    const bytes = await readBytes(file).catch(() => null);
    if (!bytes) continue;
    let value: any;
    try {
      value = parseJsonc(bytes.toString("utf8"));
    } catch {
      findings.push({ level: "warn", text: "JSON として読めません: " + file });
      continue;
    }
    if (value?.mcpServers && file.startsWith(p.devin)) findings.push({ level: "info", text: "config.json に古い形式の mcpServers があります。Devin の起動時に mcp_config.json へ移されます" });
    const table = basename(file) === "hooks.v1.json" ? (value?.hooks ?? value) : value?.hooks;
    for (const [event, groups] of Object.entries(table ?? {}))
      for (const group of Array.isArray(groups) ? groups : [])
        for (const hook of Array.isArray(group?.hooks) ? group.hooks : [])
          hooks.push({
            file,
            event,
            matcher: String(group.matcher ?? "").slice(0, 200),
            // 先頭のプログラム名だけ。引数は秘密値を含み得る。
            program: hook.command ? basename((/^\s*"([^"]+)"|^\s*(\S+)/.exec(String(hook.command))?.slice(1).find(Boolean) ?? "").replace(/\\/g, "/")) : String(hook.type ?? ""),
          });
  }
  findings.push({ level: "info", text: onPath("rtk") ? "rtk は PATH にあります" : "rtk は PATH にありません" });
  return { rules, skills, mcp, hooks, findings };
}
