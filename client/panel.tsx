import { useRpc, type PluginAgentPanelProps } from "@getpaseo/plugin/client";
import { useCallback, useEffect, useState } from "react";
import { ScrollView, Text } from "react-native";
import { sessionContext } from "../shared/contract.ts";
import { Badge, Button, Card, Notice, type Tone } from "./parts.tsx";

const STATE: Record<string, string> = { connected: "接続中", connecting: "接続しています", failed: "接続失敗", disabled: "無効", unused: "未接続", configured: "設定あり" };
const TONE: Record<string, Tone> = { connected: "success", connecting: "accent", failed: "danger" };
const uses = (n: number) => (n ? "使用 " + n + "回" : "");

export function SessionPanel({ theme, params }: PluginAgentPanelProps) {
  const c = theme.colors;
  const read = useRpc(sessionContext);
  const [data, setData] = useState<Awaited<ReturnType<typeof read>>>();
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setBusy(true);
    setNotice("");
    try {
      setData(await read({ agent: params.agentId }));
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "読み取れませんでした");
    } finally {
      setBusy(false);
    }
  }, [params.agentId]);
  useEffect(() => {
    void load();
  }, [load]);
  const heading = (text: string) => <Text style={{ color: c.foreground, fontSize: 15, fontWeight: "700", marginTop: 8 }}>{text}</Text>;
  const small = { color: c.foregroundMuted, fontSize: 12 };
  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.surface0 }} contentContainerStyle={{ padding: 14, gap: 8 }}>
      <Button theme={theme} icon="RefreshCw" disabled={busy} label={busy ? "確認中…" : "更新"} onPress={() => void load()} />
      {!!notice && <Notice theme={theme} tone="danger" text={notice} />}
      {data && data.open !== true && <Text style={small}>{data.open === null ? "接続状態を確認できませんでした" : "会話が開いていないため、MCP は設定だけを表示します"}</Text>}
      {data && (
        <>
          {heading("ルール " + data.rules.length)}
          {data.rules.map((r) => <Card key={r.path + r.name} theme={theme} icon="ScrollText" title={r.name} detail={[r.source, r.when === "always-on" ? "常時" : r.when, r.path].filter(Boolean).join(" · ")} />)}
          {heading("スキル " + data.skills.length)}
          {data.skills.map((s) => <Card key={s.name} theme={theme} icon="Sparkles" title={s.name} detail={[uses(s.uses), s.description].filter(Boolean).join(" · ")} />)}
          {heading("MCP " + data.mcp.length)}
          {data.mcp.map((m) => <Card key={m.name} theme={theme} icon="Plug" title={m.name} tone={TONE[m.state] ?? "muted"} detail={uses(m.uses)} badges={<Badge theme={theme} tone={TONE[m.state] ?? "muted"} label={STATE[m.state] ?? m.state} />} />)}
        </>
      )}
    </ScrollView>
  );
}
