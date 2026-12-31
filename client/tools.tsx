import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import { useRpc } from "@getpaseo/plugin/client";
import { useCallback, useEffect, useState } from "react";
import { Text, View } from "react-native";
import { toolAction, toolList } from "../shared/contract.ts";
import { Button, Card, Line } from "./parts.tsx";

type List = RpcOutput<typeof toolList>;
type Tool = List["tools"][number];
type Action = RpcInput<typeof toolAction>["action"];
const METHOD = { managed: "DTM が版を管理", delegated: "npx・uv に更新を任せる（版の固定と復元はできません）", self: "DTM 本体（ここでは更新しません）" };

export function ToolsTab({ theme }: { theme: any }) {
  const c = theme.colors;
  const list = useRpc(toolList), act = useRpc(toolAction);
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
  function choices(t: Tool) {
    const out: { action: Action; label: string; target: string; explain?: string }[] = [{ action: "check", label: "更新を確認", target: "" }];
    const from = t.source ? "取得元: " + t.source + "\n" : "";
    if (t.method === "delegated")
      out.push({ action: "sync", label: "更新する", target: "", explain: from + "パッケージマネージャに最新版の取得を任せます。ネットワークから取得して実行する可能性があります。前の版には戻せません。" });
    if (t.method !== "managed") return out;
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
    return out;
  }

  if (!data) return <Text style={small}>{notice || "読み込み中…"}</Text>;
  if (!data.available) return <Text style={small}>Devin Tool Manager (DTM) がこの環境にないため、ツールの更新は使えません。</Text>;
  const job = data.job;
  return (
    <View style={{ gap: 8 }}>
      <Line>
        <Button theme={theme} disabled={running} label="一覧を更新" onPress={() => { setNotice(""); void load(); }} />
      </Line>
      {!!notice && <Text selectable style={{ color: c.statusDanger, fontSize: 13 }}>{notice}</Text>}
      {job && (
        <Text selectable style={{ color: job.running || job.ok ? c.foreground : c.statusDanger, fontSize: 13 }}>
          {(data.tools.find((t) => t.id === job.id)?.name ?? "") + ": " + (job.running ? "実行中…" : job.message || (job.ok ? "完了しました" : "失敗しました"))}
        </Text>
      )}
      {data.tools.map((t) => (
        <Card key={t.id} theme={theme} title={t.name + "  " + (t.current || "版不明") + (t.pinned ? "  固定中: " + t.pinned : "")}
          detail={[t.status, METHOD[t.method], t.candidate && t.candidate !== t.current ? "候補: " + t.candidate : "", t.lastChecked ? "確認: " + new Date(t.lastChecked).toLocaleString() : "", t.lastError ? "エラー: " + t.lastError : ""].filter(Boolean).join("\n")}>
          <Line>
            {choices(t).map((x) => {
              const key = t.id + " " + x.action;
              return (
                <Button key={x.action} theme={theme} disabled={running} active={asked === key} label={asked === key ? "確定: " + x.label : x.label}
                  onPress={() => (!x.explain || asked === key ? void run(t, x.action, x.target) : setAsked(key))} />
              );
            })}
          </Line>
          {choices(t).map((x) => (asked === t.id + " " + x.action ? <Text key={x.action} selectable style={{ color: c.foreground, fontSize: 12 }}>{x.explain}</Text> : null))}
        </Card>
      ))}
    </View>
  );
}
