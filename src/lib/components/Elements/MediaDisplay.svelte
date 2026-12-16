<script lang="ts">
  import { createDialog, melt } from "@melt-ui/svelte";
  import {
    ChevronLeft,
    ChevronRight,
    ZoomIn,
    ZoomOut,
  } from "@lucide/svelte";
  import { fade } from "svelte/transition";
  import { userPromiseUrl, type UrlType } from "#lib/func/useUrl.ts";
  import { page } from "$app/state";
  import { afterNavigate } from "$app/navigation";
  import { untrack } from "svelte";
  import { createHistoryDialog } from "#lib/func/historyDialog.ts";
  import CloseButton from "./CloseButton.svelte";

  interface Props { modalOpen: boolean; images?: string[]; currentIndex?: number }
  interface MediaItem { url: string; originalIndex: number; type: UrlType }

  interface MediaViewState {
    imageUrls: string[];
    originalIndices: number[];
    currentIndex: number;
  }

  const DIALOG_ID = "mediaView";

  let {
    modalOpen = $bindable(),
    images = [],
    currentIndex = $bindable(0),
  }: Props = $props();

  // 状態管理
  let displayImages: MediaItem[] = $state([]);
  let displayIndex = $state(0); // displayImages配列内でのインデックス
  let loadingStatus: "loading" | "error" | "loaded" = $state("loading");

  // 現在の画像URL取得
  let currentImageUrl = $derived(displayImages[displayIndex]?.url ?? "");
  let currentImageType = $derived(displayImages[displayIndex]?.type ?? "image");

  const dialog = createHistoryDialog(DIALOG_ID);

  // 閉じる要求が進行中かどうか（戻る連打で二重に history.back しない）
  let closing = false;

  // ダイアログ作成
  const { elements, states } = createDialog({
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
  const { overlay, content, close, portalled } = elements;
  const { open: dialogOpen } = states;

  // 画像フィルタリング：表示可能な画像のみを抽出
  async function filterValidImages(imageUrls: string[]): Promise<MediaItem[]> {
    // 1. map でPromise配列を作る
    const itemsWithType = await Promise.all(
      imageUrls.map(async (url, index) => {
      //console.log(url);
      const data: UrlType | null = await userPromiseUrl(url);
      return { url, originalIndex: index, type: data || "url" };
      }),
    );

    // 2. フィルター
    const filtered = itemsWithType.filter((item) => {
      // console.log(item);
      return item.type === "image" || item.type === "svg";
    });

    return filtered;
  }

  // 表示インデックスから元のインデックスへの変換
  function getOriginalIndex(): number {
    return displayImages[displayIndex]?.originalIndex ?? 0;
  }

  // 元のインデックスから表示インデックスへの変換
  function findDisplayIndex(originalIdx: number): number {
    const found = displayImages.findIndex(
      (img) => img.originalIndex === originalIdx,
    );
    return found >= 0 ? found : 0;
  }

  // ナビゲーション
  function goToNext() {
    if (displayImages.length > 0) {
      displayIndex = (displayIndex + 1) % displayImages.length;
      currentIndex = getOriginalIndex();
    }
  }

  function goToPrev() {
    if (displayImages.length > 0) {
      displayIndex =
        (displayIndex - 1 + displayImages.length) % displayImages.length;
      currentIndex = getOriginalIndex();
    }
  }

  // 履歴状態作成
  function createDialogState(): App.PageState {
    if (displayImages.length === 0) return {};

    return {
      dialogOpen: {
        id: DIALOG_ID,
        mediaView: {
          imageUrls: displayImages.map((img) => img.url),
          originalIndices: displayImages.map((img) => img.originalIndex),
          currentIndex: getOriginalIndex(),
        },
      },
    };
  }

  function mediaViewSignature(state: MediaViewState): string {
    return `${state.imageUrls.join("\n")}|${state.currentIndex ?? 0}`;
  }

  // 開く要求の世代管理（連続クリック時に古い非同期処理を破棄する）
  let openToken = 0;
  // 最後に page.state から読み込んだ内容（同じ内容で再ロードしない）
  let loadedSignature = "";

  // 実際のページ遷移が起きたら、進行中のオープンを取り消す
  // （画像の種類判定を待っている間に別ページへ移動した場合の取りこぼし防止）
  // あわせて、履歴がこの画像モーダルのエントリでなくなったら閉じる。
  afterNavigate((navigate) => {
    if (navigate.type === "enter") return;

    const isPopstate = navigate.type === "popstate";
    const sameUrl = navigate.from?.url.href === navigate.to?.url.href;
    const isRealNavigation = !navigate.shallow && !isPopstate;

    // ページ遷移・別ページへの戻る/進むでは、進行中のオープンを取り消す
    if (!navigate.shallow && !(isPopstate && sameUrl)) {
      openToken++;
    }

    // ブラウザバック/UIからのクローズ/popstate で mediaView が無くなったら閉じる
    if (isPopstate || isRealNavigation) {
      const hasMediaView =
        (page.state?.dialogOpen?.mediaView?.imageUrls?.length ?? 0) > 0;
      if (!hasMediaView && $dialogOpen) {
        untrack(() => closeDialog());
      }
    }
  });

  // ダイアログを開く処理
  async function openDialog(imageUrls: string[], targetIndex: number = 0) {
    const token = ++openToken;
    const items = await filterValidImages(imageUrls);

    if (token !== openToken || items.length === 0) return;

    displayImages = items;
    displayIndex = findDisplayIndex(targetIndex);
    currentIndex = getOriginalIndex();
    resetView();
    closing = false;

    const dialogState = createDialogState();
    const mediaViewState = dialogState.dialogOpen?.mediaView;
    if (mediaViewState) {
      loadedSignature = mediaViewSignature(mediaViewState);
    }
    // 既にこのダイアログの履歴エントリ上にいる場合は push せず置き換える
    await dialog.open(dialogState);

    // 開いている間に閉じられた / 別の遷移が起きた場合は、積んだ履歴を戻す
    if (token !== openToken) {
      requestClose();
      return;
    }
  }

  // ダイアログを閉じる処理
  function closeDialog() {
    $dialogOpen = false;
    modalOpen = false;
    // 進行中のオープンを取り消し、次回に備えて読み込み済み状態をリセットする
    openToken++;
    loadedSignature = "";
  }

  // UI（閉じるボタン・画像外クリック・Esc）からの閉じる要求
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

  // 外部からの開く要求の処理
  $effect(() => {
    if (modalOpen && images.length > 0) {
      untrack(() => {
        openDialog(images, currentIndex);
        modalOpen = false;
      });
    }
  });

  // 履歴（page.state）を開閉の正とする。
  // 復元・ブラウザバック・進む・UIからのオープンをすべてここで同期する。
  // 閉じる判定は afterNavigate 側で行う（別ダイアログが上に積まれた場合に
  // 閉じてしまわないようにするため）。
  $effect(() => {
    const mediaViewState = page.state?.dialogOpen?.mediaView as
      | MediaViewState
      | undefined;

    if (!mediaViewState?.imageUrls?.length) return;

    // 履歴側の内容が変わったときだけ画像を読み込む
    const signature = mediaViewSignature(mediaViewState);
    if (signature !== loadedSignature) {
      loadedSignature = signature;
      untrack(() =>
        openDialog(mediaViewState.imageUrls, mediaViewState.currentIndex ?? 0),
      );
    }

    // 画像の準備ができていれば表示する
    if (displayImages.length > 0) {
      $dialogOpen = true;
    }
  });

  // 閉じたあとの後始末
  $effect(() => {
    if ($dialogOpen) return;
    modalOpen = false;
    loadingStatus = "loading";
    closing = false;
  });

  // ズーム・パン状態
  const MIN_SCALE = 1;
  const MAX_SCALE = 5;
  const ZOOM_STEP = 1.25;
  const DOUBLE_CLICK_SCALE = 2.5;
  const DRAG_THRESHOLD = 5;
  const WHEEL_LINE_HEIGHT = 16;
  const WHEEL_ZOOM_SENSITIVITY = 0.0015;

  type Point = { x: number; y: number };
  type ViewTransform = { scale: number; tx: number; ty: number };
  type PinchStart = ViewTransform & {
    distance: number;
    midX: number;
    midY: number;
  };

  let scale = $state(1);
  let translateX = $state(0);
  let translateY = $state(0);
  let isDragging = $state(false);
  let viewportEl: HTMLDivElement | undefined = $state();
  let imgEl: HTMLImageElement | undefined = $state();

  const pointers = new Map<number, Point>();
  let dragStart: { x: number; y: number; tx: number; ty: number } | null =
    null;
  let pinchStart: PinchStart | null = null;
  let pointerDownInfo: { id: number; x: number; y: number } | null = null;
  let suppressClick = false;

  function clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value));
  }

  function clampTranslation(x: number, y: number, targetScale: number) {
    const vw = viewportEl?.clientWidth ?? window.innerWidth;
    const vh = viewportEl?.clientHeight ?? window.innerHeight;
    const bw = imgEl?.clientWidth ?? 0;
    const bh = imgEl?.clientHeight ?? 0;
    const maxX = Math.max(0, (bw * targetScale - vw) / 2);
    const maxY = Math.max(0, (bh * targetScale - vh) / 2);
    return {
      x: clamp(x, -maxX, maxX),
      y: clamp(y, -maxY, maxY),
    };
  }

  function resetView() {
    scale = MIN_SCALE;
    translateX = 0;
    translateY = 0;
    isDragging = false;
    pointers.clear();
    dragStart = null;
    pinchStart = null;
    pointerDownInfo = null;
    suppressClick = false;
  }

  function getViewportCenter(): Point {
    const rect = viewportEl?.getBoundingClientRect();
    return {
      x: (rect?.left ?? 0) + (rect?.width ?? window.innerWidth) / 2,
      y: (rect?.top ?? 0) + (rect?.height ?? window.innerHeight) / 2,
    };
  }

  // 指定した画像上の点が指定した画面上の点に来るようにスケール・位置を計算する
  function calculateTransform(
    base: ViewTransform,
    fromX: number,
    fromY: number,
    toX: number,
    toY: number,
    nextScale: number,
  ): Point {
    const center = getViewportCenter();
    const qx = (fromX - center.x - base.tx) / base.scale;
    const qy = (fromY - center.y - base.ty) / base.scale;
    const nx = toX - center.x - qx * nextScale;
    const ny = toY - center.y - qy * nextScale;
    return clampTranslation(nx, ny, nextScale);
  }

  function setScaleAt(
    targetScale: number,
    clientX: number,
    clientY: number,
  ) {
    const nextScale = clamp(targetScale, MIN_SCALE, MAX_SCALE);
    if (nextScale <= MIN_SCALE) {
      resetView();
      return;
    }

    const offset = calculateTransform(
      { scale, tx: translateX, ty: translateY },
      clientX,
      clientY,
      clientX,
      clientY,
      nextScale,
    );

    scale = nextScale;
    translateX = offset.x;
    translateY = offset.y;
  }

  function zoomBy(factor: number) {
    const center = getViewportCenter();
    setScaleAt(scale * factor, center.x, center.y);
  }

  function getTwoPointers(): [Point, Point] | null {
    const values = Array.from(pointers.values());
    if (values.length < 2) return null;
    return [values[0], values[1]];
  }

  function startPinch() {
    const pair = getTwoPointers();
    if (!pair) {
      pinchStart = null;
      return;
    }
    const [a, b] = pair;
    pinchStart = {
      distance: Math.hypot(a.x - b.x, a.y - b.y),
      midX: (a.x + b.x) / 2,
      midY: (a.y + b.y) / 2,
      scale,
      tx: translateX,
      ty: translateY,
    };
    dragStart = null;
    isDragging = false;
  }

  function handlePointerDown(e: PointerEvent) {
    if (e.pointerType === "mouse" && e.button !== 0) return;

    if (pointers.size === 0) {
      pointerDownInfo = { id: e.pointerId, x: e.clientX, y: e.clientY };
      suppressClick = false;
    } else {
      suppressClick = true;
    }

    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    viewportEl?.setPointerCapture(e.pointerId);

    if (pointers.size === 1) {
      if (scale > MIN_SCALE) {
        isDragging = true;
        dragStart = {
          x: e.clientX,
          y: e.clientY,
          tx: translateX,
          ty: translateY,
        };
      }
    } else if (pointers.size === 2) {
      startPinch();
    }
  }

  function handlePointerMove(e: PointerEvent) {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (
      pointerDownInfo?.id === e.pointerId &&
      Math.hypot(
        e.clientX - pointerDownInfo.x,
        e.clientY - pointerDownInfo.y,
      ) > DRAG_THRESHOLD
    ) {
      suppressClick = true;
    }

    if (pointers.size >= 2) {
      if (!pinchStart) startPinch();
      if (!pinchStart) return;

      const pair = getTwoPointers();
      if (!pair || pinchStart.distance <= 0) return;

      const [a, b] = pair;
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      const midX = (a.x + b.x) / 2;
      const midY = (a.y + b.y) / 2;
      const nextScale = clamp(
        pinchStart.scale * (distance / pinchStart.distance),
        MIN_SCALE,
        MAX_SCALE,
      );

      if (nextScale <= MIN_SCALE) {
        scale = MIN_SCALE;
        translateX = 0;
        translateY = 0;
        return;
      }

      const offset = calculateTransform(
        pinchStart,
        pinchStart.midX,
        pinchStart.midY,
        midX,
        midY,
        nextScale,
      );

      scale = nextScale;
      translateX = offset.x;
      translateY = offset.y;
    } else if (dragStart && scale > MIN_SCALE) {
      const clamped = clampTranslation(
        dragStart.tx + (e.clientX - dragStart.x),
        dragStart.ty + (e.clientY - dragStart.y),
        scale,
      );
      translateX = clamped.x;
      translateY = clamped.y;
    }
  }

  function handlePointerEnd(e: PointerEvent) {
    if (pointers.size === 2) {
      suppressClick = true;
    }
    pointers.delete(e.pointerId);
    if (viewportEl?.hasPointerCapture(e.pointerId)) {
      viewportEl.releasePointerCapture(e.pointerId);
    }

    if (pointers.size < 2) {
      pinchStart = null;
    }

    if (pointers.size === 1) {
      const remaining = Array.from(pointers.values())[0];
      if (remaining && scale > MIN_SCALE) {
        dragStart = {
          x: remaining.x,
          y: remaining.y,
          tx: translateX,
          ty: translateY,
        };
        isDragging = true;
      } else {
        dragStart = null;
        isDragging = false;
      }
    } else if (pointers.size === 0) {
      dragStart = null;
      isDragging = false;
    }
  }

  function handleWheel(e: WheelEvent) {
    e.preventDefault();
    const delta =
      e.deltaMode === 1 ? e.deltaY * WHEEL_LINE_HEIGHT : e.deltaY;
    const factor = Math.exp(-delta * WHEEL_ZOOM_SENSITIVITY);
    setScaleAt(scale * factor, e.clientX, e.clientY);
  }

  function handleDoubleClick(e: MouseEvent) {
    if (scale > MIN_SCALE) {
      resetView();
    } else {
      setScaleAt(DOUBLE_CLICK_SCALE, e.clientX, e.clientY);
    }
  }

  // object-contain で余白ができる場合も含め、実際に描画されている範囲を返す
  function getDrawnImageBounds() {
    if (!imgEl) return null;
    const rect = imgEl.getBoundingClientRect();
    const naturalWidth = imgEl.naturalWidth;
    const naturalHeight = imgEl.naturalHeight;
    if (
      !naturalWidth ||
      !naturalHeight ||
      rect.width === 0 ||
      rect.height === 0
    ) {
      return rect;
    }

    const imageAspect = naturalWidth / naturalHeight;
    const boxAspect = rect.width / rect.height;
    if (Math.abs(imageAspect - boxAspect) < 0.001) return rect;

    let width = rect.width;
    let height = rect.height;
    if (imageAspect > boxAspect) {
      height = width / imageAspect;
    } else {
      width = height * imageAspect;
    }

    const left = rect.left + (rect.width - width) / 2;
    const top = rect.top + (rect.height - height) / 2;
    return {
      left,
      top,
      right: left + width,
      bottom: top + height,
    };
  }

  function handleViewportClick(e: MouseEvent) {
    if (suppressClick) {
      suppressClick = false;
      return;
    }
    const bounds = getDrawnImageBounds();
    if (!bounds) return;
    const insideImage =
      e.clientX >= bounds.left &&
      e.clientX <= bounds.right &&
      e.clientY >= bounds.top &&
      e.clientY <= bounds.bottom;
    if (!insideImage) {
      requestClose();
    }
  }

  function listenViewportClick(node: HTMLElement) {
    node.addEventListener("click", handleViewportClick);
    return {
      destroy: () => node.removeEventListener("click", handleViewportClick),
    };
  }

  // 画像変更時のズーム状態リセット
  $effect(() => {
    if (!displayImages[displayIndex]) return;
    resetView();
  });

  // 画像URL変更時のロード状態リセット
  $effect(() => {
    if (!currentImageUrl) return;
    loadingStatus = "loading";
  });

  // キーボード操作
  $effect(() => {
    if (!$dialogOpen) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;

      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }

      switch (event.key) {
        case "Escape":
          event.preventDefault();
          requestClose();
          break;
        case "ArrowLeft":
          if (displayImages.length > 1) {
            event.preventDefault();
            goToPrev();
          }
          break;
        case "ArrowRight":
          if (displayImages.length > 1) {
            event.preventDefault();
            goToNext();
          }
          break;
        case "+":
        case "=":
          event.preventDefault();
          zoomBy(ZOOM_STEP);
          break;
        case "-":
        case "_":
          event.preventDefault();
          zoomBy(1 / ZOOM_STEP);
          break;
        case "0":
          event.preventDefault();
          resetView();
          break;
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  let viewportCursorClass = $derived(
    isDragging
      ? "cursor-grabbing"
      : scale > MIN_SCALE
        ? "cursor-grab"
        : "cursor-default",
  );
  let imageSizeClass = $derived(
    currentImageType === "svg" ? "h-full w-full" : "",
  );
</script>

{#if $dialogOpen && displayImages.length > 0}
  <div use:melt={$portalled} class="fixed inset-0 z-[999]">
    <!-- オーバーレイ -->
    <div
      use:melt={$overlay}
      class="fixed inset-0 bg-black/50"
      transition:fade={{ duration: 150 }}
    ></div>

    <div use:melt={$content}>
      <!-- 画像表示エリア（ピンチ・ホイールで拡大縮小、ドラッグで移動） -->
      <div
        bind:this={viewportEl}
        use:listenViewportClick
        role="application"
        aria-label="image viewer"
        class="fixed inset-0 z-[998] flex touch-none select-none items-center justify-center overflow-hidden {viewportCursorClass}"
        onpointerdown={handlePointerDown}
        onpointermove={handlePointerMove}
        onpointerup={handlePointerEnd}
        onpointercancel={handlePointerEnd}
        onwheel={handleWheel}
        ondblclick={handleDoubleClick}
      >
        <img
          bind:this={imgEl}
          src={currentImageUrl}
          alt=""
          draggable="false"
          class="pointer-events-none max-h-full max-w-full object-contain will-change-transform {imageSizeClass}"
          style={`transform: translate3d(${translateX}px, ${translateY}px, 0) scale(${scale});`}
          onload={() => (loadingStatus = "loaded")}
          onerror={() => (loadingStatus = "error")}
        />
      </div>

      <!-- ローディング・エラー表示 -->
      {#if loadingStatus !== "loaded"}
        <div
          class="pointer-events-none fixed inset-0 z-[998] flex items-center justify-center"
        >
          <div class="absolute inset-0 bg-black/20"></div>
          <span
            class="relative rounded bg-black/50 px-2 py-1 text-neutral-200"
          >
            {loadingStatus === "error" ? "error" : "loading..."}
          </span>
        </div>
      {/if}

      <!-- ナビゲーションボタン -->
      {#if displayImages.length > 1}
        <button
          type="button"
          class="fixed sm:left-4 left-1 top-1/2 z-[1000] -translate-y-1/2 rounded-full bg-neutral-800/70 p-2 text-neutral-200 shadow-lg hover:bg-neutral-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
          onclick={goToPrev}
          aria-label="prev image"
        >
          <ChevronLeft size={24} />
        </button>

        <button
          type="button"
          class="fixed sm:right-4 right-1 top-1/2 z-[1000] -translate-y-1/2 rounded-full bg-neutral-800/70 p-2 text-neutral-200 shadow-lg hover:bg-neutral-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
          onclick={goToNext}
          aria-label="next image"
        >
          <ChevronRight size={24} />
        </button>
      {/if}

      <!-- ズームコントロール -->
      <div
        class="fixed bottom-3 left-1/2 z-[1000] flex -translate-x-1/2 items-center gap-1 rounded-full bg-neutral-800/70 px-2 py-1 text-neutral-200 shadow-lg"
      >
        <button
          type="button"
          class="rounded-full p-1 hover:bg-neutral-700 disabled:opacity-40 disabled:hover:bg-transparent"
          onclick={() => zoomBy(1 / ZOOM_STEP)}
          disabled={scale <= MIN_SCALE}
          aria-label="zoom out"
        >
          <ZoomOut size={18} />
        </button>
        <span class="min-w-12 text-center text-xs tabular-nums">
          {Math.round(scale * 100)}%
        </span>
        <button
          type="button"
          class="rounded-full p-1 hover:bg-neutral-700 disabled:opacity-40 disabled:hover:bg-transparent"
          onclick={() => zoomBy(ZOOM_STEP)}
          disabled={scale >= MAX_SCALE}
          aria-label="zoom in"
        >
          <ZoomIn size={18} />
        </button>
        <button
          type="button"
          class="rounded-full px-2 py-1 text-xs font-medium hover:bg-neutral-700 disabled:opacity-40 disabled:hover:bg-transparent"
          onclick={resetView}
          disabled={scale <= MIN_SCALE}
          aria-label="reset zoom"
          title="reset zoom"
        >
          Fit
        </button>
      </div>
    </div>

    <!-- 閉じるボタン -->
    <CloseButton useMelt={$close} ariaLabel="close" zIndex={1000} />

    <!-- 画像カウンター -->
    <div
      class="fixed bottom-1 right-1 z-[1000] rounded bg-neutral-800/50 px-3 py-1 text-sm text-neutral-300"
    >
      {displayIndex + 1} / {displayImages.length}
      {#if currentImageType === "svg"}
        <span class="ml-1 text-xs opacity-75">SVG</span>
      {/if}
    </div>
  </div>
{/if}
