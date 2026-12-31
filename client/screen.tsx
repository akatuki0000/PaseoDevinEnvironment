import { useRpc, type PluginScreenProps } from "@getpaseo/plugin/client";
import { useCallback, useEffect, useState } from "react";
import { ScrollView, Text, TextInput, View } from "react-native";
import { createDoc, deleteDoc, inventory, listBackups, mcpChange, readDoc, restoreBackup, saveDoc } from "../shared/contract.ts";
import { Button, Card, changedLines, Line } from "./parts.tsx";
import { PluginsTab } from "./plugins.tsx";
import { ToolsTab } from "./tools.tsx";

const TABS = [["rules", "ルール"], ["skills", "スキル"], ["mcp", "MCP"], ["hooks", "Hooks"], ["tools", "ツール"], ["plugins", "プラグイン"], ["check", "診断"], ["backups", "控え"]] as const;
type Tab = (typeof TABS)[number][0];
type Doc = { key: string; path: string; content: string; hash: string; editable: boolean; draft: string };
const message = (e: unknown) => (e instanceof Error ? e.message : "操作できませんでした");

export function EnvironmentScreen({ theme }: PluginScreenProps) {
  const c = theme.colors;
  const load = useRpc(inventory), read = useRpc(readDoc), save = useRpc(saveDoc), create = useRpc(createDoc), remove = useRpc(deleteDoc), mcp = useRpc(mcpChange), backups = useRpc(listBackups), restore = useRpc(restoreBackup);
  const [workspace, setWorkspace] = useState("");
  const [data, setData] = useState<Awaited<ReturnType<typeof load>>>();
  const [tab, setTab] = useState<Tab>("rules");
  const [doc, setDoc] = useState<Doc>();
  const [entries, setEntries] = useState<Awaited<ReturnType<typeof backups>>["entries"]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  // 確認を待っている操作。同じボタンをもう一度押すと実行する。
  const [asked, setAsked] = useState("");
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [picking, setPicking] = useState(false);
  const scope = workspace ? { workspace } : {};

  async function act(run: () => Promise<unknown>, done = "") {
    setBusy(true);
    setNotice("");
    setAsked("");
    try {
      await run();
      setNotice(done);
    } catch (e) {
      setNotice(message(e));
    } finally {
      setBusy(false);
    }
  }
  const refresh = useCallback(async () => {
    setData(await load(workspace ? { workspace } : {}));
    setEntries((await backups({})).entries);
  }, [workspace]);
  useEffect(() => {
    setData(undefined);
    setDoc(undefined);
    void act(refresh);
  }, [refresh]);
  const confirm = (id: string, label: string, run: () => void) => (
    <Button theme={theme} disabled={busy} label={asked === id ? "確定: " + label : label} active={asked === id} onPress={() => (asked === id ? run() : setAsked(id))} />
  );
  const input = (value: string, onChange: (v: string) => void, placeholder: string) => (
    <TextInput value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={c.foregroundMuted} accessibilityLabel={placeholder} autoCapitalize="none" autoCorrect={false}
      style={{ color: c.foreground, borderWidth: 1, borderColor: c.surface2, borderRadius: 6, padding: 8, fontSize: 13 }} />
  );
  const small = { color: c.foregroundMuted, fontSize: 12 };
  const current = data?.workspaces.find((w) => w.id === workspace);

  function editor(d: Doc) {
    const diff = d.draft === d.content ? null : changedLines(d.content, d.draft);
    return (
      <View style={{ gap: 8 }}>
        <Line>
          <Button theme={theme} label="一覧へ戻る" onPress={() => { setDoc(undefined); setAsked(""); }} />
          {d.editable && diff && confirm("save", "保存", () => void act(async () => {
            const r = await save({ ...scope, key: d.key, content: d.draft, hash: d.hash });
            setDoc({ ...d, content: d.draft, hash: r.hash });
            await refresh();
          }, "保存しました。開いている会話には、次の会話から反映されます"))}
          {d.editable && confirm("delete", "削除", () => void act(async () => {
            await remove({ ...scope, key: d.key, hash: d.hash });
            setDoc(undefined);
            await refresh();
          }, "削除しました。控えから戻せます"))}
        </Line>
        <Text selectable style={small}>{d.path}{d.editable ? "" : "（閲覧のみ）"}</Text>
        {asked === "save" && diff && (
          <Card theme={theme} title={diff.line + " 行目から変更します"}>
            {!!diff.removed.length && <Text selectable style={{ color: c.statusDanger, fontSize: 12 }}>{diff.removed.map((l) => "- " + l).join("\n")}</Text>}
            {!!diff.added.length && <Text selectable style={{ color: c.statusSuccess, fontSize: 12 }}>{diff.added.map((l) => "+ " + l).join("\n")}</Text>}
          </Card>
        )}
        <TextInput multiline editable={d.editable} value={d.draft} onChangeText={(draft) => { setAsked(""); setDoc({ ...d, draft }); }} accessibilityLabel="本文" autoCapitalize="none" autoCorrect={false}
          style={{ color: c.foreground, borderWidth: 1, borderColor: c.surface2, borderRadius: 6, padding: 8, minHeight: 320, fontSize: 13, fontFamily: "monospace", textAlignVertical: "top" }} />
      </View>
    );
  }
  function documents(kind: "rule" | "skill", items: NonNullable<typeof data>["rules"]) {
    return (
      <View style={{ gap: 8 }}>
        {input(name, setName, "新しい名前（英小文字・数字・- _）")}
        <Line>
          {(["global", "project"] as const).filter((s) => s === "global" || workspace).map((s) => (
            <Button key={s} theme={theme} disabled={busy || !name} label={s === "global" ? "全体に作成" : "このプロジェクトに作成"} onPress={() => void act(async () => {
              const r = await create({ ...scope, kind, scope: s, name });
              setName("");
              await refresh();
              const opened = await read({ ...scope, key: r.key });
              setDoc({ key: r.key, ...opened, draft: opened.content });
            }, "作成しました")} />
          ))}
        </Line>
        {!items.length && <Text style={small}>ありません</Text>}
        {items.map((i) => (
          <Card key={i.key + i.name} theme={theme} title={i.name} detail={[i.source, i.detail, i.path].filter(Boolean).join("\n")}>
            <Line>
              <Button theme={theme} disabled={busy} label={i.editable ? "開いて編集" : "開く"} hint={"開く " + i.path} onPress={() => void act(async () => {
                const opened = await read({ ...scope, key: i.key });
                setDoc({ key: i.key, ...opened, draft: opened.content });
              })} />
            </Line>
          </Card>
        ))}
      </View>
    );
  }
  function servers() {
    const change = (action: "enable" | "disable" | "remove" | "add", server: string, where: "user" | "project" | "local", extra = {}) =>
      void act(async () => {
        await mcp({ ...scope, action, name: server, scope: where, ...extra });
        setName("");
        setAddress("");
        await refresh();
      }, "変更しました。開いている会話には、次の会話から反映されます");
    const parts = address.trim().split(/\s+/).filter(Boolean);
    const target = /^https?:\/\//.test(parts[0] ?? "") ? { url: parts[0] } : { command: parts };
    return (
      <View style={{ gap: 8 }}>
        {data!.mcp.map((s) => (
          <Card key={s.name + s.source} theme={theme} title={s.name} detail={[s.enabled ? "有効" : "無効", s.transport, s.scope === "other" ? "他の設定から取込み（ここでは変更不可）" : s.scope, s.note, s.source].filter(Boolean).join(" · ")}>
            {s.scope !== "other" && (
              <Line>
                {confirm("toggle " + s.scope + s.name, s.enabled ? "無効にする" : "有効にする", () => change(s.enabled ? "disable" : "enable", s.name, s.scope as "user"))}
                {confirm("remove " + s.scope + s.name, "登録解除", () => change("remove", s.name, s.scope as "user"))}
              </Line>
            )}
          </Card>
        ))}
        <Card theme={theme} title="MCP を追加" detail="URL か、起動コマンドを空白区切りで入れます。秘密値は入れず、必要なら設定ファイルで参照を指定してください。">
          {input(name, setName, "名前")}
          {input(address, setAddress, "URL またはコマンド")}
          <Line>
            {(["user", "project", "local"] as const).filter((s) => s === "user" || workspace).map((s) => (
              <Button key={s} theme={theme} disabled={busy || !name || !parts.length} label={{ user: "全体に追加", project: "プロジェクトに追加", local: "このPCのプロジェクト設定に追加" }[s]} onPress={() => change("add", name, s, target)} />
            ))}
          </Line>
        </Card>
      </View>
    );
  }
  function body() {
    if (doc) return editor(doc);
    // ツールはプロジェクトに依存しないので、一覧の読込みを待たない。
    if (tab === "tools") return <ToolsTab theme={theme} />;
    if (tab === "plugins") return <PluginsTab theme={theme} />;
    if (!data) return <Text style={small}>{busy ? "読み込み中…" : "読み込めませんでした"}</Text>;
    if (tab === "rules") return documents("rule", data.rules);
    if (tab === "skills") return documents("skill", data.skills);
    if (tab === "mcp") return servers();
    if (tab === "hooks")
      return (
        <View style={{ gap: 8 }}>
          <Text style={small}>閲覧のみです。引数は秘密値を含み得るため、プログラム名だけを表示します。</Text>
          {!data.hooks.length && <Text style={small}>ありません</Text>}
          {data.hooks.map((h, i) => (
            <Card key={i} theme={theme} title={h.event + (h.matcher ? " · " + h.matcher : "")} detail={h.program + "\n" + h.file} />
          ))}
        </View>
      );
    if (tab === "check")
      return (
        <View style={{ gap: 8 }}>
          <Text selectable style={small}>使用中の CLI: {data.cli}</Text>
          {data.root ? <Text selectable style={small}>プロジェクト: {data.root}</Text> : null}
          {data.findings.map((f, i) => (
            <Text key={i} selectable style={{ color: f.level === "warn" ? c.statusDanger : c.foreground, fontSize: 13 }}>{(f.level === "warn" ? "注意: " : "情報: ") + f.text}</Text>
          ))}
        </View>
      );
    return (
      <View style={{ gap: 8 }}>
        <Text style={small}>変更の直前の内容です。MCP の控えには秘密値が含まれることがあります。</Text>
        {!entries.length && <Text style={small}>ありません</Text>}
        {entries.map((e) => (
          <Card key={e.id} theme={theme} title={e.action + " · " + new Date(e.at).toLocaleString()} detail={e.path}>
            <Line>{confirm("restore " + e.id, "この内容に戻す", () => void act(async () => { await restore({ id: e.id }); await refresh(); }, "戻しました"))}</Line>
          </Card>
        ))}
      </View>
    );
  }
  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.surface0 }} contentContainerStyle={{ padding: 16, maxWidth: 860, gap: 10 }}>
      <Line>
        <Button theme={theme} label={"対象: " + (current?.name ?? "全体（プロジェクトなし）")} onPress={() => setPicking(!picking)} />
        <Button theme={theme} disabled={busy} label={busy ? "確認中…" : "更新"} onPress={() => void act(refresh)} />
      </Line>
      {picking && (
        <Line>
          {[{ id: "", name: "全体（プロジェクトなし）" }, ...(data?.workspaces ?? [])].map((w) => (
            <Button key={w.id} theme={theme} active={w.id === workspace} label={w.name} onPress={() => { setPicking(false); setWorkspace(w.id); }} />
          ))}
        </Line>
      )}
      <Line>{TABS.map(([id, label]) => <Button key={id} theme={theme} active={tab === id} label={label} onPress={() => { setTab(id); setDoc(undefined); setAsked(""); }} />)}</Line>
      {!!notice && <Text selectable style={{ color: c.foreground, fontSize: 13 }}>{notice}</Text>}
      {body()}
    </ScrollView>
  );
}
