// Devin プラグイン。公式の `devin plugins` だけを使い、この PC だけに入れる(--local)。
import { isAbsolute } from "node:path";
import { hideSecrets } from "../shared/redact.ts";

export type Devin = (args: string[], timeout: number) => Promise<{ ok: boolean; out: string }>;
export type PluginAction = "install" | "update" | "remove";
export type PluginJob = { action: PluginAction; target: string; running: boolean; ok: boolean; message: string };

const NAME = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,100}$/;
/** 受け付ける取得元: owner/repo[#path]、ログイン情報を含まない git の URL、このPCのフォルダーの絶対パス。 */
export function validSource(source: string) {
  if (/[\r\n\0]/.test(source) || source.startsWith("-") || source.startsWith("\\\\")) return false;
  if (/^[A-Za-z0-9][\w.-]*\/[\w.-]+(#[\w./-]+)?$/.test(source)) return true;
  if (/^(https:\/\/|ssh:\/\/git@|git@)[^\s@]+(#[\w./-]+)?$/.test(source.replace(/^ssh:\/\/git@/, "https://").replace(/^git@/, "https://"))) return true;
  return isAbsolute(source);
}
// フォルダーを指定した導入で、Devin はリンクを作る。Windows はその権限がないと os error 1314 を返す。
const NO_SYMLINK = "この PC ではフォルダーを指定した導入ができません（Windows でシンボリックリンクを作る権限がないため）。代わりに owner/repo か git の URL を指定してください。";
const explain = (out: string) => (/symlinking[\s\S]*os error 1314/.test(out) ? NO_SYMLINK + "\n\n" + clean(out) : clean(out));
const clean = (s: string) => hideSecrets(s.replace(/\x1b\[[0-9;]*m/g, "")).trim().slice(0, 6000);

export function createPlugins(devin: Devin) {
  let job: PluginJob | null = null;
  return {
    async list() {
      const seen = job;
      if (job?.running) return { out: "", job: seen };
      const r = await devin(["plugins", "list"], 60_000);
      return { out: clean(r.out) || (r.ok ? "" : "一覧を取得できませんでした"), job: seen };
    },
    async info(name: string) {
      if (!NAME.test(name)) throw Error("名前が正しくありません");
      return { out: clean((await devin(["plugins", "info", name], 60_000)).out) };
    },
    start({ action, target }: { action: PluginAction; target: string }) {
      if (job?.running) throw Error("別の操作が実行中です");
      if (action === "install" ? !validSource(target) : !NAME.test(target)) throw Error(action === "install" ? "取得元が正しくありません" : "名前が正しくありません");
      // --yes は画面で内容を確認した後の導入だけ。削除に --force は付けない。
      const args = action === "install" ? ["plugins", "install", "--local", "--yes", target] : action === "remove" ? ["plugins", "remove", "--local", target] : ["plugins", "update", target];
      job = { action, target, running: true, ok: false, message: "" };
      void devin(args, 600_000).then(
        (r) => (job = { action, target, running: false, ok: r.ok, message: r.ok ? clean(r.out) : explain(r.out) }),
        () => (job = { action, target, running: false, ok: false, message: "Devin を実行できませんでした" }),
      );
      return { started: true };
    },
  };
}
