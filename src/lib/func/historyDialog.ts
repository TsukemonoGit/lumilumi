import { goto } from "$app/navigation";
import { page } from "$app/state";

/**
 * 履歴（page.state）を唯一の正とするダイアログ開閉ヘルパー。
 *
 * - 開くとき: まだそのダイアログの履歴エントリに居なければ shallow な
 *   履歴エントリを積む。既に居る場合は push せず置き換える。
 * - 閉じるとき: 積んだ履歴エントリを1つ戻す。実際の表示のクローズは
 *   page.state を監視している側で行う。
 *
 * これにより「UIで閉じたのに履歴が残る」「戻る1回で閉じない」といった
 * 履歴と表示のズレを防ぐ。
 */
export function createHistoryDialog(id: string | (() => string)) {
  const getId = typeof id === "function" ? id : () => id;
  const isCurrent = () => page.state?.dialogOpen?.id === getId();

  async function open(state: App.PageState = {}) {
    await goto("", {
      shallow: true,
      // 既にこのダイアログの履歴エントリ上なら push せず置き換える
      replaceState: isCurrent(),
      state: {
        ...state,
        dialogOpen: {
          ...state.dialogOpen,
          id: getId(),
        },
      },
    });
  }

  /**
   * このダイアログの履歴エントリを消費する。
   * @returns 履歴を戻した場合は true（戻す先が無い場合は false）
   */
  function requestClose(): boolean {
    if (!isCurrent()) return false;
    history.back();
    return true;
  }

  return { isCurrent, open, requestClose };
}
