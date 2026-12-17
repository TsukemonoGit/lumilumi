<script lang="ts">
  import { page } from "$app/state";
  import { modalState, type ModalState } from "#lib/stores/stores.ts";
  import { onDestroy, untrack } from "svelte";
  import { fade } from "svelte/transition";
  import { createHistoryDialog } from "#lib/func/historyDialog.ts";
  import { portal } from "#lib/func/portal.ts";
  import { focusTrap } from "#lib/func/focusTrap.ts";
  import CloseButton from "#lib/components/Elements/CloseButton.svelte";

  const id = "modal";
  const dialog = createHistoryDialog(id);
  const isOpen = $derived(dialog.isOpen());

  let modal: ModalState | null = $state(null);
  // 戻る/進むで同じ内容を再表示できるよう、履歴 state のキーごとに保持する
  const modalCache = new Map<string, ModalState>();
  let nextModalKey = 0;

  const cachedModal = $derived.by(() => {
    const key = page.state?.dialogOpen?.modalKey;
    return key ? (modalCache.get(key) ?? null) : null;
  });
  const activeModal = $derived(cachedModal ?? modal);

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
    if (!wasOpen) return;
    wasOpen = false;
    untrack(() => {
      modal = null;
      modalState.set({ isOpen: false, component: null, props: {} });
    });
  });

  // 履歴から開き直したが内容が見つからない場合（リロード後など）は
  // 見えないダイアログが操作を妨げないよう履歴を戻す
  $effect(() => {
    if (isOpen && !activeModal) {
      untrack(() => dialog.requestClose());
    }
  });

  // 外部からの開閉要求
  let unsubscribe = modalState.subscribe((state) => {
    if (state.isOpen) {
      const key = `modal-${++nextModalKey}`;
      modal = state;
      modalCache.set(key, state);
      dialog.open({ dialogOpen: { modalKey: key } });
    } else if (dialog.isOpen()) {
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

{#if isOpen && activeModal}
  <div use:portal use:focusTrap>
    <button
      type="button"
      aria-label="close"
      data-focus-trap-ignore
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
      <activeModal.component {...activeModal.props} />

      <CloseButton onclick={requestClose} ariaLabel="close" />
    </div>
  </div>
{/if}
