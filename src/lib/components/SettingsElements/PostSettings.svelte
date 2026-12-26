<script lang="ts">
  import { lumiSetting } from "#lib/stores/globalRunes.svelte.ts";
  import { t as _ } from "@konemono/svelte5-i18n";
  import { MessageCircleMore } from "@lucide/svelte";

  import CustomReaction from "../NostrElements/kindEvents/NoteActionButtuns/CustomReaction.svelte";
  import PicQuarity from "./PicQuarity.svelte";
  import SettingsCard from "./SettingsCard.svelte";
  import type { LumiSetting } from "#lib/types.ts";
  import Popover from "../Elements/Popover.svelte";
  import Link from "../Elements/Link.svelte";
  import Protected from "../Elements/Protected.svelte";

  interface Props {
    settings: LumiSetting;
  }
  let { settings = $bindable() }: Props = $props();

  const handleSelectReaction = (content: string, emojiTag?: string[]) => {
    settings.defaultReaction = {
      content,
      tag: emojiTag ?? [],
    };
  };
</script>

<SettingsCard title={$_("settings.post.title")}>
  <div class="flex flex-col gap-4">
    <div class="flex items-center justify-between gap-4">
      <span class="">{$_("settings.post.defaultReaction")}</span>
      <div class="flex items-center gap-2">
        <CustomReaction onSelect={handleSelectReaction} />
        {#if settings.defaultReaction?.tag?.length > 0}
          {#if lumiSetting.value.showImg}
            <img
              loading="lazy"
              class="h-6 object-contain"
              src={settings.defaultReaction.tag[2]}
              alt={settings.defaultReaction.tag[1]}
              title={settings.defaultReaction.tag[1]}
            />
          {:else}
            {settings.defaultReaction.tag[1]}
          {/if}
        {:else if settings.defaultReaction?.content}
          {settings.defaultReaction.content}
        {/if}
      </div>
    </div>

    <div class="flex flex-col gap-2 pb-4 mb-4">
      <div class="flex items-center justify-between">
        <span class="">{$_("settings.post.picQuarity")}</span>
        <span class=" font-medium">{settings.picQuarity}%</span>
      </div>
      <div class="mx-4">
        <PicQuarity bind:value={settings.picQuarity} />
      </div>
    </div>

    <label class="flex items-center gap-3 cursor-pointer">
      <input
        type="checkbox"
        class="rounded-checkbox"
        bind:checked={settings.addClientTag}
      />
      <span class="">{$_("settings.post.addClientTag")}</span>
    </label>

    <div class="flex items-center gap-2">
      <label class="flex items-center gap-3 cursor-pointer">
        <input
          type="checkbox"
          class="rounded-checkbox"
          bind:checked={settings.protectedEvents}
        />
        <span class="">
          {$_("settings.post.protectedEvents.title")}<Protected
            zIndex={1}
            class="inline"
            size={18}
          />
          <Link
            className=" underline text-magnum-300"
            href="https://github.com/nostr-protocol/nips/blob/master/70.md"
          >
            (NIP-70)
          </Link>
        </span>
      </label>
      <Popover ariaLabel="protected events">
        <MessageCircleMore size={16} class="text-magnum-500" />
        {#snippet popoverContent()}
          <div class="w-52 pt-4">
            {$_("settings.post.protectedEvents.message")}
          </div>
        {/snippet}
      </Popover>
    </div>
  </div>
</SettingsCard>
