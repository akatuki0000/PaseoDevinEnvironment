import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { Allowed } from "./files.ts";

export function places(env: Record<string, string | undefined> = process.env) {
  const home = env.USERPROFILE || env.HOME || homedir();
  const appdata = env.APPDATA || join(home, "AppData", "Roaming");
  return { home, appdata, devin: join(appdata, "devin") };
}
/** 上へたどって .git か .jj のあるフォルダ。なければ指定のフォルダ。 */
export function projectRoot(cwd: string) {
  for (let dir = cwd; ; dir = dirname(dir)) {
    if (existsSync(join(dir, ".git")) || existsSync(join(dir, ".jj"))) return dir;
    if (dirname(dir) === dir) return cwd;
  }
}
export function allowedFor(root: string | null, p = places()): Allowed {
  const files = [
    join(p.devin, "AGENTS.md"),
    join(p.devin, "AGENT.md"),
    join(p.home, ".devin", "global_rules.md"),
    join(p.home, ".claude", "CLAUDE.md"),
  ];
  const dirs = [join(p.devin, "skills"), join(p.home, ".devin", "rules"), join(p.home, ".agents", "skills")];
  for (const channel of ["windsurf-next", "windsurf"]) {
    files.push(join(p.home, ".codeium", channel, "memories", "global_rules.md"));
    dirs.push(join(p.home, ".codeium", channel, "skills"));
  }
  if (root) {
    for (const f of ["AGENTS.md", "AGENT.md", "AGENTS.local.md", "CLAUDE.md", ".windsurfrules"]) files.push(join(root, f));
    files.push(join(root, ".claude", "CLAUDE.md"), join(root, ".devin", "global_rules.md"));
    dirs.push(join(root, ".devin", "rules"), join(root, ".devin", "skills"), join(root, ".agents", "skills"), join(root, ".windsurf", "rules"), join(root, ".cursor", "rules"));
  }
  return { files, dirs };
}
export function mcpFiles(root: string | null, p = places()) {
  return {
    user: join(p.devin, "mcp_config.json"),
    project: root ? join(root, ".devin", "mcp_config.json") : "",
    local: root ? join(root, ".devin", "mcp_config.local.json") : "",
  };
}
export function hookFiles(root: string | null, p = places()) {
  const list = [join(p.devin, "config.json"), join(p.home, ".claude", "settings.json"), join(p.home, ".claude", "settings.local.json")];
  if (root)
    list.push(
      join(root, ".devin", "hooks.v1.json"),
      join(root, ".devin", "config.json"),
      join(root, ".devin", "config.local.json"),
      join(root, ".claude", "settings.json"),
      join(root, ".claude", "settings.local.json"),
    );
  return list;
}
