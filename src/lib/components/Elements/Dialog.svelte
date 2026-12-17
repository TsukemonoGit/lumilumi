<script lang="ts">
  import { untrack, type Snippet } from "svelte";
  import { fade } from "svelte/transition";
  import type { Writable } from "svelte/store";
  import { createHistoryDialog } from "#lib/func/historyDialog.ts";
  import { portal } from "#lib/func/portal.ts";
  import { focusTrap } from "#lib/func/focusTrap.ts";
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

  const dialog = createHistoryDialog(() => id);
  // 開閉の正は履歴（page.state）。ここから表示状態を導出する。
  const isOpen = $derived(dialog.isOpen());

  function requestClose() {
    dialog.requestClose();
  }

  // 外部 open ストア → 履歴
  $effect(() => {
    if (!open) return;
    return open.subscribe((value) => {
      untrack(() => {
        if (value === dialog.isOpen()) return;
        if (value) dialog.open();
        else dialog.requestClose();
      });
    });
  });

  // 履歴 → 外部 open ストア
  let wasOpen = false;
  $effect(() => {
    if (!open) return;
    if (isOpen) {
      wasOpen = true;
      if (!$open) $open = true;
      return;
    }
    if (wasOpen) {
      wasOpen = false;
      if ($open) $open = false;
    }
  });

  function onKeydown(event: KeyboardEvent) {
    if (event.key !== "Escape" || !isOpen) return;
    event.preventDefault();
    requestClose();
  }
</script>

<svelte:window onkeydown={onKeydown} />

<!--Dialog.svelte-->

{#if isOpen}
  <div use:portal use:focusTrap class="fixed inset-0" style:z-index={zIndex}>
    <!-- オーバーレイ -->
    <button
      type="button"
      aria-label="close"
      data-focus-trap-ignore
      class="fixed inset-0 bg-black/50"
      onclick={() => closeOnOutsideClick && requestClose()}
      transition:fade={{ duration: 150 }}
    ></button>

    <!-- ダイアログコンテンツ -->
    <div
      role="dialog"
      aria-modal="true"
      class={[
        "fixed left-1/2 top-1/2 max-h-[90vh] w-[calc(min(96vw,720px))] -translate-x-1/2 -translate-y-1/2 rounded-xl bg-neutral-900 p-2 sm:p-6 shadow-lg overflow-hidden flex flex-col",
        contentClass,
      ]}
      style:z-index={zIndex}
    >
      <!-- ヘッダー -->
      <h2 class="m-0 text-lg font-medium">
        {dialogTitle}
      </h2>

      <!-- メインコンテンツ -->
      <div class="flex-1 overflow-auto">
        {@render main?.()}
      </div>

      <!-- フッター -->
      <div class="mt-4 flex justify-end gap-4">
        <button
          onclick={requestClose}
          class="inline-flex h-8 items-center justify-center rounded-sm
                 bg-zinc-100 px-4 font-medium leading-none text-zinc-600"
        >
          Close
        </button>
      </div>

      <!-- 閉じるボタン -->
      <CloseButton
        onclick={requestClose}
        zIndex={zIndex + 1}
        ariaLabel="close"
      />
    </div>
  </div>
{/if}
