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
        /** 共通モーダルの表示内容をキャッシュから引くためのキー */
        modalKey?: string;
        mediaView?: {
          imageUrls: string[];
          originalIndices: number[];
          currentIndex: number;
        };
      };
      viewIndex?: number;
      /** タイムラインごとの表示位置（クエリキー単位） */
      timelineView?: Record<string, number>;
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
