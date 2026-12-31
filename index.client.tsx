import type { PluginClientContext } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { SessionPanel } from "./client/panel.tsx";
import { EnvironmentScreen } from "./client/screen.tsx";

export default function contribute(client: PluginClientContext) {
  const cleanup = [
    client.addScreen({ id: "environment", title: "Devin 環境", Component: EnvironmentScreen }),
    client.addAgentPanel({ id: "session", title: "Devin の読込状況", icon: "ScrollText", Component: SessionPanel }),
    client.addSidebarFooterItem({
      id: "environment",
      title: "Devin 環境",
      Component: ({ openScreen }) => <SidebarRow icon="Wrench" onPress={() => openScreen({ screenId: "environment" })} />,
    }),
    client.addCommandCenterItem({
      id: "environment",
      title: "Devin 環境を開く",
      icon: "Wrench",
      context: "global",
      onSelect: ({ openScreen }) => openScreen({ screenId: "environment" }),
    }),
    client.addCommandCenterItem({
      id: "session",
      title: "Devin の読込状況（ルール・スキル・MCP）",
      icon: "ScrollText",
      context: "agent",
      onSelect: ({ workspaceLayout, agent }) => {
        workspaceLayout.open({ panelId: "session", params: { agentId: agent.id } });
      },
    }),
  ];
  return () => cleanup.forEach((remove) => remove());
}
