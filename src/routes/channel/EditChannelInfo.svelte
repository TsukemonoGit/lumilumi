<script lang="ts">
  import { Plus, Minus } from "@lucide/svelte";
  import { fade } from "svelte/transition";
  import { t as _ } from "@konemono/svelte5-i18n";
  import * as Nostr from "nostr-typedef";
  import {
    defaultRelays,
    nowProgress,
    queryClient,
  } from "#lib/stores/stores.ts";
  import { clientTag } from "#lib/func/constants.ts";
  import InputImageFromFile from "../[npub=npub]/profile/InputImageFromFile.svelte";
  import { lumiSetting } from "#lib/stores/globalRunes.svelte.ts";
  import { getRelayById } from "#lib/func/nostr.ts";
  import { formatToEventPacket, generateResultMessage } from "#lib/func/util.ts";

  import type { Writable } from "svelte/store";
  import { untrack } from "svelte";
  import type { ChannelData } from "#lib/types.ts";
  import { createHistoryDialog } from "#lib/func/historyDialog.ts";
  import { portal } from "#lib/func/portal.ts";
  import { focusTrap } from "#lib/func/focusTrap.ts";
  import { safePublishEvent } from "#lib/func/publishError.ts";
  import CloseButton from "#lib/components/Elements/CloseButton.svelte";
  import { addToast } from "#lib/components/Elements/Toast.svelte";

  interface Props {
    editChannelDataOpen: Writable<boolean>;
    heyaId: string;
    note: Nostr.Event; //kind40か41
    channelData: ChannelData;
  }
  let {
    editChannelDataOpen = $bindable(),
    heyaId,
    note,
    channelData,
  }: Props = $props();

  // フォームの状態を管理
  let channelName = $derived(channelData.name);
  let channelAbout = $derived(channelData.about || "");
  let channelPicture = $derived(channelData.picture || "");
  let categories = $derived(
    (note?.tags || []).reduce<{ value: string }[]>((a, b) => {
      if (b[0] === "t") {
        return [...a, { value: b[1] }];
      } else {
        return a;
      }
    }, []),
  );
  let addToList = $state(true);
  let error = $state("");
  // 同じチャンネル編集ダイアログが複数マウントされるため、チャンネルごとに ID を分ける
  const dialogId = $derived(`editChannelInformation:${heyaId}`);
  const dialog = createHistoryDialog(() => dialogId);
  const isOpen = $derived(dialog.isOpen());

  // 外部（メニュー等）からのオープン要求
  $effect(() => {
    return editChannelDataOpen.subscribe((value) => {
      if (!value) return;
      untrack(() => {
        addToList = true;
        error = "";
        dialog.open();
      });
    });
  });

  // 履歴から閉じられたら外部 store も閉じる
  let wasOpen = false;
  $effect(() => {
    if (isOpen) {
      wasOpen = true;
      return;
    }
    if (!wasOpen) return;
    wasOpen = false;
    if ($editChannelDataOpen) $editChannelDataOpen = false;
  });
  // カテゴリー追加
  const addCategory = () => {
    categories = [...categories, { value: "" }];
  };

  // カテゴリー削除
  const removeCategory = (index: number) => {
    categories = categories.filter((_, i) => i !== index);
  };

  // カテゴリー更新
  const updateCategory = (index: number, value: string) => {
    categories = categories.map((cat, i) => i === index ? { value } : cat);
  };

  // チャンネル作成処理
  const createChannel = async () => {
    if (!channelName.trim()) {
      error = `${$_("channel.create.errorNameRequired")}`;
      return;
    }

    $nowProgress = true;
    error = "";

    try {
      // チャンネルメタデータの作成
      const channelMetadata = {
        name: channelName.trim(),
        about: channelAbout.trim(),
        picture: channelPicture.trim(),
        relays: Object.keys($defaultRelays)
          .filter((relay) => !relay.startsWith("ws://"))
          .slice(0, 6),
      };
      const relayhint = getRelayById(note.id);
      // tags の作成
      const tags: string[][] = [
        ["e", heyaId, relayhint, "root", note?.pubkey || ""],
      ];

      // カテゴリータグを追加
      categories.forEach((cat) => {
        if (cat.value.trim()) {
          tags.push(["t", cat.value.trim()]);
        }
      });

      if (lumiSetting.value.addClientTag) {
        // クライアントタグを追加
        tags.push(clientTag);
      }

      // 新しいイベントを作成（実際のアプリに合わせて調整）
      const newChannelEvent: Nostr.EventParameters = {
        kind: 41,
        content: JSON.stringify(channelMetadata),
        tags: $state.snapshot(tags),
        created_at: Math.floor(Date.now() / 1000),
      };

      console.log("Creating channel:", newChannelEvent);
      const result = await safePublishEvent(newChannelEvent);
      if ("errorCode" in result) {
        if (result.isCanceled) {
          return; // キャンセル時は何もしない
        }
        addToast({
          data: {
            title: "Error",
            description: $_(result.errorCode),
            color: "bg-red-500",
          },
        });
        return;
      }
      // 成功時の処理
      const { event: ev, res } = result;
      const isSuccess = res.filter((item) => item.ok).map((item) => item.from);
      const isFailed = res.filter((item) => !item.ok).map((item) => item.from);
      const message = generateResultMessage(isSuccess, isFailed);
      addToast({
        data: {
          title: isSuccess.length > 0 ? "Success" : "Failed",
          description: message,
          color: isSuccess.length > 0 ? "bg-green-500" : "bg-red-500",
        },
      });
      queryClient.setQueryData(
        ["channel", "kind41", heyaId],
        formatToEventPacket(ev),
      );
      // 完了メッセージと画面遷移
      //alert($_("channel.create.success"));

      // ダイアログを閉じる（履歴も消費する）
      requestClose();

      // 作成したチャンネルページに遷移する場合（オプション）
      // window.location.href = `/channel/${nip19.noteEncode(mockEventId)}`;
    } catch (err) {
      console.error("チャンネル作成エラー:", err);
      error = `${$_("channel.create.error")}`;
    } finally {
      $nowProgress = false;
    }
  };

  // UI（キャンセル・×・Esc）からの閉じる要求
  const requestClose = () => {
    dialog.requestClose();
  };

  function onKeydown(event: KeyboardEvent) {
    if (event.key !== "Escape" || !isOpen) return;
    event.preventDefault();
    requestClose();
  }
</script>

<svelte:window onkeydown={onKeydown} />

{#if isOpen}
  <div use:portal use:focusTrap>
    <div
      class={`fixed inset-0 bg-black/50`}
      style={`z-index:10`}
      transition:fade={{ duration: 150 }}
    ></div>
    <div
      role="dialog"
      aria-modal="true"
      class={`fixed left-1/2 top-1/2 max-h-[90vh] w-[calc(min(96vw,720px))]
                 -translate-x-1/2 -translate-y-1/2 rounded-xl bg-neutral-900
                 p-2 sm:p-6 shadow-lg overflow-hidden grid grid-rows-[auto_1fr_auto]`}
      style={`z-index:10`}
    >
      <h2 class="m-0 text-lg font-medium mb-4">
        {$_("channel.edit.title")}
      </h2>

      <div class="overflow-y-auto px-1">
        {#if error}
          <div
            class="bg-red-900/30 border border-red-500 rounded-md p-3 mb-4 text-red-200"
          >
            {error}
          </div>
        {/if}

        <!-- name -->

        <label class="block text-neutral-300 mb-4"
          >{$_("channel.create.name")} *
          <input
            type="text"
            bind:value={channelName}
            class="w-full bg-neutral-800 border border-neutral-700 rounded-md p-2 text-white"
            placeholder={$_("channel.create.namePlaceholder")}
          /></label
        >

        <!-- about -->

        <label class="block text-neutral-300 mb-4"
          >{$_("channel.create.about")}
          <textarea
            bind:value={channelAbout}
            class="w-full bg-neutral-800 border border-neutral-700 rounded-md p-2 text-white min-h-24 resize-y"
            placeholder={$_("channel.create.aboutPlaceholder")}
          ></textarea>
        </label>

        <!-- picture -->

        <label class="flex mb-2 items-end justify-between"
          >{$_("channel.create.picture")}

          <InputImageFromFile bind:inputText={channelPicture} />
        </label>
        <div class="flex gap-2 sm:flex-row flex-col mb-2">
          <input
            type="text"
            bind:value={channelPicture}
            class="flex-1 bg-neutral-800 border border-neutral-700 rounded-md p-2 text-white h-fit"
            placeholder="https://..."
          />
          <div
            class="w-24 h-24 bg-neutral-800 border border-neutral-700 rounded-md overflow-hidden flex items-center justify-center"
          >
            {#if channelPicture}
              <img
                src={channelPicture}
                alt="Preview"
                class="max-w-full max-h-full object-cover"
              />{:else}<span class="text-neutral-600">Preview</span>
            {/if}
          </div>
        </div>

        <!-- category -->

        <label class="block text-neutral-300 mb-6"
          >{$_("channel.create.categories")}
          {#each categories as category, index}
            <div class="flex gap-2 mb-2 text-neutral-100">
              <input
                type="text"
                value={category.value}
                oninput={(e) =>
                  updateCategory(index, (e.target as HTMLInputElement)?.value)}
                class="flex-1 bg-neutral-800 border border-neutral-700 rounded-md p-2 text-white"
                placeholder={$_("channel.create.categoryPlaceholder")}
              />
              <button
                onclick={() => removeCategory(index)}
                disabled={categories.length === 1}
                class="p-2 bg-red-900/20 border border-red-500 rounded-md disabled:opacity-50"
                aria-label="Remove category"
              >
                <Minus size={18} />
              </button>
            </div>
          {/each}
          <button
            onclick={addCategory}
            class="p-2 bg-green-900/20 border border-green-500 rounded-md flex items-center mt-2"
          >
            <Plus size={18} class="mr-1" />
            {$_("channel.create.addCategory")}
          </button>
        </label>
      </div>

      <div class="mt-6 flex justify-end gap-4">
        <!-- キャンセル -->
        <button
          onclick={requestClose}
          class="inline-flex h-10 items-center justify-center rounded-md
                    bg-neutral-800 border border-neutral-700 px-4 font-medium leading-none text-white"
        >
          {$_("common.cancel")}
        </button>

        <!-- 作成 -->
        <button
          onclick={createChannel}
          disabled={$nowProgress}
          class="inline-flex h-10 items-center justify-center rounded-md
                    bg-magnum-600 hover:bg-magnum-700 px-6 font-medium leading-none text-white
                    disabled:bg-magnum-800 disabled:opacity-70"
        >
          {$_("channel.edit.submit")}
        </button>
      </div>
      <CloseButton ariaLabel="close" onclick={requestClose} />
    </div>
  </div>
{/if}
