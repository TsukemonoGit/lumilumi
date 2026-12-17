// See https://kit.svelte.dev/docs/types#app
// for information about these interfaces
import "vite-plugin-pwa/pwa-assets";

declare global {
  namespace App {
    // interface Error {}
    // interface Locals {}
    // interface PageData {}
    // interface Platform {}

    interface PageState {
      dialogOpen?: {
        /** 開いているダイアログの ID スタック（末尾が最前面） */
        stack?: string[];
        mediaView?: {
          imageUrls: string[];
          originalIndices: number[];
          currentIndex: number;
        };
      };
      viewIndex?: number;
    }
  }
  /// <reference types="svelte" />
}

// SvelteKitのNavigationTargetを拡張
declare module "$app/navigation" {
  interface NavigationTarget {
    state?: App.PageState;
  }
}

export {};
