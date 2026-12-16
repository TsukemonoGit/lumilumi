<!--ContentImage.svelte-->
<script lang="ts">
  import Link from "#lib/components/Elements/Link.svelte";
  import type { MuteCheck } from "#lib/func/muteCheck.ts";
  import { followList, lumiSetting } from "#lib/stores/globalRunes.svelte.ts";
  import { t as _ } from "@konemono/svelte5-i18n";

  let imgError: boolean = $state(false);
  let imgLoad: boolean = $state(false);
  interface Props {
    url: string;
    number?: number | undefined;
    openModal: (index: number) => void;
    author: string;
    muteType?: MuteCheck;
  }

  let {
    url,
    number = undefined,
    openModal,
    author,
    muteType,
  }: Props = $props();
  let view = $state(false);
  let showDirectly = $derived(
    (muteType == null || muteType === "null") &&
      (lumiSetting.value.imageAutoExpand === "all" ||
        (lumiSetting.value.imageAutoExpand === "following" &&
          author &&
          (author === lumiSetting.value.pubkey ||
            followList.get().has(author)))),
  );
</script>

{#if (lumiSetting.value.showImg && showDirectly && !imgError) || view}
  {#if !imgLoad}<Link
      props={{ "aria-label": `External Links: ${url}` }}
      className="underline text-magnum-300 break-all "
      href={url}>{url}</Link
    >{/if}
  <div>
    <button
      class="w-fit h-fit cursor-zoom-in overflow-hidden"
      aria-label={$_("alia.label.image")}
      onclick={() => openModal(number ?? 0)}
      ><img
        loading="lazy"
        width="288"
        height="200"
        alt="img"
        src={url}
        class=" max-w-[min(18rem,100%)] max-h-[18rem] object-contain overflow-hidden"
        onload={() => (imgLoad = true)}
        onerror={() => (imgError = true)}
      /></button
    >
  </div>{:else if imgError}
  <Link
    props={{ "aria-label": `External Links: ${url}` }}
    className="underline text-magnum-300 break-all "
    href={url ?? ""}>{url}</Link
  >{:else}
  <button
    class=" rounded-md border font-semibold border-magnum-600 text-magnum-200 p-1 m-1 hover:opacity-75 active:opacity-50"
    onclick={() => (view = true)}>Expand Image</button
  >{/if}
