import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import { useRpc } from "@getpaseo/plugin/client";
import { useCallback, useEffect, useState } from "react";
import { Text, TextInput, View } from "react-native";
import { toolAction, toolAdd, toolList } from "../shared/contract.ts";
import { Badge, Button, Card, Input, Line, Notice, type Tone } from "./parts.tsx";

type List = RpcOutput<typeof toolList>;
type Tool = List["tools"][number];
type Action = RpcInput<typeof toolAction>["action"];
const METHOD = { managed: "DTM が版を管理", delegated: "npx・uv に更新を任せる（版の固定と復元はできません）", self: "DTM 本体（ここでは更新しません）" };

export function ToolsTab({ theme }: { theme: any }) {
  const c = theme.colors;
  const list = useRpc(toolList), act = useRpc(toolAction), add = useRpc(toolAdd);
  const [name, setName] = useState("");
  const [path, setPath] = useState("");
  const [data, setData] = useState<List>();
  const [notice, setNotice] = useState("");
  // 確認を待っている操作。説明を読んで、同じボタンをもう一度押すと実行する。
  const [asked, setAsked] = useState("");
  const load = useCallback(async () => {
    try {
      setData(await list({}));
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "読み込めませんでした");
    }
  }, []);
  useEffect(() => void load(), [load]);
  const running = !!data?.job?.running;
  useEffect(() => {
    if (!running) return;
    const timer = setTimeout(() => void load(), 2000);
    return () => clearTimeout(timer);
  }, [running, data]);
  const small = { color: c.foregroundMuted, fontSize: 12 };

  async function run(t: Tool, action: Action, target: string) {
    setAsked("");
    setNotice("");
    try {
      await act({ id: t.id, action, current: t.current, target });
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "操作できませんでした");
    }
    await load();
  }
  async function register(kind: "cli" | "mcp") {
    setAsked("");
    setNotice("");
    try {
      await add({ kind, name: name.trim(), path: path.trim() });
      setName("");
      setPath("");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "登録できませんでした");
    }
    await load();
  }
  const input = (value: string, onChange: (v: string) => void, placeholder: string) => <Input theme={theme} value={value} onChange={(v) => { setAsked(""); onChange(v); }} placeholder={placeholder} />;
  function removal(t: Tool) {
    if (t.method === "self") return [];
    if (t.launchers.length)
      return t.launchers.map((server) => ({ action: "unmanage" as Action, label: server + " の管理を解除", target: server, explain: "Devin の MCP 設定を、DTM が書き換える前の起動方法に戻します。直前の内容は「控え」に残します。" }));
    return [{ action: "unregister" as Action, label: "DTM の一覧から外す", target: "", explain: "DTM の更新管理と版の記録を削除します。実ファイルと Devin の設定は残り、ツールはそのまま使えます。版の切り替えはできなくなります。" }];
  }
  function choices(t: Tool) {
    const out: { action: Action; label: string; target: string; explain?: string }[] = [{ action: "check", label: "更新を確認", target: "" }];
    const from = t.source ? "取得元: " + t.source + "\n" : "";
    if (t.method === "delegated")
      out.push({ action: "sync", label: "更新する", target: "", explain: from + "パッケージマネージャに最新版の取得を任せます。ネットワークから取得して実行する可能性があります。前の版には戻せません。" });
    if (t.method !== "managed") return [...out, ...removal(t)];
    if (t.candidate && t.candidate !== t.current && !t.prepared && !t.pinned)
      out.push({ action: "prepare", label: t.candidate + " を準備", target: t.candidate, explain: from + "新しい版を取得して確認します（取得元によってはビルドも実行します）。今の版はまだ変わりません。" });
    if (t.prepared) {
      out.push({ action: "apply", label: t.prepared + " を適用", target: t.prepared, explain: "版: " + t.current + " → " + t.prepared + "\n変わる場所: " + t.folder + "\n開いている会話は、閉じるまで前の版で動くことがあります。" });
      out.push({ action: "cancel", label: "予約を取消", target: "" });
    }
    out.push(t.pinned ? { action: "unpin", label: "固定を解除", target: "" } : { action: "pin", label: "版を固定", target: "" });
    if (t.other) {
      // DTM に登録した時の版は、番号が分からないことがある。
      const version = t.other.version === "unknown" ? "登録時の版" : t.other.version;
      out.push({ action: "rollback", label: version + " に切り替える", target: t.other.generation, explain: "版: " + t.current + " → " + version + "\n変わる場所: " + t.folder });
    }
    return [...out, ...removal(t)];
  }

  // 版の状況を色と短い言葉にする。
  function state(t: Tool): { tone: Tone; icon: string; label: string } {
    if (t.lastError) return { tone: "danger", icon: "CircleX", label: "エラー" };
    if (t.prepared) return { tone: "accent", icon: "Download", label: "適用待ち " + t.prepared };
    if (t.candidate && t.candidate !== t.current) return { tone: "warning", icon: "CircleArrowUp", label: "更新あり " + t.candidate };
    const label = t.status || "未確認";
    return t.lastChecked && label !== "未確認" ? { tone: "success", icon: "CircleCheck", label } : { tone: "muted", icon: "CircleDashed", label };
  }
  const PRIMARY: Action[] = ["prepare", "apply", "sync"];
  const ICON: Record<Action, string> = { check: "RefreshCw", prepare: "Download", apply: "Check", cancel: "X", pin: "Pin", unpin: "PinOff", rollback: "Undo2", sync: "Download", unregister: "Trash2", unmanage: "Unlink" };
  if (!data) return <Text style={small}>{notice || "読み込み中…"}</Text>;
  if (!data.available) return <Text style={small}>Devin Tool Manager (DTM) がこの環境にないため、ツールの更新は使えません。</Text>;
  const job = data.job;
  return (
    <View style={{ gap: 8 }}>
      <Line>
        <Button theme={theme} icon="RefreshCw" disabled={running} label="一覧を更新" onPress={() => { setNotice(""); void load(); }} />
      </Line>
      {!!notice && <Notice theme={theme} tone="danger" text={notice} />}
      {job && (
        // 一覧から外した項目は名前が残らない。
        <Notice theme={theme} tone={job.running ? "accent" : job.ok ? "success" : "danger"}
          text={[data.tools.find((t) => t.id === job.id)?.name, job.running ? "実行中…" : job.message || (job.ok ? "完了しました" : "失敗しました")].filter(Boolean).join(": ")} />
      )}
      {data.tools.map((t) => (
        <Card key={t.id} theme={theme} icon="Package" tone={state(t).tone} title={t.name + "  " + (t.current || "版不明")}
          badges={<>{!!t.pinned && <Badge theme={theme} tone="accent" icon="Pin" label={"固定 " + t.pinned} />}<Badge theme={theme} {...state(t)} /></>}
          detail={[METHOD[t.method], t.lastChecked ? "確認: " + new Date(t.lastChecked).toLocaleString() : "", t.lastError ? "エラー: " + t.lastError : ""].filter(Boolean).join("\n")}>
          <Line>
            {choices(t).map((x) => {
              const key = t.id + " " + x.action + " " + x.target;
              return (
                <Button key={x.action + x.target} theme={theme} icon={ICON[x.action]} variant={PRIMARY.includes(x.action) ? "primary" : x.action === "unregister" ? "danger" : undefined} disabled={running} active={asked === key} label={asked === key ? "確定: " + x.label : x.label}
                  onPress={() => (!x.explain || asked === key ? void run(t, x.action, x.target) : setAsked(key))} />
              );
            })}
          </Line>
          {choices(t).map((x) => (asked === t.id + " " + x.action + " " + x.target ? <Notice key={x.action + x.target} theme={theme} tone="warning" text={x.explain ?? ""} /> : null))}
        </Card>
      ))}
      <Card theme={theme} icon="Plus" title="DTM の一覧に追加" detail="ダウンロードはせず、Devin の設定も変えません。MCP は、先に「MCP」で Devin に登録した名前を指定します。">
        {input(name, setName, "名前")}
        {input(path, setPath, "実行ファイルの絶対パス（CLI ツールの場合）")}
        <Line>
          <Button theme={theme} icon="Terminal" disabled={running || !name.trim() || !path.trim()} label="CLI ツールを追加" onPress={() => void register("cli")} />
          <Button theme={theme} icon="Plug" disabled={running || !name.trim()} label="MCP を追加" onPress={() => void register("mcp")} />
        </Line>
      </Card>
    </View>
  );
}
