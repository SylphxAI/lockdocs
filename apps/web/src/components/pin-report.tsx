import { createSignal } from "solid-js";
import { useCookieSettings } from "./cookie-settings";
import { useSiteLanguage } from "@/lib/site-language";
import type { Dependency } from "@/lib/playground";
import { isBuiltInSample, pinFingerprint } from "@/lib/playground-results";
import type { Format } from "@/lib/lockfile-formats";

export function PinReport(props: { rows: Dependency[]; format: Format }) {
  const { text } = useSiteLanguage();
  const { canReportExport, trackEvent } = useCookieSettings();
  const [status, setStatus] = createSignal<"copied" | "failed">();
  async function copy() {
    const format = props.format;
    const body = pinFingerprint(props.rows);
    const eligible = canReportExport();
    try {
      await navigator.clipboard.writeText("Pinned versions\n" + body);
    } catch { setStatus("failed"); return; }
    setStatus("copied");
    if (!eligible) return;
    if (!isBuiltInSample(format, props.rows)) {
      trackEvent("secure_docs_completed", { completion: "pin_report_copied" });
    }
  }
  return <div class="inline-actions">
    <button class="button secondary small" type="button" onClick={copy}>{text("Copy all pinned versions", "複製所有鎖定版本")}</button>
    <span class="quiet" role="status">{status() === "copied" ? text("Report copied", "已複製報告") : status() === "failed"
      ? text("Allow clipboard access and try again.", "請允許存取剪貼簿後再試。")
      : text("Includes package names and versions.", "包含套件名稱與版本。")}</span>
  </div>;
}
