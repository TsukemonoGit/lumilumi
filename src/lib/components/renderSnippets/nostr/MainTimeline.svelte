<script lang="ts">
  import { onDestroy, untrack, type Snippet } from "svelte";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { pipe } from "rxjs";
  import { now, type EventPacket } from "rx-nostr";
  import { createUniq } from "rx-nostr";
  import { type QueryKey, createQuery } from "@tanstack/svelte-query";
  import { SkipForward, Triangle } from "@lucide/svelte";
  import type Nostr from "nostr-typedef";

  // Store imports
  import { defaultRelays, nowProgress, queryClient, tie } from "#lib/stores/stores.ts";

  import {
    displayEvents,
    lumiSetting,
    relayConnectionState,
    timelineFilter,
  } from "#lib/stores/globalRunes.svelte.ts";

  // Utility functions
  import { sortEventPackets, delay } from "#lib/func/util.ts";
  import {
    userStatus,
    reactionCheck,
    scanArray,
    saveEachNote,
  } from "#lib/stores/operators.ts";
  import {
    firstLoadOlderEvents,
    loadOlderEvents,
    waitForRelayReady,
  } from "./timelineList";
  import { useMainTimeline } from "#lib/stores/useMainTimeline.ts";

  // Component imports
  import Metadata from "./Metadata.svelte";

  // Types
  import type { ReqStatus } from "#lib/types.ts";

  import { addDebugLog, debugError, debugInfo, debugWarn } from "#lib/components/Debug/debug.ts";

  // Constants
  const CONFIG = {
    SLIDE_AMOUNT: 40,
    UPDATE_DELAY: 20,
    LOAD_LIMIT: 50,
    FUTURE_EVENT_TOLERANCE: 10,
    SCROLL_DELAY: 100,
    INIT_DELAY: 5000 // 初期化前の待機時間(ms)。破棄判定のための猶予
  };

  interface Props {
    queryKey: QueryKey;
    filters: Nostr.Filter[];
    olderFilters: Nostr.Filter[];
    relays?: string[] | undefined;
    eventFilter: (event: Nostr.Event) => boolean;
    error?: Snippet<[Error]>;
    nodata?: Snippet;
    loading?: Snippet;
    content?: Snippet<
      [{ events: Nostr.Event<number>[]; status: ReqStatus; len: number }]
    >;
  }

  let {
    queryKey,
    filters,
    olderFilters,
    relays = undefined,
    eventFilter = () => true,
    error,
    loading,
    nodata,
    content,
  }: Props = $props();

  function getSavedViewIndex(): number | undefined {
    const stateViewIndex = page.state?.viewIndex;
    if (
      typeof stateViewIndex === "number" &&
      Number.isFinite(stateViewIndex)
    ) {
      return Math.max(0, stateViewIndex);
    }
    if (typeof window === "undefined") return undefined;
    // 古い共有リンク等のために ?idx もフォールバックとして読む。
    const raw = new URLSearchParams(window.location.search).get("idx");
    if (!raw) return undefined;
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) ? Math.max(0, parsed) : undefined;
  }

  // 戻る/進むで再マウントされたときは、初期表示から保存位置を使う。
  let viewIndex = $state(getSavedViewIndex() ?? 0);
  const amount = 50;
  let pubkey: string = $derived(lumiSetting.value.pubkey);

  // State management
  class TimelineManager {
    updating = $state(false);
    timeoutId: NodeJS.Timeout | null = null;
    isOnMount = $state(false);
    isLoadingOlderEvents = $state(false);
    isUpdateScheduled = $state(false);
    destroyed = $state(false);
    filteredOlderEventCount = $state(0);
    filteredNewerEventCount = $state(0);
    requiredEventCount = $derived(viewIndex + amount + CONFIG.SLIDE_AMOUNT);

    currentEventsMap = $state<Map<string, Nostr.Event>>(new Map());
    olderEventsMap = $state<Map<string, Nostr.Event>>(new Map());

    get loadMoreDisabled() {
      if ($nowProgress || this.isOnMount) return true;

      if (this.isLoadingOlderEvents) {
        const hasEnoughStock =
          this.filteredOlderEventCount >=
          viewIndex + amount + CONFIG.SLIDE_AMOUNT;
        return !hasEnoughStock;
      }

      return false;
    }

    reset() {
      this.updating = false;
      this.isUpdateScheduled = false;
      $nowProgress = false;
    }

    clear() {
      this.currentEventsMap.clear();
      this.olderEventsMap.clear();
    }
  }

  const timelineManager = new TimelineManager();

  // Rx-Nostr setup
  const keyFn = (packet: EventPacket): string => packet.event.id;
  const [uniq, eventIds] = createUniq(keyFn);

  // Query setup
  let result = $derived(
    useMainTimeline(queryKey, configureOperators(), filters),
  );
  const data = $derived(result.data);
  const status = $derived(result.status);
  const errorData = $derived(result.error);

  // Computed values
  const readUrls = $derived.by(() => {
    if (!$defaultRelays) return [];
    return Object.values($defaultRelays)
      .filter((config) => config.read)
      .map((config) => config.url);
  });

  // リレー接続状況を監視
  const isRelayReady = $derived(relayConnectionState.ready);

  function configureOperators() {
    let operator = pipe(tie, uniq);

    if (lumiSetting.value.showUserStatus) {
      operator = pipe(operator, userStatus());
    }

    operator = pipe(
      operator,
      reactionCheck(lumiSetting.value.showReactioninTL),
    );

    return pipe(operator, saveEachNote(), scanArray());
  }

  function filterAndAddToMap(
    events: EventPacket[],
    targetMap: Map<string, Nostr.Event>,
  ): number {
    return events.reduce((count, pk) => {
      const event = pk.event;
      if (
        eventFilter(event) &&
        event.created_at <= now() + CONFIG.FUTURE_EVENT_TOLERANCE
      ) {
        targetMap.set(event.id, event);
        return count + 1;
      }
      return count;
    }, 0);
  }

  function combineFilteredEvents(
    currentMap: Map<string, Nostr.Event>,
    olderMap: Map<string, Nostr.Event>,
    partialEvents?: EventPacket[],
  ): Nostr.Event[] {
    const resultMap = new Map<string, Nostr.Event>();

    currentMap.forEach((event, id) => {
      resultMap.set(id, event);
    });

    olderMap.forEach((event, id) => {
      resultMap.set(id, event);
    });

    if (partialEvents) {
      partialEvents.forEach((pk) => {
        const event = pk.event;
        if (
          eventFilter(event) &&
          event.created_at <= now() + CONFIG.FUTURE_EVENT_TOLERANCE
        ) {
          resultMap.set(event.id, event);
        }
      });
    }

    return Array.from(resultMap.values());
  }

  const updateViewEvent = (partialdata?: EventPacket[] | null | undefined) => {
    if (timelineManager.isUpdateScheduled) return;

    timelineManager.isUpdateScheduled = true;

    if (!timelineManager.updating) {
      scheduleUpdate(partialdata || []);
    }
  };

  function scheduleUpdate(partialdata?: EventPacket[]) {
    if (timelineManager.timeoutId) {
      clearTimeout(timelineManager.timeoutId);
    }

    timelineManager.timeoutId = setTimeout(() => {
      if (timelineManager.destroyed) {
        timelineManager.reset();
        return;
      }
      processUpdate(partialdata);
    }, CONFIG.UPDATE_DELAY);
  }

  function processUpdate(partialdata?: EventPacket[]) {
    try {
      timelineManager.updating = true;

      const { startIndex, endIndex } = calculateDisplayRange();

      timelineManager.currentEventsMap.clear();
      timelineManager.filteredNewerEventCount = filterAndAddToMap(
        $data || [],
        timelineManager.currentEventsMap,
      );

      if (timelineManager.currentEventsMap.size >= endIndex) {
        const events = Array.from(timelineManager.currentEventsMap.values());
        displayEvents.set(events.slice(startIndex, endIndex));
      } else {
        const olderEvents: EventPacket[] | null | undefined =
          queryClient?.getQueryData([...queryKey, "olderData"]);

        if (olderEvents) {
          timelineManager.olderEventsMap.clear();
          timelineManager.filteredOlderEventCount = filterAndAddToMap(
            olderEvents,
            timelineManager.olderEventsMap,
          );
        }

        const allFilteredEvents = combineFilteredEvents(
          timelineManager.currentEventsMap,
          timelineManager.olderEventsMap,
          partialdata,
        );

        displayEvents.set(allFilteredEvents.slice(startIndex, endIndex));
      }

      timelineManager.isUpdateScheduled = false;
    } catch (error) {
      console.error("Error during update", error);
      timelineManager.isUpdateScheduled = false;
    } finally {
      timelineManager.updating = false;
      $nowProgress = false;

      if (timelineManager.isUpdateScheduled) {
        scheduleUpdate();
      }
    }
  }

  function calculateDisplayRange() {
    const startIndex = Math.max(0, viewIndex);
    const endIndex = startIndex + amount;
    return { startIndex, endIndex };
  }

  async function initializeTimeline() {
    if (timelineManager.isOnMount) return;

    const existingEvents: EventPacket[] | undefined =
      queryClient?.getQueryData([...queryKey, "olderData"]);

    if (existingEvents && existingEvents.length > 0) {
      addDebugLog(`既存データ${existingEvents.length}件を使用`);

      const cachedMainEvents =
        queryClient?.getQueryData(queryKey) as EventPacket[] | undefined;
      const allLen =
        (cachedMainEvents?.length ?? $data?.length ?? 0) +
        existingEvents.length;

      // 戻る/進む直後はキャッシュから即座に復元する。
      // 保存位置が現在のデータ範囲外のときだけ先頭に戻す。
      if (viewIndex > 0 && viewIndex >= allLen) {
        viewIndex = 0;
      }
      if (
        typeof page.state?.viewIndex !== "number" ||
        page.state.viewIndex !== viewIndex
      ) {
        updateHistoryState();
      }

      updateViewEvent();

      return;
    }

    await delay(CONFIG.INIT_DELAY);
    if (timelineManager.destroyed) {
      addDebugLog("待機中にコンポーネントが破棄されたため初期化を中断");
      return;
    }

    try {
      updateHistoryState();

      // リロードしつつ Load more 位置を復元する場合は、その分も取得する。
      const initialLoadLimit = Math.max(CONFIG.LOAD_LIMIT, viewIndex + amount);

      if (readUrls && readUrls.length > 0 && !isRelayReady) {
        addDebugLog("リレー接続を確立中...");
        // relayConnectionState が ready になるまで待つ
        await waitForRelayReady({ maxWaitTime: 5000 }); // 最大5秒待つ
      }

      if (timelineManager.isOnMount) return;
      console.log("initializeTimeline");
      timelineManager.isOnMount = true;
      $nowProgress = true;

      timelineManager.isLoadingOlderEvents = true;
      const initialFilters = createInitialFilters(initialLoadLimit);
      const handleIncrementalData = createIncrementalHandler();

      addDebugLog("初期データを取得中...");
      eventIds.clear();
      const olderEvents = await firstLoadOlderEvents(
        initialLoadLimit,
        initialFilters,
        pipe(tie, uniq, scanArray()),
        relays,
        handleIncrementalData,
      );

      if (olderEvents.length > 0) {
        updateQueryData(olderEvents, initialLoadLimit);
      }

      addDebugLog(`初期化完了: ${olderEvents.length}件のイベントを取得`);
    } catch (error) {
      addDebugLog("Timeline初期化エラー:", error);
      handleFallbackData();
    } finally {
      updateViewEvent();
      timelineManager.isLoadingOlderEvents = false;
      timelineManager.isOnMount = false;
      $nowProgress = false;
    }
  }

  function createInitialFilters(limit = CONFIG.LOAD_LIMIT): Nostr.Filter[] {
    return olderFilters.map((filter) => ({
      ...filter,
      since: undefined,
      until: filters[0]?.until ?? filter.since ?? now(),
      limit,
    }));
  }

  function createIncrementalHandler() {
    return (partialData: EventPacket[]) => {
      if (partialData.length === 0) return;
      updateViewEvent(partialData);
    };
  }

  function updateQueryData(events: EventPacket[], limit = CONFIG.LOAD_LIMIT) {
    queryClient.setQueryData(
      [...queryKey, "olderData"],
      (oldData: EventPacket[] | undefined) => {
      // Map で重複削除
      const eventMap = new Map<string, EventPacket>();
      [...oldData ?? [], ...events].forEach((packet) => {
        eventMap.set(packet.event.id, packet);
      });

        const deduplicatedData = sortEventPackets(
          Array.from(eventMap.values()),
        );

      // フィルタリング後のカウントを更新
      const tempMap = new Map<string, Nostr.Event>();
        timelineManager.filteredOlderEventCount = filterAndAddToMap(
          deduplicatedData,
          tempMap,
        );

      return limit > 0
        ? deduplicatedData.slice(0, limit)
        : deduplicatedData;
      },
    );
  }

  function handleFallbackData() {
    const fallbackData = queryClient?.getQueryData([
      ...queryKey,
      "olderData",
    ]) as EventPacket[];

    if (fallbackData && fallbackData.length > 0) {
      addDebugLog("フォールバックデータを使用");
    }
  }

  /**
   * Navigation functions
   */
  async function loadOlderAndMoveDown() {
    if ($nowProgress) return;

    $nowProgress = true;
    let viewMoved = false;

    try {
      const hasEnoughStock =
        timelineManager.filteredNewerEventCount +
          timelineManager.filteredOlderEventCount >=
        viewIndex + amount + CONFIG.SLIDE_AMOUNT + viewIndex * 0.1;

      console.log(
        timelineManager.filteredNewerEventCount +
          timelineManager.filteredOlderEventCount,
        viewIndex + amount + CONFIG.SLIDE_AMOUNT + viewIndex * 0.1,
      );

      if (hasEnoughStock) {
        viewIndex += CONFIG.SLIDE_AMOUNT;
        updateHistoryState();
        setTimeout(() => {
          updateViewEvent();
        });
        return;
      }

      if (timelineManager.isLoadingOlderEvents) {
        addDebugLog("前回のデータ取得が完了していません");
        return;
      }

      const older = queryClient?.getQueryData([
        ...queryKey,
        "olderData",
      ]) as EventPacket[];

      const untilTime = older?.[older.length - 1]?.event.created_at;

      if (!untilTime) {
        debugWarn("No existing events to determine untilTime");
        return;
      }

      timelineManager.isLoadingOlderEvents = true;

      const fetchAmount = CONFIG.LOAD_LIMIT * 5;

      eventIds.clear();
      const olderEvents = await loadOlderEvents(
        fetchAmount,
        olderFilters.map((fil) => {
          return { ...fil, since: undefined };
        }),
        untilTime,
        pipe(tie, uniq, scanArray()),
        relays,
        (partialData) => {
          if (partialData.length === 0) return;

          const stillNotEnough =
            timelineManager.filteredNewerEventCount +
              timelineManager.filteredOlderEventCount +
              partialData.length <
            viewIndex + amount + CONFIG.SLIDE_AMOUNT + viewIndex * 0.1;

          if (!viewMoved && !stillNotEnough) {
            viewIndex += CONFIG.SLIDE_AMOUNT;
            updateHistoryState();
            viewMoved = true;
            updateViewEvent(partialData);
          }

          updateViewEvent(partialData);
        },
      );

      if (olderEvents.length > 0) {
        updateQueryDataForOlder(olderEvents);
      }

      if (
        !viewMoved &&
        timelineManager.filteredNewerEventCount +
          timelineManager.filteredOlderEventCount >
          viewIndex + amount
      ) {
        viewIndex += CONFIG.SLIDE_AMOUNT;
        updateHistoryState();
      }
      updateViewEvent();
    } catch (error) {
      debugError("loadOlderAndMoveDown error:", error);
    } finally {
      $nowProgress = false;
      timelineManager.isLoadingOlderEvents = false;
    }
  }

  function updateQueryDataForOlder(events: EventPacket[]) {
    queryClient.setQueryData(
      [...queryKey, "olderData"],
      (oldData: EventPacket[] | undefined) => {
      // Map で重複削除
      const eventMap = new Map<string, EventPacket>();
      [...oldData ?? [], ...events].forEach((packet) => {
        eventMap.set(packet.event.id, packet);
      });

      return sortEventPackets(Array.from(eventMap.values()));
      },
    );
  }
  let headerElement: HTMLDivElement | undefined = $state();
  function moveUp() {
    if (viewIndex <= 0) return;
    if (headerElement) {
      const rect = headerElement.getBoundingClientRect();
      scroll({
        top: window.scrollY + rect.bottom,
      });
    }

    viewIndex = Math.max(viewIndex - CONFIG.SLIDE_AMOUNT, 0);
    updateHistoryState();

    setTimeout(() => {
      updateViewEvent();
    }, CONFIG.SCROLL_DELAY);
  }

  function moveToTop() {
    viewIndex = 0;
    updateHistoryState();
    updateViewEvent();
  }

  //svelte-ignore state_referenced_locally
  // Query for older data
  createQuery({
    queryKey: [...queryKey, "olderData"],
    queryFn: undefined,
    staleTime: Infinity,
    gcTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnMount: false,
  });

  // Effects
  $effect(() => {
    if ($data && viewIndex >= 0 && !$nowProgress) {
      untrack(() => updateViewEvent());
    }
  });

  $effect(() => {
    // オブジェクト全体を展開して全プロパティを参照
    const _ = { ...timelineFilter };

    untrack(() => updateViewEvent());
  });

  onDestroy(() => {
    debugInfo("main timeline destroy");
    timelineManager.destroyed = true;
    if (timelineManager.timeoutId) {
      clearTimeout(timelineManager.timeoutId);
    }
    timelineManager.clear();
  });

  function updateHistoryState() {
    if (typeof window === "undefined") return;

    // 表示位置は URL の ?idx ではなく履歴エントリの page.state に保存する。
    // URL（検索クエリ）を shallow goto で書き換えると、SvelteKit が履歴の
    // pageUrl に書き換え前の URL を保存してしまい、画像モーダル等を
    // 戻る/進むしたときに「別ページへの遷移」と誤判定される。
    // URL を変えず state だけを replace すれば、その食い違いが起きない。
    // persistState によりリロード後も表示位置が復元される。
    goto(page.url.href, {
      shallow: true,
      replace: true,
      state: { ...page.state, viewIndex },
      persistState: true,
    });
  }

  $effect(() => {
    if (pubkey) {
      untrack(() => {
        console.log(pubkey);
        initializeTimeline();
      });
    }
  });
</script>

<!--MainTimeline.svelte-->

{#if viewIndex !== 0}
  <div class="w-full" bind:this={headerElement}>
    <button
      class="w-full rounded-md bg-magnum-600 py-2 flex justify-center items-center font-bold text-lg text-magnum-100 gap-2 my-1 myButton"
      onclick={moveToTop}
      disabled={$nowProgress}
    >
      <SkipForward
        size={20}
        class="mx-auto -rotate-90 stroke-magnum-100 fill-magnum-100"
      />
    </button>
    <button
      disabled={$nowProgress}
      class="rounded-md bg-magnum-600 w-full py-2 flex justify-center items-center font-bold text-lg text-magnum-100 gap-2 my-1 myButton"
      onclick={moveUp}
    >
      <Triangle size={20} class="mx-auto stroke-magnum-100 fill-magnum-100" />
    </button>
  </div>
{/if}

{#if pubkey}
  <Metadata queryKey={["metadata", pubkey]} pubkey={pubkey} />
{/if}

{#if $errorData}
  {@render error?.($errorData)}
{:else if displayEvents.get() && displayEvents.get().length > 0}
  {@render content?.({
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
    disabled={timelineManager.loadMoreDisabled}
    class="rounded-md bg-magnum-600 w-full py-2 flex justify-center items-center font-bold text-lg text-magnum-100 gap-2 my-1 myButton"
    onclick={loadOlderAndMoveDown}
  >
    <Triangle size={20} class="rotate-180 stroke-magnum-100 fill-magnum-100" />
    Load more
    <Triangle size={20} class="rotate-180 stroke-magnum-100 fill-magnum-100" />
  </button>
{/if}
