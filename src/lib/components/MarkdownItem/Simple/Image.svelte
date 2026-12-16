<script lang="ts">
  import { lumiSetting } from "#lib/stores/globalRunes.svelte.ts";
  import { viewMediaModal } from "#lib/stores/stores.ts";
  import { t as _ } from "@konemono/svelte5-i18n";

  import type { Token } from "markdown-it";

  interface Props {
    part: Token;
  }

  let { part }: Props = $props();

  // console.log("[image]", part);

  let view = $state(false);

  let src = $derived( String(part?.attrs?.find((attr) => attr[0] === "src")?.[1] ?? ""));
  let alt = $derived( String(part?.attrs?.find((attr) => attr[0] === "alt")?.[1] ?? ""));
  let title = $derived( String(part?.attrs?.find((attr) => attr[0] === "title")?.[1] ?? ""));
  let button = $derived(
    `Expand Image${title && title !== "" ? title : alt && alt !== "" ? alt : ""}`,
  );
  //$: console.log(part);

  let width = $derived(
    String(part.attrs?.find((tag) => tag[0] === "width")?.[1] ?? "288"),
  );
  let height = $derived(
    String(part.attrs?.find((tag) => tag[0] === "height")?.[1] ?? "288"),
  );

  let imageLabel = $derived(
    `${$_("alia.label.image")}${title || alt ? `: ${title || alt}` : ""}`,
  );

  const openModal = () => {
    if (!src) return;
    const resolvedUrl = new URL(src, window.location.href).href;
    $viewMediaModal = { index: 0, mediaList: [resolvedUrl] };
  };
</script>

{#if lumiSetting.value.showImg || view}
  <button
    type="button"
    class="cursor-zoom-in overflow-hidden"
    aria-label={imageLabel}
    onclick={openModal}
  >
    <img
      loading="lazy"
      {width}
      {height}
      class="overflow-hidden object-contain"
      style={`max-width:min(${width}px,100%);max-height:min(${height}px,100%)`}
      src={src ?? ""}
      alt={alt ?? ""}
      title={title && title !== "" ? title : alt && alt !== "" ? alt : src}
    />
  </button>
{:else}
  <button
    class=" rounded-md border font-semibold border-magnum-600 text-magnum-200 p-1 m-1 hover:opacity-75 active:opacity-50"
    onclick={() => (view = true)}>{button}</button
  >{/if}
