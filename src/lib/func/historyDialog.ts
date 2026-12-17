import { goto } from "$app/navigation";
import { page } from "$app/state";

/**
 * ダイアログの開閉をブラウザ履歴に紐づけるヘルパー。
 *
 * page.state.dialogOpen.stack が開いているダイアログ ID の一覧で、
 * これが開閉状態の唯一の正となる。
 * - 開く: まだ積まれていなければ shallow な履歴エントリを1つ積む
 * - 閉じる: 積んだ履歴エントリを history.back() で1つ消費する
 *
 * ネストしたダイアログはスタックに積まれるので、上のダイアログを閉じても
 * 下のダイアログは開いたままになり、戻る1回で必ず直近の1つだけが閉じる。
 */
export function createHistoryDialog(id: string | (() => string)) {
  const getId = typeof id === "function" ? id : () => id;

  // 連続操作で履歴を二重に積む/戻すのを防ぐ
  let opening = false;
  let closing = false;

  const stack = () => page.state?.dialogOpen?.stack ?? [];

  /** このダイアログが開いているか（page.state を直接読むので shallow popstate にも反応する） */
  const isOpen = () => stack().includes(getId());

  /** このダイアログが一番上（直近に開かれた）か */
  const isTop = () => stack().at(-1) === getId();

  async function open(state: App.PageState = {}) {
    if (opening) return;
    if (closing && isOpen()) return;
    closing = false;

    const current = stack();
    const already = current.includes(getId());
    // 既に別のダイアログの下にある場合は触らない
    if (already && !isTop()) return;

    opening = true;
    try {
      const next = already ? current : [...current, getId()];
      await goto(page.url.href, {
        shallow: true,
        replace: already,
        persistState: true,
        state: {
          ...page.state,
          ...state,
          dialogOpen: {
            ...page.state?.dialogOpen,
            ...state.dialogOpen,
            stack: next,
          },
        },
      });
    } finally {
      opening = false;
    }
  }

  /**
   * このダイアログの履歴エントリを消費する。
   * @returns 履歴を戻した場合は true（自分が一番上でない場合は false）
   */
  function requestClose(): boolean {
    if (closing || !isTop()) return false;

    closing = true;
    const unlock = () => {
      closing = false;
    };
    // 履歴移動が完了した時点でロックを解除する。
    // 固定時間で解除すると、戻った直後に「進む」で開き直した際に
    // すぐ閉じられなくなるため。
    window.addEventListener("popstate", unlock, { once: true });
    try {
      history.back();
    } catch (error) {
      window.removeEventListener("popstate", unlock);
      closing = false;
      throw error;
    }
    return true;
  }

  return { isOpen, open, requestClose };
}
