// 合成フォルダだけを使う。実際の Devin は呼ばない。
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tmp = mkdtempSync(join(tmpdir(), "devenv-"));
const home = join(tmp, "home"), appdata = join(home, "AppData", "Roaming"), root = join(tmp, "proj");
for (const d of [join(appdata, "devin", "skills", "one"), join(home, ".devin"), join(root, ".git"), join(root, ".devin", "rules"), join(tmp, "outside")]) mkdirSync(d, { recursive: true });
process.env.APPDATA = appdata;
process.env.USERPROFILE = home;
const { writable, createBackups, readBytes, hashOf } = await import("../server/files.ts");
const { allowedFor, projectRoot } = await import("../server/places.ts");
const { takeInventory } = await import("../server/inventory.ts");
const manage = await import("../server/manage.ts");
const { parseJsonc } = await import("../server/jsonc.ts");

const allowed = allowedFor(root);
assert.equal(projectRoot(join(root, ".devin", "rules")), root);
const rule = join(root, "AGENTS.md");
writeFileSync(rule, "\uFEFFline1\r\nline2\r\n");
assert.ok(await writable(rule, allowed));
for (const bad of [join(tmp, "outside", "x.md"), join(root, ".devin", "rules", "..", "..", "..", "outside", "x.md"), join(appdata, "devin", "config.json"), "\\\\server\\share\\x.md"])
  assert.equal(await writable(bad, allowed), null, bad);
// 許可範囲の外を指すリンクは書けない。
writeFileSync(join(tmp, "outside", "secret.md"), "x");
symlinkSync(join(tmp, "outside"), join(root, ".devin", "rules", "link"), "junction");
assert.equal(await writable(join(root, ".devin", "rules", "link", "secret.md"), allowed), null);
console.log("PASS write boundaries");

const backups = createBackups(join(tmp, "backups"));
const opened = await manage.readDocument(rule, new Set([rule]), allowed);
assert.equal(opened.content, "line1\nline2\n");
await assert.rejects(manage.saveDocument(backups, allowed, rule, "new\n", "stale"), /変わりました/);
const original = readFileSync(rule);
const saved = await manage.saveDocument(backups, allowed, rule, "line1\nchanged\n", opened.hash);
assert.equal(readFileSync(rule, "utf8"), "\uFEFFline1\r\nchanged\r\n");
assert.equal(saved.hash, hashOf(readFileSync(rule)));
const [entry] = await backups.list();
await manage.restore(backups, allowed, [], entry.id);
assert.deepEqual(readFileSync(rule), original);
console.log("PASS save keeps BOM and CRLF, detects conflicts, restores bytes");

const made = await manage.createDocument(allowed, root, "skill", "project", "demo");
await assert.rejects(manage.createDocument(allowed, root, "skill", "project", "demo"), /同じ名前/);
writeFileSync(join(made.key, "..", "extra.txt"), "x");
let h = hashOf(readFileSync(made.key));
await assert.rejects(manage.deleteDocument(backups, allowed, made.key, h), /付属ファイル/);
rmSync(join(made.key, "..", "extra.txt"));
await manage.deleteDocument(backups, allowed, made.key, h);
assert.ok(!existsSync(made.key));
await assert.rejects(manage.readDocument(join(tmp, "outside", "secret.md"), new Set(), allowed), /一覧にない/);
console.log("PASS create and delete");

assert.deepEqual(manage.mcpArguments({ action: "disable", name: "a", scope: "user" }), ["mcp", "disable", "-s", "user", "a"]);
assert.deepEqual(manage.mcpArguments({ action: "add", name: "a", scope: "local", command: ["node", "x.js"] }), ["mcp", "add", "-s", "local", "a", "--", "node", "x.js"]);
assert.throws(() => manage.mcpArguments({ action: "add", name: "a", scope: "user", url: "https://u:p@example.com" }));
assert.throws(() => manage.mcpArguments({ action: "add", name: "a", scope: "user" }));
assert.deepEqual(parseJsonc('{ // c\n "a": "//x", /* y */ "b": [1,], }'), { a: "//x", b: [1] });

writeFileSync(join(root, ".devin", "hooks.v1.json"), JSON.stringify({ PreToolUse: [{ matcher: "exec", hooks: [{ type: "command", command: '"C:/Program Files/x/tool.exe" --token CANARY' }] }] }));
writeFileSync(join(root, "CLAUDE.md"), "same\n");
writeFileSync(join(root, "AGENTS.local.md"), "same\n");
const replies = {
  rules: "Rules  2 available\n\n  CLAUDE        Claude    always-on · proj\\CLAUDE.md\n  AGENTS.local  Standard  always-on · proj\\AGENTS.local.md\n",
  skills: JSON.stringify([{ name: "dup", description: "d", provider: "Devin", base_dir: join(appdata, "devin", "skills", "one") }, { name: "dup", base_dir: join(root, "x") }]),
  mcp: JSON.stringify([{ name: "fake", enabled: true, transport: "stdio", command: "no-such-program-zz", args: ["--key=CANARY"], url: "https://CANARY", source: "~\\AppData\\Roaming\\devin\\mcp_config.json" }]),
};
const found = await takeInventory(async ([what]) => replies[what], root, root, allowed);
assert.equal(found.rules.length, 2);
assert.equal(found.rules[0].path, join(root, "CLAUDE.md"));
assert.ok(found.rules.every((r) => r.editable));
assert.equal(found.mcp[0].scope, "user");
assert.deepEqual(found.hooks.map((x) => x.program), ["tool.exe"]);
const texts = found.findings.map((f) => f.text).join("\n");
for (const part of ["同じ内容", "同じ名前のスキル", "説明がありません", "見つかりません"]) assert.ok(texts.includes(part), part);
assert.ok(!JSON.stringify(found).includes("CANARY"));
console.log("PASS inventory, findings and no secrets");

const { devinSession, countUses } = await import("../server/session.ts").catch(() => ({}));
if (devinSession) {
  assert.deepEqual(devinSession({ provider: "devin-cli", persistence: { sessionId: 'plugin:{"data":{"sessionId":"abc-def","channel":"next"}}' } }), { id: "abc-def", channel: "next" });
  assert.equal(devinSession({ provider: "claude" }), null);
  assert.equal(countUses([{ type: "tool_call", name: "Invoked skill a:b", callId: "1" }, { type: "tool_call", name: "Invoked skill a:b", callId: "1" }])("skill", "b"), 1);
  console.log("PASS session id and use counts");
}
{
  const { createPlugins, validSource } = await import("../server/plugins.ts");
  for (const ok of ["owner/repo", "owner/repo#plugins/x", "https://github.com/o/r.git", "git@github.com:o/r.git", join(tmp, "plug")]) assert.ok(validSource(ok), ok);
  for (const bad of ["", "-y", "name", "https://user:pw@host/r.git", "\\\\server\\share\\p", "owner/repo\n-y", "file.txt", "http://host/r"]) assert.ok(!validSource(bad), bad);
  const calls = [];
  const plugins = createPlugins(async (args) => (calls.push(args.join(" ")), { ok: true, out: "\x1b[32mtoken=abc123secret\x1b[0m done" }));
  const step = async (action, target) => { plugins.start({ action, target }); await new Promise((r) => setTimeout(r, 10)); };
  assert.throws(() => plugins.start({ action: "install", target: "-y" }), /取得元/);
  assert.throws(() => plugins.start({ action: "remove", target: "--force" }), /名前/);
  await assert.rejects(plugins.info("-x"), /名前/);
  await step("install", "owner/repo");
  await step("update", "demo");
  await step("remove", "demo");
  assert.deepEqual(calls, ["plugins install --local --yes owner/repo", "plugins update demo", "plugins remove --local demo"]);
  const listed = await plugins.list();
  assert.doesNotMatch(listed.out + listed.job.message, /abc123secret|\x1b/);
  let out = "Error: io error: symlinking C:\\x\\local: privilege not held. (os error 1314)";
  const failing = createPlugins(async () => ({ ok: false, out }));
  const message = async () => { failing.start({ action: "install", target: join(tmp, "plug") }); await new Promise((r) => setTimeout(r, 10)); return (await failing.list()).job.message; };
  assert.match(await message(), /^この PC ではフォルダーを指定した導入ができません[\s\S]*os error 1314/);
  out = "Error: fetch failed";
  assert.equal(await message(), out);
  console.log("PASS plugins: sources, local only, no force, redacted");
}
{
  const { createTools, dtmCommand } = await import("../server/tools.ts");
  const item = (id, name, extra) => ({ id, name, kind: "CliTool", status: "s", current: "1.0", prepared: null, candidate: "2.0", pinned: null, provider: "github:o/r", installRoot: "C:\\x\\y", lastError: null, ...extra });
  const list = [item("a", "tool"), item("b", "npx", { provider: "pkg:npx" }), item("c", "dtm"), item("d", "pinned", { pinned: "1.0" })];
  const calls = [];
  let answer = { ok: true, message: "done" };
  let managed = [];
  const fake = createTools(async (args) => {
    if (args[0] === "managed") return JSON.stringify(managed);
    if (args[0] === "list") return JSON.stringify(list);
    if (args[0] === "generations") return JSON.stringify([{ generationId: "0.9-g", version: "0.9", appliedAt: "2026-01-01" }, { generationId: "3.0-g", version: "3.0", appliedAt: null }]);
    calls.push(args.join(" "));
    return JSON.stringify(answer);
  }, async () => ["x.exe(1)"]);
  const rows = (await fake.list()).tools;
  assert.deepEqual(rows.map((r) => r.method), ["managed", "delegated", "self", "managed"]);
  assert.deepEqual(rows[0].other, { generation: "0.9-g", version: "0.9" });
  const go = async (id, action, target = "", current = "1.0") => { await fake.start({ id, action, current, target }); await new Promise((r) => setTimeout(r, 10)); };
  await assert.rejects(go("a", "prepare", "9.9"), /実行できない/);
  await assert.rejects(go("a", "prepare", "2.0", "0.1"), /状態が変わりました/);
  await assert.rejects(go("a", "apply", "2.0"), /実行できない/);
  await assert.rejects(go("a", "sync"), /実行できない/);
  await assert.rejects(go("b", "prepare", "2.0"), /実行できない/);
  await assert.rejects(go("b", "pin"), /実行できない/);
  await assert.rejects(go("c", "prepare", "2.0"), /実行できない/);
  await assert.rejects(go("d", "prepare", "2.0"), /実行できない/);
  await assert.rejects(go("z", "check"), /見つかりません/);
  assert.equal(calls.length, 0);
  await go("a", "prepare", "2.0");
  await go("a", "rollback", "0.9-g");
  await go("a", "pin");
  await go("d", "unpin");
  await go("b", "sync");
  assert.deepEqual(calls, ["prepare a --json", "rollback a 0.9-g --json", "pin a 1.0 --json", "pin d --clear --json", "pm-sync b --json"]);
  answer = { ok: false, error: "token=abc123secret failed" };
  await go("a", "rollback", "0.9-g");
  const job = (await fake.list()).job;
  assert.equal(job.ok, false);
  assert.match(job.message, /x\.exe\(1\)/);
  assert.doesNotMatch(job.message, /abc123secret/);
  assert.deepEqual(await createTools(null, async () => []).list(), { available: false, tools: [], job: null });
  let finish, reads = 0;
  const slow = createTools(async (args) => {
    if (args[0] === "managed") return "[]";
    if (args[0] === "list") return (reads++, JSON.stringify(list));
    if (args[0] === "generations") return "[]";
    return new Promise((r) => (finish = () => r(JSON.stringify({ ok: true, message: "done" }))));
  }, async () => []);
  await slow.start({ id: "a", action: "check", current: "1.0", target: "" });
  const during = await slow.list();
  assert.equal(during.job.running, true);
  assert.equal(during.tools.length, 4);
  assert.equal(reads, 1);
  finish();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal((await slow.list()).job.ok, true);
  assert.equal(reads, 2);
  assert.equal(dtmCommand({ LOCALAPPDATA: tmp }), null);
  // 導入と削除
  answer = { ok: true, message: "done" };
  calls.length = 0;
  const kept = [];
  const reg = createTools(async (args) => {
    if (args[0] === "managed") return JSON.stringify(managed);
    if (args[0] === "list") return JSON.stringify(list);
    if (args[0] === "generations") return "[]";
    calls.push(args.join(" "));
    return JSON.stringify(answer);
  }, async () => [], async (file) => kept.push(file));
  const step = async (id, action, target = "") => { await reg.start({ id, action, current: "1.0", target }); await new Promise((r) => setTimeout(r, 10)); };
  managed = [{ installationId: "a", serverName: "srv", configPath: "cfg.json" }];
  await assert.rejects(step("a", "unregister"), /実行できない/);
  await assert.rejects(step("c", "unregister"), /実行できない/);
  await assert.rejects(step("a", "unmanage", "other"), /実行できない/);
  assert.equal(calls.length, 0);
  await step("a", "unmanage", "srv");
  managed = [];
  await step("a", "unregister");
  assert.deepEqual(calls, ["unmanage srv --config cfg.json --json", "remove a --json"]);
  assert.deepEqual(kept, ["cfg.json"]);
  await assert.rejects(reg.add({ kind: "cli", name: "x", path: "relative.exe" }), /絶対パス/);
  await assert.rejects(reg.add({ kind: "cli", name: "x", path: tmp }), /絶対パス/);
  await reg.add({ kind: "cli", name: "x", path: join(root, "AGENTS.md") });
  await reg.add({ kind: "mcp", name: "srv", path: "" });
  assert.deepEqual(calls.slice(2), [`add-cli x ${join(root, "AGENTS.md")} --json`, "register-mcp srv --json"]);
  console.log("PASS tools: allowed actions, stale view, redacted failure, register and remove");
}
rmSync(tmp, { recursive: true, force: true });
