<script lang="ts">
  import { modalState, type ModalState } from "#lib/stores/stores.ts";
  import { onDestroy, untrack } from "svelte";
  import { fade } from "svelte/transition";
  import { createHistoryDialog } from "#lib/func/historyDialog.ts";
  import { portal } from "#lib/func/portal.ts";
  import CloseButton from "#lib/components/Elements/CloseButton.svelte";

  const id = "modal";
  const dialog = createHistoryDialog(id);
  const isOpen = $derived(dialog.isOpen());

  let modal: ModalState | null = $state(null);

  function requestClose() {
    dialog.requestClose();
  }

  // 履歴から閉じられたらモーダルの内容を破棄する
  let wasOpen = false;
  $effect(() => {
    if (isOpen) {
      wasOpen = true;
      return;
    }
    if (!wasOpen || !modal) return;
    wasOpen = false;
    untrack(() => {
      modal = null;
      modalState.set({ isOpen: false, component: null, props: {} });
    });
  });

  // 外部からの開閉要求
  let unsubscribe = modalState.subscribe((state) => {
    if (state.isOpen) {
      modal = state;
      dialog.open();
    } else if (modal) {
      dialog.requestClose();
    }
  });

  onDestroy(() => {
    unsubscribe();
  });

  function onKeydown(event: KeyboardEvent) {
    if (event.key !== "Escape" || !isOpen) return;
    event.preventDefault();
    requestClose();
  }
</script>

<svelte:window onkeydown={onKeydown} />

{#if isOpen && modal}
  <div use:portal>
    <button
      type="button"
      aria-label="close"
      class="fixed inset-0 bg-black/50"
      style="z-index:9999"
      onclick={requestClose}
      transition:fade={{ duration: 150 }}
    ></button>
    <div
      role="dialog"
      aria-modal="true"
      class="fixed left-1/2 top-1/2 max-h-[90vh] w-[calc(min(96vw,720px))]
              -translate-x-1/2 -translate-y-1/2 rounded-xl bg-neutral-900
              p-2 sm:p-6 shadow-lg overflow-hidden grid grid-rows-[auto_1fr_auto]"
      style="z-index:9999"
    >
      <modal.component {...modal.props} />

      <CloseButton onclick={requestClose} ariaLabel="close" />
    </div>
  </div>
{/if}
