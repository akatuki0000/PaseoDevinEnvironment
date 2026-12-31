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
rmSync(tmp, { recursive: true, force: true });
