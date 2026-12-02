import type Nostr from "nostr-typedef";
import type { EventPacket } from "rx-nostr";

import type { PromiseReqStatus } from "#lib/func/nostr.ts";
import { sortEventPackets } from "#lib/func/util.ts";

/**
 * 複数のイベントソースを id で重複排除し、新しい順に並べる。
 */
export function mergeEventPackets(
  ...sources: Array<readonly EventPacket[] | null | undefined>
): EventPacket[] {
  const byId = new Map<string, EventPacket>();

  for (const source of sources) {
    for (const packet of source ?? []) {
      if (packet?.event?.id) {
        byId.set(packet.event.id, packet);
      }
    }
  }

  return sortEventPackets([...byId.values()]);
}

/**
 * 表示用に EventPacket から event だけを取り出し、フィルタを適用する。
 */
export function toFilteredEvents(
  packets: readonly EventPacket[],
  eventFilter: (event: Nostr.Event) => boolean = () => true,
): Nostr.Event[] {
  return packets
    .filter((packet) => packet?.event && eventFilter(packet.event))
    .map((packet) => packet.event);
}

/**
 * 読み込み済みイベントのうち最も古い created_at を返す。
 * 空配列の場合は undefined を返す（now() で代用しない）。
 */
export function getOldestCreatedAt(
  packets: readonly EventPacket[] | null | undefined,
): number | undefined {
  let oldest: number | undefined;

  for (const packet of packets ?? []) {
    const createdAt = packet?.event?.created_at;
    if (typeof createdAt !== "number" || !Number.isFinite(createdAt)) continue;
    if (oldest === undefined || createdAt < oldest) {
      oldest = createdAt;
    }
  }

  return oldest;
}

/**
 * Load more で使う until を決める。
 *
 * - 読み込み済みデータがなければ undefined（呼び出し側は何もしない）
 * - 検索条件に until がある場合は、それを超えないように clamp する
 *
 * 以前はデータが空のときに now() を返していたため、until 検索なのに
 * 「until より新しい投稿」を取りに行ってしまうことがあった。
 */
export function resolveLoadMoreUntil(
  olderData: readonly EventPacket[] | null | undefined,
  searchUntil: number | undefined,
): number | undefined {
  const oldest = getOldestCreatedAt(olderData);
  if (oldest === undefined) return undefined;

  return searchUntil === undefined ? oldest : Math.min(oldest, searchUntil);
}

/**
 * まだ過去方向に追加取得する必要があるか。
 */
export function shouldFetchOlder(
  totalEvents: number,
  viewIndex: number,
  amount: number,
  sift: number,
): boolean {
  return totalEvents < viewIndex + amount + sift;
}

/**
 * Load more 後に viewIndex を進める量を返す。
 *
 * 旧実装は「イベントが40件以上あれば常に40進める」だったため、
 * 追加取得が0件でも一覧が縮んだり空になったりしていた。
 * ここでは「現在の表示範囲より後ろに実際にある件数」までしか進めない。
 */
export function getNextViewIndex(
  totalEvents: number,
  viewIndex: number,
  amount: number,
  sift: number,
): number {
  const hiddenAfterWindow = Math.max(
    0,
    totalEvents - (viewIndex + amount),
  );

  return viewIndex + Math.min(sift, hiddenAfterWindow);
}

/**
 * 表示範囲を切り出す。
 */
export function sliceVisibleEvents<T>(
  events: readonly T[],
  viewIndex: number,
  amount: number,
): T[] {
  return events.slice(viewIndex, viewIndex + amount);
}

/**
 * 取得結果が「これ以上古い投稿はない」と判断できるか。
 *
 * 時間切れや通信エラーでも usePromiseReq は途中までのデータを返すため、
 * 件数だけでは終端と判断できない。正常完了（EOSE）したときだけ終端扱いにする。
 */
export function isEndOfOlderEvents(
  status: PromiseReqStatus | undefined,
  returnedCount: number,
  fetchAmount: number,
): boolean {
  return status === "complete" && returnedCount < fetchAmount;
}

/**
 * Load more ボタンを押せるか。
 *
 * 追加取得が終端に達していても、読み込み済みの後半が残っていれば
 * そこへ移動できるようにする。逆に終端かつ後半がなければ無効にする。
 */
export function isLoadMoreEnabled(
  noMoreOlder: boolean,
  loadedCount: number,
  viewIndex: number,
  amount: number,
): boolean {
  if (!noMoreOlder) return true;
  return loadedCount > viewIndex + amount;
}
