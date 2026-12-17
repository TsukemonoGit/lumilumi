<script lang="ts">
  import { t as _ } from "@konemono/svelte5-i18n";
  import { untrack } from "svelte";
  import type { Writable } from "svelte/store";
  import { fade } from "svelte/transition";
  import * as Nostr from "nostr-typedef";
  import { latest, type EventPacket } from "rx-nostr";
  import { usePromiseReq } from "#lib/func/nostr.ts";
  import { nowProgress, queryClient } from "#lib/stores/stores.ts";
  import { pipe } from "rxjs";
  import ChannelMetadata from "#lib/components/NostrElements/kindEvents/ChannelMetadata.svelte";
  import * as nip19 from "nostr-tools/nip19";
  import type { QueryKey } from "@tanstack/svelte-query";
  import { formatToEventPacket, generateResultMessage } from "#lib/func/util.ts";
  import { createHistoryDialog } from "#lib/func/historyDialog.ts";
  import { portal } from "#lib/func/portal.ts";
  import { focusTrap } from "#lib/func/focusTrap.ts";
  import { lumiSetting } from "#lib/stores/globalRunes.svelte.ts";
  import { safePublishEvent } from "#lib/func/publishError.ts";
  import CloseButton from "#lib/components/Elements/CloseButton.svelte";
  import EmptyListCard from "#lib/components/NostrElements/kindEvents/layout/EmptyListCard.svelte";
  import { encodetoNote } from "#lib/func/encode.ts";
  import ChannelMetadataLayout from "#lib/components/NostrElements/kindEvents/ChannelMetadataLayout.svelte";
  import ChannelEllipsisMenu from "#lib/components/NostrElements/kindEvents/ChannelEllipsisMenu.svelte";
  import { addToast } from "#lib/components/Elements/Toast.svelte";

  interface Props {
    editChannelListOpen: Writable<boolean>;
    heyaId: string;
  }
  let { editChannelListOpen = $bindable(), heyaId }: Props = $props();
  let querykey: QueryKey = $derived(["kind10005", lumiSetting.value.pubkey]);
  let kind10005: Nostr.Event | undefined = $state();

  // 同じチャンネル編集ダイアログが複数マウントされるため、チャンネルごとに ID を分ける
  const dialogId = $derived(`editChannelList:${heyaId}`);
  const dialog = createHistoryDialog(() => dialogId);
  const isOpen = $derived(dialog.isOpen());
  let includeHeyaId = $state(false);

  // UI（×・Esc）からの閉じる要求
  const requestClose = () => {
    dialog.requestClose();
  };

  function onKeydown(event: KeyboardEvent) {
    if (event.key !== "Escape" || !isOpen) return;
    event.preventDefault();
    requestClose();
  }

  // 外部（メニュー等）からのオープン要求。
  // false で閉じることはしない。開閉の正は履歴側で、store は
  // 履歴から閉じられたときに下の effect で false に戻される。
  // （同じチャンネルのインスタンスがダイアログ内にマウントされたときに
  // false の初期値で開いているダイアログを閉じてしまうのを防ぐ）
  $effect(() => {
    return editChannelListOpen.subscribe((value) => {
      if (!value) return;
      untrack(() => {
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
    if ($editChannelListOpen) $editChannelListOpen = false;
  });

  // 開いたら最新の10005を取得する
  $effect(() => {
    if (!isOpen) return;
    untrack(async () => {
      $nowProgress = true;
      try {
        kind10005 = await getNewestData();
        includeHeyaId = !!kind10005?.tags.find(
          (tag) => tag[0] === "e" && tag[1] === heyaId,
        );
      } finally {
        $nowProgress = false;
      }
    });
  });

  async function getNewestData(): Promise<Nostr.Event | undefined> {
    const kind10005data: EventPacket | undefined =
      queryClient.getQueryData(querykey);
    console.log(kind10005data);
    const newKind10005: EventPacket[] = await usePromiseReq(
      {
        filters: [
          { kinds: [10005], authors: [lumiSetting.value.pubkey], limit: 1 },
        ],
        operator: pipe(latest()),
      },
      undefined,
      3000,
    );
    console.log(newKind10005);
    const hasNew = newKind10005 && newKind10005.length > 0;
    const isNewer =
      hasNew &&
      (!kind10005data ||
        newKind10005[0]?.event?.created_at > kind10005data?.event?.created_at);

    if (isNewer) {
      const newData = newKind10005[0].event;
      queryClient.setQueryData(querykey, newKind10005[0]); //EventPacketで保存
      return newData;
    } else if (kind10005data) {
      return kind10005data.event;
    }
    return undefined;
  }
  async function updateChannelList() {
    $nowProgress = true;

    // 新しいタグリストを作成
    let newTags: string[][] = kind10005 ? [...kind10005.tags] : [];

    if (includeHeyaId) {
      // 既に含まれている場合は削除
      newTags = newTags.filter((tag) => !(tag[0] === "e" && tag[1] === heyaId));
    } else {
      // 含まれていない場合は追加
      newTags.push(["e", heyaId]);
    }

    // 新しいイベントを作成
    const newEvent: Nostr.EventParameters = {
      kind: 10005,
      content: "",
      tags: $state.snapshot(newTags),
      created_at: Math.floor(Date.now() / 1000),
    };

    try {
      // イベントを送信する処理（実際のアプリケーションに合わせて実装）
      const result = await safePublishEvent(newEvent);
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
      console.log("イベントを送信:", ev);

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

      if (isSuccess.length > 0) {
        // 成功したら状態を更新
        kind10005 = ev;
        includeHeyaId = !includeHeyaId;
        queryClient.setQueryData(querykey, formatToEventPacket(kind10005));

        // ダイアログを閉じる（履歴も消費する）
        requestClose();
      }
    } catch (error) {
      console.error("イベント送信エラー:", error);
      // エラー処理
    } finally {
      $nowProgress = false;
    }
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
      <h2 class="m-0 text-lg font-medium">
        {$_("channel.menu.edit")}
      </h2>

      {#if $nowProgress}
        <span class="text-neutral-500">loading...</span>
      {:else}
        <div class="mt-2 mb-4">
          {#if includeHeyaId}
            <div class="p-3 bg-red-900/20 rounded-lg border border-red-500">
              <!-- 追加または削除しようとしている部屋ID -->
              <ChannelMetadata id={heyaId}>
                {#snippet channelMetadata(event)}
                  {#if event}
                    <ChannelMetadataLayout
                      mini={true}
                      handleClickToChannel={() => {}}
                      id={heyaId}
                      linkButtonTitle={`/channel/${nip19.noteEncode(heyaId)}`}
                      clickAction={false}
                      event={event}
                    />
                  {:else}
                    <EmptyListCard
                      handleClickToChannel={() => {}}
                      linkButtonTitle={`/channel/${nip19.noteEncode(heyaId)}`}
                      id={heyaId}
                    >
                      {encodetoNote(heyaId)}
                      {#snippet menu()}
                        <ChannelEllipsisMenu heyaId={heyaId} />
                      {/snippet}
                    </EmptyListCard>
                  {/if}
                {/snippet}
              </ChannelMetadata>

              <p class="mt-4">{$_("channel.menu.removeConfirm")}</p>
              <button
                class="mt-2 bg-red-600/90 hover:bg-red-700/90 text-white font-medium py-2 px-4 rounded-md"
                onclick={updateChannelList}
              >
                {$_("channel.menu.remove")}
              </button>
            </div>
          {:else}
            <div class="p-3 bg-green-900/30 rounded-lg border border-green-500">
              <!-- 追加または削除しようとしている部屋ID -->
              <ChannelMetadata id={heyaId}>
                {#snippet channelMetadata(event)}
                  {#if event}
                    <ChannelMetadataLayout
                      mini={true}
                      handleClickToChannel={() => {}}
                      id={heyaId}
                      linkButtonTitle={`/channel/${nip19.noteEncode(heyaId)}`}
                      clickAction={false}
                      event={event}
                    />
                  {:else}
                    <EmptyListCard
                      handleClickToChannel={() => {}}
                      linkButtonTitle={`/channel/${nip19.noteEncode(heyaId)}`}
                      id={heyaId}
                    >
                      {encodetoNote(heyaId)}
                      {#snippet menu()}
                        <ChannelEllipsisMenu heyaId={heyaId} />
                      {/snippet}
                    </EmptyListCard>
                  {/if}
                {/snippet}
              </ChannelMetadata>
              <p class="mt-4">{$_("channel.menu.addConfirm")}</p>
              <button
                class="mt-2 bg-green-600/90 hover:bg-green-700/90 text-white font-medium py-2 px-4 rounded-md"
                onclick={updateChannelList}
              >
                {$_("channel.menu.add")}
              </button>
            </div>
          {/if}
        </div>

        <!-- 現状のリスト状況を表示 -->
        <div class="mt-4">
          <p class="font-medium text-gray-300 mb-2">
            {$_("channel.menu.currentList")}
          </p>
          <div
            class="border border-magnum-500 rounded-lg divide-y divide-magnum-500 max-h-60 overflow-y-auto"
          >
            {#if !kind10005}
              No Channel List (kind:10005)
            {:else}
              {#each kind10005.tags.filter((tag) => tag[0] === "e") as [tag, id]}
                <ChannelMetadata id={id}>
                  {#snippet channelMetadata(event)}
                    {#if event}
                      <ChannelMetadataLayout
                        mini={true}
                        handleClickToChannel={() => {}}
                        id={id}
                        linkButtonTitle={`/channel/${nip19.noteEncode(id)}`}
                        clickAction={false}
                        event={event}
                      />
                    {:else}
                      <EmptyListCard
                        handleClickToChannel={() => {}}
                        linkButtonTitle={`/channel/${nip19.noteEncode(id)}`}
                        id={id}
                      >
                        {encodetoNote(id)}
                        {#snippet menu()}
                          <ChannelEllipsisMenu heyaId={id} />
                        {/snippet}
                      </EmptyListCard>
                    {/if}
                  {/snippet}
                </ChannelMetadata>
              {/each}{/if}
          </div>
        </div>
      {/if}

      <div class="mt-4 flex justify-end gap-4">
        <button
          onclick={requestClose}
          class="inline-flex h-8 items-center justify-center rounded-sm
                      bg-zinc-100 px-4 font-medium leading-none text-zinc-600 hover:bg-zinc-200"
        >
          {$_("common.close")}
        </button>
      </div>

      <CloseButton onclick={requestClose} ariaLabel="close" />
    </div>
  </div>
{/if}
