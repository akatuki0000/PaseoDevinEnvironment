import { Pressable, Text, View } from "react-native";

export type Theme = { colors: Record<string, string> };
export function Button({ theme, label, onPress, disabled, active, hint }: { theme: any; label: string; onPress: () => void; disabled?: boolean; active?: boolean; hint?: string }) {
  const c = theme.colors;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={hint ?? label}
      disabled={disabled}
      onPress={onPress}
      style={{ borderWidth: 1, borderColor: active ? c.accent : c.surface2, backgroundColor: active ? c.surface2 : "transparent", borderRadius: 6, paddingHorizontal: 10, paddingVertical: 6, opacity: disabled ? 0.5 : 1 }}
    >
      <Text style={{ color: c.foreground, fontSize: 13 }}>{label}</Text>
    </Pressable>
  );
}
export const Line = ({ children }: { children: React.ReactNode }) => <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{children}</View>;
export function Card({ theme, title, detail, children }: { theme: any; title: string; detail?: string; children?: React.ReactNode }) {
  const c = theme.colors;
  return (
    <View style={{ borderWidth: 1, borderColor: c.surface2, borderRadius: 8, padding: 10, gap: 6 }}>
      <Text selectable style={{ color: c.foreground, fontSize: 14 }}>{title}</Text>
      {!!detail && <Text selectable style={{ color: c.foregroundMuted, fontSize: 12 }}>{detail}</Text>}
      {children}
    </View>
  );
}
/** 変わった行だけ。前後の共通部分を除いた範囲を出す。 */
export function changedLines(before: string, after: string) {
  const a = before.split("\n"), b = after.split("\n");
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  return { line: start + 1, removed: a.slice(start, a.length - end), added: b.slice(start, b.length - end) };
}
