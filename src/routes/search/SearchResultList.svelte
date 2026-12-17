<script lang="ts">
  import { afterNavigate } from "$app/navigation";
  import { nowProgress, queryClient, tie } from "#lib/stores/stores.ts";

  import type { PromiseReqStatus } from "#lib/func/nostr.ts";
  import type { ReqStatus } from "#lib/types.ts";
  import { createQuery, type QueryKey } from "@tanstack/svelte-query";
  import { SkipForward, Triangle } from "@lucide/svelte";
  import type Nostr from "nostr-typedef";
  import {
    uniq,
    now,
    type EventPacket,
    type RxReq,
    type RxReqEmittable,
    type RxReqPipeable,
  } from "rx-nostr";
  import { onDestroy, onMount, untrack } from "svelte";
  import {
    firstLoadOlderEvents,
    loadOlderEvents,
    waitForRelayReady,
  } from "#lib/components/renderSnippets/nostr/timelineList.ts";
  import Metadata from "#lib/components/renderSnippets/nostr/Metadata.svelte";
  import { writable } from "svelte/store";
  import { userStatus, scanArray } from "#lib/stores/operators.ts";
  import { pipe } from "rxjs";
  import { displayEvents, lumiSetting } from "#lib/stores/globalRunes.svelte.ts";
  import { useSearchEventList } from "#lib/stores/useSearchEventList.ts";
  import {
    getNextViewIndex,
    isEndOfOlderEvents,
    isLoadMoreEnabled,
    mergeEventPackets,
    resolveLoadMoreUntil,
    shouldFetchOlder,
    sliceVisibleEvents,
    toFilteredEvents,
  } from "./searchResultLogic";
  import {
    getTimelineViewIndex,
    saveTimelineViewIndex,
  } from "#lib/func/timelineViewState.ts";

  const sift = 40; //スライドする量

  interface Props {
    queryKey: QueryKey;
    filters: Nostr.Filter[];
    viewIndex: number;
    amount: number;
    req: RxReq<"forward"> & RxReqEmittable & RxReqPipeable;
    relays?: string[];

    eventFilter?: (event: Nostr.Event) => boolean;
    error?: import("svelte").Snippet<[Error]>;
    nodata?: import("svelte").Snippet;
    loading?: import("svelte").Snippet;

    children?: import("svelte").Snippet<
      [{ events: Nostr.Event<number>[]; status: ReqStatus; len: number }]
    >;
  }
  let {
    queryKey,
    filters,
    viewIndex: initialViewIndex,
    amount,
    req,
    relays = undefined,

    eventFilter = () => true,
    error,
    loading,
    nodata,
    children,
  }: Props = $props();

  const viewStateKey = $derived(JSON.stringify([queryKey, filters]));
  let viewIndex = $state(
    untrack(
      () =>
        getTimelineViewIndex(JSON.stringify([queryKey, filters])) ??
        initialViewIndex,
    ),
  );

  function persistViewIndex() {
    saveTimelineViewIndex(viewStateKey, viewIndex);
  }

  let allUniqueEvents: Nostr.Event[] = [];
  let loadedEventCount = $state(0);
  const fetchAmount = 50;
  let isLoadingOlderEvents = false;
  let noMoreOlder = $state(false);
  const untilStatus = writable<ReqStatus>("loading");

  const loadMoreEnabled = $derived(
    isLoadMoreEnabled(noMoreOlder, loadedEventCount, viewIndex, amount),
  );

  const operator = pipe(
    tie,
    uniq(),
    userStatus(),
    /* reactionCheck(), */ scanArray(),
  );

  let result = $derived(
    filters[0].until === undefined
      ? //untilがなかったら、未来の投稿も取得するためのレックを発行
        useSearchEventList(
          queryKey,
          $state.snapshot(filters).map((f) => ({
            ...f,
            since: now() - 15 * 60,
          })),
          operator,
          req,
          relays,
        )
      : //untilがあったら、未来の投稿はいらないから初回はfirstLoadOlderEventsで取得する
        {
          data: undefined,
          status: untilStatus,
          error: undefined,
        },
  );
  let data = $derived(result.data);
  let status = $derived(result.status);
  let errorData = $derived(result.error);
  const olderQueryKey = $derived([...queryKey, "olderData"]);

  $effect(() => {
    // olderDataをqueryとして保持し、GCで消えないようにする
    createQuery({
      queryKey: olderQueryKey,
      queryFn: undefined,
      staleTime: Infinity,
      gcTime: Infinity,
      refetchOnWindowFocus: false,
      refetchOnMount: false,
    });
  });

  $effect(() => {
    if (($data && viewIndex >= 0) || !$nowProgress) {
      untrack(() => updateViewEvent());
    }
  });

  let isOnMount = false;

  onMount(async () => {
    if (!isOnMount) {
      await init();
    }
  });

  afterNavigate(async (navigate) => {
    // 画像モーダル等のshallowな遷移、または同一URLへのpopstate
    // （履歴stateの更新のみ）では再取得しない
    const sameUrl = navigate.from?.url.href === navigate.to?.url.href;
    if (navigate.shallow || (navigate.type === "popstate" && sameUrl)) return;

    if (navigate.type !== "form" && !isOnMount) {
      await init();
    }
  });

  function updateQueryDataForOlder(events: EventPacket[]) {
    queryClient.setQueryData<EventPacket[]>(
      [...queryKey, "olderData"],
      (oldData) => mergeEventPackets(oldData, events),
    );
  }

  async function init() {
    if (isOnMount) {
      return;
    }
    isOnMount = true;
    isLoadingOlderEvents = true;
    noMoreOlder = false;
    $nowProgress = true;

    try {
      const initialLoad = Math.max(fetchAmount, viewIndex + amount);
      const newFilters = $state.snapshot(
        filters.map((filter: Nostr.Filter) => ({
          ...filter,
          until: filter.until === undefined ? now() - 15 * 60 : filter.until,
          limit: Math.max(filter.limit ?? 0, initialLoad),
        })),
      );
      await waitForRelayReady({ maxWaitTime: 5000 }); // 最大5秒待つ
      const older = await firstLoadOlderEvents(
        initialLoad,
        newFilters,
        operator,
        relays,
        (partialData: EventPacket[]) => {
          if (partialData.length === 0) return;
          updateViewEvent(partialData);
        },
        5000,
      );

      if (older.length > 0) {
        queryClient.setQueryData([...queryKey, "olderData"], () => older);
      }
      untilStatus.set("success");
    } catch (e) {
      console.error("Failed to initialize search results:", e);
      untilStatus.set("error");
    } finally {
      isLoadingOlderEvents = false;
      isOnMount = false;
      $nowProgress = false;
      // 初回データが入った直後に、古いuntilTimeを参照したLoad moreが走らないよう
      // debounceを待たずに表示とallUniqueEventsを確定させる
      updateNow();
    }
  }

  const handleNext = async () => {
    if (isLoadingOlderEvents || $nowProgress) return;

    if (
      !noMoreOlder &&
      shouldFetchOlder(allUniqueEvents.length, viewIndex, amount, sift)
    ) {
      const olderData = queryClient.getQueryData<EventPacket[]>([
        ...queryKey,
        "olderData",
      ]);
      // 読み込み済みデータの最古を基準にする。until検索の場合は検索条件の
      // until を超えないように clamp し、データがなければ now() で代用せず
      // 何もしない（検索範囲の上限を壊さないため）。
      const until = resolveLoadMoreUntil(
        mergeEventPackets($data, olderData),
        filters[0]?.until,
      );

      if (until === undefined) return;

      isLoadingOlderEvents = true;
      $nowProgress = true;

      let requestStatus: PromiseReqStatus | undefined;

      try {
        const older = await loadOlderEvents(
          fetchAmount,
          filters,
          until,
          operator,
          relays,
          (partialData) => {
            if (partialData.length === 0) return;
            // 途中データは表示だけ更新する。viewIndex は取得完了後に
            // 重複排除後の件数を見て一度だけ進める（二重に進めない）。
            updateViewEvent(partialData);
          },
          5000,
          (status) => {
            requestStatus = status;
          },
        );

        if (older.length > 0) {
          updateQueryDataForOlder(older);
        }

        // 時間切れ・通信エラーでは「終端」と判断しない。
        // 正常完了（EOSE）で要求数未満だったときだけ、それ以上古い投稿が
        // ないと判断する。失敗時は noMoreOlder を立てず再試行できるようにする。
        if (isEndOfOlderEvents(requestStatus, older.length, fetchAmount)) {
          noMoreOlder = true;
        }
      } catch (e) {
        console.error("Failed to load older search results:", e);
      } finally {
        isLoadingOlderEvents = false;
        $nowProgress = false;
      }
    }

    // 実際に読み込めているイベント数から、次に進める量を決める。
    // 追加取得が0件のときに40進めて一覧が10件に減る、という挙動を防ぐ。
    const allEvents = collectAllEvents();
    viewIndex = getNextViewIndex(allEvents.length, viewIndex, amount, sift);
    persistViewIndex();
    updateNow();
  };

  const handlePrev = () => {
    if (viewIndex > 0) {
      viewIndex = Math.max(viewIndex - sift, 0);
      persistViewIndex();
    }
    updateNow();
  };

  let debounceTimer: NodeJS.Timeout | null = null;
  const DEBOUNCE_TIME = 200; // 200ミリ秒

  function updateViewEvent(partialData?: EventPacket[]) {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
    }
    debounceTimer = setTimeout(() => {
      update(partialData);
      debounceTimer = null;
    }, DEBOUNCE_TIME);
  }

  function updateNow(partialData?: EventPacket[]) {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    update(partialData);
  }

  function collectAllEvents(partialData?: EventPacket[]): Nostr.Event[] {
    const olderData = queryClient.getQueryData<EventPacket[]>([
      ...queryKey,
      "olderData",
    ]);

    return toFilteredEvents(
      mergeEventPackets($data, olderData, partialData),
      eventFilter,
    );
  }

  function update(partialData?: EventPacket[]) {
    const allEv = collectAllEvents(partialData);

    if (!partialData) {
      //allUniqueEvents全イベント数の更新はpartialDataがないときだけ
      allUniqueEvents = allEv;
      loadedEventCount = allEv.length;
    }

    displayEvents.set(sliceVisibleEvents(allEv, viewIndex, amount));
  }

  function handleClickTop() {
    viewIndex = 0;
    persistViewIndex();
    updateNow();
  }

  onDestroy(() => {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
  });
</script>

{#if viewIndex !== 0}
  <button
    class=" w-full rounded-md bg-magnum-600 py-2 disabled:opacity-25 flex justify-center items-center font-bold text-lg text-magnum-200 gap-2 my-1 hover:brightness-110 active:brightness-90 active:scale-95 duration-200 transition"
    onclick={() => handleClickTop()}
    disabled={$nowProgress}
    aria-label="scroll to top"
    ><SkipForward
      size={20}
      class="mx-auto -rotate-90 stroke-magnum-200 fill-magnum-200"
    /></button
  >

  <button
    disabled={$nowProgress}
    class="rounded-md bg-magnum-600 w-full py-2 disabled:opacity-25 flex justify-center items-center font-bold text-lg text-magnum-200 gap-2 my-1 hover:brightness-110 active:brightness-90 active:scale-95 duration-200 transition"
    onclick={() => handlePrev()}
    aria-label="previous page"
    ><Triangle
      size={20}
      class="mx-auto stroke-magnum-200 fill-magnum-200"
    /></button
  >
{/if}
{#if lumiSetting.value.pubkey}<!--メニューのアイコンのとこがTLに自分が出てこないと取得されないけどMenuのとこにかいたらいつの時点から取得可能なのかわからなくてうまく取得できないからここにかいてみる…-->
  <Metadata
    queryKey={["metadata", lumiSetting.value.pubkey]}
    pubkey={lumiSetting.value.pubkey}
  />
{/if}
{#if $errorData}
  {@render error?.($errorData)}
{:else if displayEvents.get() && displayEvents.get().length > 0}
  {@render children?.({
    events: displayEvents.get(),
    status: $status,
    len: $data?.length ?? 0,
  })}
{:else if $status === "loading"}
  {@render loading?.()}
{:else}
  {@render nodata?.()}
{/if}

{#if displayEvents.get() && displayEvents.get().length > 0}
  <button
    disabled={$nowProgress || !loadMoreEnabled}
    class=" rounded-md bg-magnum-600 w-full py-2 disabled:opacity-25 flex justify-center items-center font-bold text-lg text-magnum-200 gap-2 my-1 hover:brightness-110 active:brightness-90 active:scale-95 duration-200 transition"
    onclick={() => handleNext()}
    ><Triangle
      size={20}
      class="rotate-180 stroke-magnum-200 fill-magnum-200"
    />Load more<Triangle
      size={20}
      class="rotate-180 stroke-magnum-200 fill-magnum-200"
    /></button
  >
{/if}
