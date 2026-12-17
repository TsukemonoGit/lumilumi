/**
 * 通知の初回取得で使う filter の limit を決める。
 *
 * リロードで Load more 後の表示位置（viewIndex）を復元する場合は、
 * その位置の表示範囲まで届く件数を取得する。MainTimeline や検索の
 * 初回取得（max(既定値, viewIndex + amount)）と同じ考え方。
 *
 * limit が未設定の filter（キャッシュがあるときの新着取得など）は
 * そのまま undefined を返し、既存の取得範囲を変えない。
 */
export function getInitialNotificationLimit(
  limit: number | undefined,
  viewIndex: number,
  amount: number,
): number | undefined {
  if (limit === undefined) return undefined;

  return Math.max(limit, Math.max(0, viewIndex) + amount);
}

/**
 * 復元した表示位置が取得できた件数の範囲外なら、最後の表示範囲へ寄せる。
 *
 * 重複排除やフィルタで実効件数が取得件数より減った場合でも、
 * 一覧が空になって Load more も出ない状態を避けるため。
 * 件数が 0 のときは、後からイベントが届く可能性を考えて位置を保つ。
 */
export function clampViewIndexToAvailable(
  viewIndex: number,
  totalEvents: number,
  amount: number,
): number {
  if (totalEvents <= 0 || viewIndex < totalEvents) return viewIndex;

  return Math.max(0, totalEvents - amount);
}
