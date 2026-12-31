import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import { useRpc } from "@getpaseo/plugin/client";
import { useCallback, useEffect, useState } from "react";
import { Text, View } from "react-native";
import { pluginInfo, pluginList, pluginRun } from "../shared/contract.ts";
import { Button, Card, Input, Line, Notice } from "./parts.tsx";

type Action = RpcInput<typeof pluginRun>["action"];
const message = (e: unknown) => (e instanceof Error ? e.message : "操作できませんでした");

export function PluginsTab({ theme }: { theme: any }) {
  const c = theme.colors;
  const list = useRpc(pluginList), info = useRpc(pluginInfo), run = useRpc(pluginRun);
  const [data, setData] = useState<RpcOutput<typeof pluginList>>();
  const [source, setSource] = useState("");
  const [name, setName] = useState("");
  const [detail, setDetail] = useState("");
  const [notice, setNotice] = useState("");
  const [asked, setAsked] = useState<Action | "">("");
  const load = useCallback(async () => {
    try {
      setData(await list({}));
    } catch (e) {
      setNotice(message(e));
    }
  }, []);
  useEffect(() => void load(), [load]);
  const running = !!data?.job?.running;
  useEffect(() => {
    if (!running) return;
    const timer = setTimeout(() => void load(), 2000);
    return () => clearTimeout(timer);
  }, [running, data]);

  async function start(action: Action, target: string) {
    setAsked("");
    setNotice("");
    try {
      await run({ action, target });
    } catch (e) {
      setNotice(message(e));
    }
    await load();
  }
  const ICON: Record<Action, string> = { install: "Download", update: "RefreshCw", remove: "Trash2" };
  const confirm = (action: Action, label: string, target: string) => (
    <Button theme={theme} icon={ICON[action]} variant={action === "install" ? "primary" : action === "remove" ? "danger" : undefined} disabled={running || !target} active={asked === action} label={asked === action ? "確定: " + label : label} onPress={() => (asked === action ? void start(action, target) : setAsked(action))} />
  );
  const input = (value: string, onChange: (v: string) => void, placeholder: string) => <Input theme={theme} value={value} onChange={(v) => { setAsked(""); onChange(v); }} placeholder={placeholder} />;
  const plain = { color: c.foreground, fontSize: 12 };
  const job = data?.job;
  return (
    <View style={{ gap: 8 }}>
      <Line><Button theme={theme} icon="RefreshCw" disabled={running} label="一覧を更新" onPress={() => { setNotice(""); setDetail(""); void load(); }} /></Line>
      {!!notice && <Notice theme={theme} tone="danger" text={notice} />}
      {job && <Notice theme={theme} tone={job.running ? "accent" : job.ok ? "success" : "danger"} text={job.target + ": " + (job.running ? "実行中…" : job.message || (job.ok ? "完了しました" : "失敗しました"))} />}
      <Card theme={theme} icon="Puzzle" title="導入済みの Devin プラグイン">
        <Text selectable style={plain}>{data ? data.out || "ありません" : "読み込み中…"}</Text>
      </Card>
      <Card theme={theme} icon="Download" title="導入" detail="この PC だけに入れます（クラウドの個人プラグインには追加しません）。">
        {input(source, setSource, "owner/repo、git の URL、またはフォルダーの絶対パス")}
        <Line>{confirm("install", "導入する", source.trim())}</Line>
        {asked === "install" && <Notice theme={theme} tone="warning" text={"取得元: " + source.trim() + "\nプラグインはスキルのほか、Hooks や MCP サーバーを含むことがあり、この PC でプログラムを実行できます。中身を確認できる、信頼できる取得元だけを指定してください。"} />}
      </Card>
      <Card theme={theme} icon="Info" title="内容の表示・更新・削除">
        {input(name, (v) => { setName(v); setDetail(""); }, "一覧にある名前")}
        <Line>
          <Button theme={theme} icon="Eye" disabled={running || !name.trim()} label="内容を表示" onPress={() => void info({ name: name.trim() }).then((r) => setDetail(r.out), (e) => setNotice(message(e)))} />
          {confirm("update", "更新する", name.trim())}
          {confirm("remove", "削除する", name.trim())}
        </Line>
        {asked === "update" && <Notice theme={theme} tone="warning" text="取得元の最新の内容を入れ直します。前の版には戻せません。" />}
        {asked === "remove" && <Notice theme={theme} tone="danger" text="このプラグインと、他が使っていない依存プラグインを、この PC から削除します。" />}
        {!!detail && <Text selectable style={plain}>{detail}</Text>}
      </Card>
    </View>
  );
}
