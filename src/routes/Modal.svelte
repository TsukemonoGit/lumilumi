<script lang="ts">
  import { modalState, type ModalState } from "#lib/stores/stores.ts";
  import { onDestroy, untrack } from "svelte";

  import { createDialog, melt } from "@melt-ui/svelte";

  import { fade } from "svelte/transition";
  import { afterNavigate } from "$app/navigation";
  import { page } from "$app/state";
  import { createHistoryDialog } from "#lib/func/historyDialog.ts";
  import CloseButton from "#lib/components/Elements/CloseButton.svelte";

  const id = "modal";
  const dialog = createHistoryDialog(id);

  // 閉じる要求が進行中かどうか（戻る連打で二重に history.back しない）
  let closing = false;
  // 開く要求が進行中かどうか（連続オープンで履歴を二重に積まない）
  let opening = false;
  // 開く要求の世代管理（開いている途中で閉じられた場合は開き直さない）
  let openToken = 0;

  // UI（閉じるボタン・オーバーレイ・Esc）からの閉じる要求
  function requestClose() {
    if (closing) return;

    // 進行中のオープンがあれば取り消す
    openToken++;

    if (dialog.requestClose()) {
      closing = true;
      // 何らかの理由で履歴が戻らなかった場合に備えてロックを解除する
      setTimeout(() => (closing = false), 1000);
      return;
    }

    $dialogOpen = false;
  }

  const {
    elements: { overlay, content, close, portalled },
    states: { open: dialogOpen },
  } = createDialog({
    forceVisible: true,
    onOpenChange: ({ curr, next }) => {
      // melt-ui 起点の閉じる操作（Esc・外側クリック・$close）は
      // 履歴を戻す形に変換する。履歴が戻るまで開いたままにする。
      if (!next && dialog.isCurrent()) {
        requestClose();
        return curr;
      }
      return next;
    },
  });

  // ダイアログを開く際に新しい履歴エントリを作成
  async function openDialogWithHistory() {
    if (opening) return;
    opening = true;
    const token = ++openToken;
    try {
      await dialog.open();
    } finally {
      opening = false;
    }

    // 開いている間に閉じられた / 別の遷移が起きた場合は、積んだ履歴を戻す
    if (token !== openToken) {
      dialog.requestClose();
    }
  }

  let modal: ModalState | null = $state(null);

  // 履歴がこのモーダルのエントリのときに開く
  // （閉じる判定は afterNavigate 側で行う。別ダイアログが上に積まれた場合に
  //   閉じてしまわないようにするため）
  $effect(() => {
    const isDialog = page.state?.dialogOpen?.id === id;
    if (isDialog && modal) $dialogOpen = true;
  });

  // 履歴が戻って、このモーダルのエントリでなくなったら閉じる。
  // - popstate（ブラウザバック / UIからの requestClose による back）は常に判定する
  // - 通常のページ遷移では、shallow でないときだけ閉じる
  afterNavigate((navigate) => {
    if (navigate.type === "enter") return;

    const isPopstate = navigate.type === "popstate";
    const isRealNavigation = !navigate.shallow && !isPopstate;
    if (!isPopstate && !isRealNavigation) return;

    if (page.state?.dialogOpen?.id !== id && $dialogOpen) {
      untrack(() => {
        openToken++;
        $dialogOpen = false;
      });
    }
  });

  // 閉じたあとの後始末
  $effect(() => {
    if ($dialogOpen) return;
    closing = false;
    untrack(() => {
      if (!modal) return;
      modal = null;
      modalState.set({ isOpen: false, component: null, props: {} });
    });
  });

  let unsubscribe = modalState.subscribe((state) => {
    if (state.isOpen) {
      modal = state;
      openDialogWithHistory();
    } else if (modal) {
      // 外部から閉じられた場合も履歴を消費する
      requestClose();
    }
  });

  onDestroy(() => {
    unsubscribe();
  });
</script>

{#if $dialogOpen && modal}
  <div class="" use:melt={$portalled}>
    <div
      use:melt={$overlay}
      class={`fixed inset-0  bg-black/50`}
      style={`z-index:9999`}
      transition:fade={{ duration: 150 }}
    ></div>
    <div
      class={`fixed left-1/2 top-1/2  max-h-[90vh] w-[calc(min(96vw,720px))] 
              -translate-x-1/2 -translate-y-1/2 rounded-xl bg-neutral-900
              p-2 sm:p-6 shadow-lg overflow-hidden grid grid-rows-[auto_1fr_auto]`}
      style={`z-index:9999`}
      use:melt={$content}
    >
      <modal.component {...modal.props} />

      <CloseButton useMelt={$close} ariaLabel="close" />
    </div>
  </div>
{/if}
