import { Icon } from "@getpaseo/plugin/client/ui";
import { Pressable, Text, TextInput, View } from "react-native";

// 色はすべて Paseo のテーマから取る。ライト・ダークに追従する。
export type Tone = "accent" | "success" | "warning" | "danger" | "muted";
export const toneColor = (theme: any, tone: Tone): string =>
  ({ accent: theme.colors.accent, success: theme.colors.statusSuccess, warning: theme.colors.statusWarning, danger: theme.colors.statusDanger, muted: theme.colors.foregroundMuted })[tone];
/** 薄い背景色。#RRGGBB 以外の表記では透明にする。 */
export const tint = (color: string) => (/^#[0-9a-f]{6}$/i.test(color) ? color + "1f" : "transparent");

export function Button({ theme, label, onPress, disabled, active, hint, icon, variant }: { theme: any; label: string; onPress: () => void; disabled?: boolean; active?: boolean; hint?: string; icon?: string; variant?: "primary" | "danger" }) {
  const c = theme.colors;
  const primary = variant === "primary", danger = variant === "danger";
  const fill = primary ? c.accent : active ? tint(danger ? c.statusDanger : c.accent) : "transparent";
  const color = primary ? c.accentForeground : danger ? c.statusDanger : active ? c.accent : c.foreground;
  const border = danger ? c.statusDanger : primary || active ? c.accent : c.border;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={hint ?? label}
      accessibilityState={{ disabled: !!disabled, selected: !!active }}
      disabled={disabled}
      onPress={onPress}
      style={{ flexDirection: "row", alignItems: "center", gap: 6, borderWidth: primary && active ? 2 : 1, borderColor: primary && active ? c.foreground : border, backgroundColor: fill, borderRadius: 8, paddingHorizontal: 11, paddingVertical: 6, opacity: disabled ? 0.5 : 1 }}
    >
      {!!icon && <Icon name={icon} size={14} color={color} />}
      <Text style={{ color, fontSize: 13, fontWeight: primary || active ? "600" : "400" }}>{label}</Text>
    </Pressable>
  );
}
export const Line = ({ children }: { children: React.ReactNode }) => <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{children}</View>;
export function Badge({ theme, tone, icon, label }: { theme: any; tone: Tone; icon?: string; label: string }) {
  const color = toneColor(theme, tone);
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: tint(color), borderWidth: 1, borderColor: tint(color), borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 }}>
      {!!icon && <Icon name={icon} size={12} color={color} />}
      <Text style={{ color, fontSize: 12, fontWeight: "600" }}>{label}</Text>
    </View>
  );
}
export function Card({ theme, title, detail, icon, tone, badges, children }: { theme: any; title: string; detail?: string; icon?: string; tone?: Tone; badges?: React.ReactNode; children?: React.ReactNode }) {
  const c = theme.colors;
  const stripe = tone ? { borderLeftWidth: 3, borderLeftColor: toneColor(theme, tone) } : {};
  return (
    <View style={{ borderWidth: 1, borderColor: c.border, backgroundColor: c.surface1, borderRadius: 10, padding: 12, gap: 8, ...stripe }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
        {!!icon && <Icon name={icon} size={16} color={tone && tone !== "muted" ? toneColor(theme, tone) : c.accent} />}
        <Text selectable style={{ color: c.foreground, fontSize: 14, fontWeight: "600", flexShrink: 1 }}>{title}</Text>
        <View style={{ flex: 1 }} />
        {badges}
      </View>
      {!!detail && <Text selectable style={{ color: c.foregroundMuted, fontSize: 12, lineHeight: 17 }}>{detail}</Text>}
      {children}
    </View>
  );
}
/** 画面の中のお知らせ。 */
export function Notice({ theme, tone, text }: { theme: any; tone: Tone; text: string }) {
  const color = toneColor(theme, tone);
  return (
    <View style={{ flexDirection: "row", gap: 8, backgroundColor: tint(color), borderLeftWidth: 3, borderLeftColor: color, padding: 10 }}>
      <Icon name={tone === "danger" || tone === "warning" ? "TriangleAlert" : tone === "success" ? "CircleCheck" : "Info"} size={15} color={color} />
      <Text selectable style={{ color: theme.colors.foreground, fontSize: 13, flex: 1 }}>{text}</Text>
    </View>
  );
}
export function Input({ theme, value, onChange, placeholder }: { theme: any; value: string; onChange: (v: string) => void; placeholder: string }) {
  const c = theme.colors;
  return (
    <TextInput value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={c.foregroundMuted} accessibilityLabel={placeholder} autoCapitalize="none" autoCorrect={false}
      style={{ color: c.foreground, backgroundColor: c.surface1, borderWidth: 1, borderColor: c.border, borderRadius: 8, padding: 9, fontSize: 13 }} />
  );
}
export function Heading({ theme, icon, title, detail, children }: { theme: any; icon: string; title: string; detail?: string; children?: React.ReactNode }) {
  const c = theme.colors;
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
      <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: tint(c.accent), alignItems: "center", justifyContent: "center" }}>
        <Icon name={icon} size={20} color={c.accent} />
      </View>
      <View style={{ flexGrow: 1 }}>
        <Text style={{ color: c.foreground, fontSize: 17, fontWeight: "700" }}>{title}</Text>
        {!!detail && <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>{detail}</Text>}
      </View>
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
