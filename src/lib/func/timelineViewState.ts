import { goto } from "$app/navigation";
import { page } from "$app/state";

/**
 * タイムラインの表示位置を履歴エントリの page.state に保存する。
 * URL は変更せず state だけを replace するので、戻る/進むで
 * Load more 後の表示位置をそのまま復元できる。
 */
export function getTimelineViewIndex(key: string): number | undefined {
  const value = page.state?.timelineView?.[key];
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function saveTimelineViewIndex(key: string, viewIndex: number): void {
  if (typeof window === "undefined") return;

  const current = page.state?.timelineView ?? {};
  if (current[key] === viewIndex) return;

  void goto(page.url.href, {
    shallow: true,
    replace: true,
    persistState: true,
    state: {
      ...page.state,
      timelineView: { ...current, [key]: viewIndex },
    },
  });
}
