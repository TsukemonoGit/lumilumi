import { goto } from "$app/navigation";
import { page } from "$app/state";
import { onDestroy } from "svelte";

import { createDialogOwnership } from "./historyDialogOwnership.ts";

// 同じ ID のダイアログが複数マウントされても、描画・操作するのは
// 所有権を取得した1インスタンスだけにする。
const ownership = createDialogOwnership();

/**
 * ダイアログの開閉をブラウザ履歴に紐づけるヘルパー。
 * コンポーネント初期化時に呼ぶこと（破棄時に所有権を解放するため）。
 *
 * page.state.dialogOpen.stack が開いているダイアログ ID の一覧で、
 * これが開閉状態の唯一の正となる。
 * - 開く: まだ積まれていなければ shallow な履歴エントリを1つ積む
 * - 閉じる: 積んだ履歴エントリを history.back() で1つ消費する
 *
 * ネストしたダイアログはスタックに積まれるので、上のダイアログを閉じても
 * 下のダイアログは開いたままになり、戻る1回で必ず直近の1つだけが閉じる。
 *
 * 同じ ID のインスタンスが複数ある場合（例: チャンネル編集ダイアログの
 * 中にある同じチャンネルのメニューから、同じ編集ダイアログがもう1つ
 * マウントされる場合）は、開いたインスタンスだけが描画と閉じる操作を
 * 担当する。所有権のないインスタンスは isOpen が false になり、
 * requestClose も効かないので、内側のインスタンスが開いた直後の
 * ダイアログを閉じてしまうことはない。
 */
export function createHistoryDialog(id: string | (() => string)) {
  const getId = typeof id === "function" ? id : () => id;

  // このインスタンスを識別するトークンと、所有権を取得した ID
  const token = {};
  let claimedId: string | undefined;

  // 連続操作で履歴を二重に積む/戻すのを防ぐ
  let opening = false;
  let closing = false;

  const stack = () => page.state?.dialogOpen?.stack ?? [];

  function releaseClaim() {
    if (claimedId !== undefined) {
      ownership.release(claimedId, token);
      claimedId = undefined;
    }
  }

  // ID が変わったら古い ID の所有権を解放する
  function releaseStaleClaim(currentId: string) {
    if (claimedId !== undefined && claimedId !== currentId) {
      releaseClaim();
    }
  }

  onDestroy(releaseClaim);

  /**
   * このダイアログが開いているか（page.state を直接読むので shallow popstate にも反応する）。
   * 同じ ID の複数インスタンスのうち、所有権を持つものだけが true になる。
   * リロードや「進む」で履歴から復元された場合は、最初に評価された
   * インスタンスが所有権を取得して描画を担当する。
   */
  const isOpen = () => {
    const currentId = getId();
    releaseStaleClaim(currentId);

    if (!stack().includes(currentId)) {
      // 閉じられたら所有権を解放し、次に開くインスタンスに譲る
      releaseClaim();
      return false;
    }
    if (ownership.claim(currentId, token)) {
      claimedId = currentId;
      return true;
    }
    return false;
  };

  /** このダイアログが一番上（直近に開かれた）か */
  const isTop = () => stack().at(-1) === getId();

  async function open(state: App.PageState = {}) {
    if (opening) return;

    const currentId = getId();
    releaseStaleClaim(currentId);

    // 既に別のインスタンスが所有している（開いている、または開く途中）場合は触らない
    if (!ownership.claim(currentId, token)) return;
    claimedId = currentId;

    if (closing && isOpen()) return;
    closing = false;

    const current = stack();
    const already = current.includes(currentId);
    // 既に別のダイアログの下にある場合は触らない
    if (already && !isTop()) return;

    opening = true;
    try {
      const next = already ? current : [...current, currentId];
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
    } catch (error) {
      // 開けなかった場合は所有権を残さない
      if (!stack().includes(currentId)) {
        releaseClaim();
      }
      throw error;
    } finally {
      opening = false;
    }
  }

  /**
   * このダイアログの履歴エントリを消費する。
   * 所有権を持つインスタンスだけが閉じられる。
   * @returns 履歴を戻した場合は true（自分が一番上でない場合は false）
   */
  function requestClose(): boolean {
    if (ownership.ownerOf(getId()) !== token) return false;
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
