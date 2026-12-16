<script lang="ts">
  import { createDialog, melt } from "@melt-ui/svelte";
  import { tick, untrack, type Snippet } from "svelte";
  import { fade } from "svelte/transition";
  import type { Writable } from "svelte/store";
  import { afterNavigate } from "$app/navigation";
  import { page } from "$app/state";
  import { createHistoryDialog } from "#lib/func/historyDialog.ts";
  import CloseButton from "./CloseButton.svelte";

  interface Props {
    dialogTitle?: string;
    main?: Snippet;
    open?: Writable<boolean>;
    zIndex?: number;
    id: string;
    closeOnOutsideClick?: boolean;
    contentClass?: string;
  }

  let {
    open = $bindable(),
    dialogTitle = "",
    main,
    zIndex = 10,
    id,
    contentClass = "",
    closeOnOutsideClick = true,
  }: Props = $props();

  let scrollContainer: HTMLDivElement | null = $state(null);

  const dialog = createHistoryDialog(() => id);

  // 閉じる/開く要求が進行中かどうか（連打で二重に history 操作しない）
  let closing = false;
  let opening = false;
  // 開く要求の世代管理（開いている途中で閉じられた場合に開き直さない）
  let openToken = 0;
  // 内部から open ストアを更新する際に購読側の二重処理を防ぐ
  let syncingOpen = false;

  function setOpenStore(value: boolean) {
    if (!open) return;
    syncingOpen = true;
    $open = value;
    syncingOpen = false;
  }

  // ローカル状態だけを閉じる（実際のクローズ後の後始末は effect 側）
  function closeDialog() {
    $dialogOpen = false;
    openToken++;
    closing = false;
    // 外部 open ストアへも閉じたことを伝える（購読側の再処理は防ぐ）
    setOpenStore(false);
  }

  // UI（閉じるボタン・外側クリック・Esc）や外部 open ストアからの閉じる要求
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

    closeDialog();
  }

  const {
    elements: { overlay, content, title, close, portalled },
    states: { open: dialogOpen },
  } = createDialog({
    forceVisible: true,
    //svelte-ignore state_referenced_locally
    closeOnOutsideClick,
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

  const resetScrollPosition = () => {
    /*  if (scrollContainer) {
      scrollContainer.scrollTop = 0;
    } */
  };

  const openDialog = async () => {
    if (opening) return;
    opening = true;
    const token = ++openToken;
    try {
      await dialog.open();
      if (token !== openToken) return;
      if (dialog.isCurrent()) {
        $dialogOpen = true;
      }
    } finally {
      opening = false;
    }
  };

  // ダイアログ開放時のスクロール位置リセット
  $effect(() => {
    if ($dialogOpen && scrollContainer) {
      untrack(async () => {
        await tick();
        resetScrollPosition();
      });
    }
  });

  // 外部からのダイアログ制御
  //初回subscribeのコールバックを無視
  $effect(() => {
    if (!open) return;

    let initial = true;
    return open.subscribe((value) => {
      if (initial) {
        initial = false;
        return;
      }
      if (syncingOpen) return;

      if (value) {
        openDialog();
      } else {
        requestClose();
      }
    });
  });

  // 履歴が戻って、このダイアログの履歴エントリでなくなったら閉じる。
  // - popstate（ブラウザバック / UIからの requestClose による back）は常に判定する
  // - 通常のページ遷移では、shallow でないときだけ閉じる
  //   （shallow は別ダイアログの push / replace なので、このダイアログは閉じない）
  afterNavigate((navigate) => {
    if (navigate.type === "enter") return;

    const isPopstate = navigate.type === "popstate";
    const isRealNavigation = !navigate.shallow && !isPopstate;
    if (!isPopstate && !isRealNavigation) return;

    const isDialog = page.state?.dialogOpen?.id === id;
    if (!isDialog && $dialogOpen) {
      untrack(() => closeDialog());
    }
  });
</script>

<!--Dialog.svelte-->

{#if $dialogOpen}
  <div use:melt={$portalled}>
    <!-- オーバーレイ -->
    <div
      use:melt={$overlay}
      class="fixed inset-0 bg-black/50"
      style:z-index={zIndex}
      transition:fade={{ duration: 150 }}
    ></div>

    <!-- ダイアログコンテンツ -->
    <div
      use:melt={$content}
      class={[
        "fixed left-1/2 top-1/2 max-h-[90vh] w-[calc(min(96vw,720px))] -translate-x-1/2 -translate-y-1/2 rounded-xl bg-neutral-900 p-2 sm:p-6 shadow-lg overflow-hidden flex flex-col",
        contentClass,
      ]}
      style:z-index={zIndex}
    >
      <!-- ヘッダー -->
      <h2 use:melt={$title} class="m-0 text-lg font-medium">
        {dialogTitle}
      </h2>

      <!-- メインコンテンツ -->
      <div class="flex-1 overflow-auto" bind:this={scrollContainer}>
        {@render main?.()}
      </div>

      <!-- フッター -->
      <div class="mt-4 flex justify-end gap-4">
        <button
          use:melt={$close}
          class="inline-flex h-8 items-center justify-center rounded-sm
                 bg-zinc-100 px-4 font-medium leading-none text-zinc-600"
        >
          Close
        </button>
      </div>

      <!-- 閉じるボタン --><CloseButton
        useMelt={$close}
        zIndex={zIndex + 1}
        ariaLabel="close"
      />
    </div>
  </div>
{/if}
