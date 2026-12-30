// $lib/func/updateEmojiList.ts
import type { Event } from "nostr-typedef";
import { emojis } from "#lib/stores/stores.ts";
import { createEmojiListFrom10030 } from "#lib/func/settings.ts";
import { addToast } from "#lib/components/Elements/Toast.svelte";
import { STORAGE_KEYS } from "./localStorageKeys";
import { saveLocalStorage } from "./storage";

export async function updateEmojiListFromEvent(event: Event) {
  const list = await createEmojiListFrom10030(
    event,
    undefined,
    undefined,
    (_current, _total, details) => {
      if (details?.failedNaddrs?.length) {
        addToast({
          data: {
            title: "Warning",
            description: `30030 fetch failed: ${details.failedNaddrs.map((naddr) => naddr.split(":").slice(2).join(":")).join(", ")}`,
            color: "bg-red-500",
          },
        });
      }
    },
  );

  const newEmojiData = {
    list: list,
    updated: Math.floor(Date.now() / 1000),
    event: event,
  };

  emojis.set(newEmojiData);
  try {
    saveLocalStorage(STORAGE_KEYS.LUMI_EMOJI, JSON.stringify(newEmojiData));
  } catch (error) {
    console.log("failed to save localStorage");
  }
}
