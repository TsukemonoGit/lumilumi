/** 要素を body 直下へ移動する Svelte アクション（簡易ポータル） */
export function portal(node: HTMLElement) {
  document.body.appendChild(node);
  return {
    destroy() {
      node.remove();
    },
  };
}
