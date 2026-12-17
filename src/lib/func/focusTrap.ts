const FOCUSABLE_SELECTOR = [
  "a[href]",
  "area[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "iframe",
  "audio[controls]",
  "video[controls]",
  "[contenteditable]:not([contenteditable='false'])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

function isVisible(el: HTMLElement): boolean {
  if (el.hasAttribute("disabled") || el.getAttribute("aria-hidden") === "true") {
    return false;
  }
  if (el.closest("[inert]")) return false;
  const style = window.getComputedStyle(el);
  if (style.display === "none" || style.visibility === "hidden") return false;
  return el.getClientRects().length > 0;
}

/**
 * ダイアログ用のフォーカストラップ。
 * 開いたときに内部へフォーカスを移し、Tab を内部に閉じ込め、
 * 閉じたときに元の要素へフォーカスを戻す。
 */
export function focusTrap(node: HTMLElement) {
  const previouslyFocused =
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
  let destroyed = false;

  function getFocusable(): HTMLElement[] {
    return Array.from(node.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
      .filter((el) => !el.closest("[data-focus-trap-ignore]"))
      .filter(isVisible);
  }

  function focusInitial() {
    if (destroyed || !node.isConnected) return;

    const preferred = node.querySelector<HTMLElement>(
      "[data-autofocus], [autofocus]",
    );
    const target =
      (preferred &&
      !preferred.closest("[data-focus-trap-ignore]") &&
      isVisible(preferred)
        ? preferred
        : getFocusable()[0]) ?? node;

    if (target === node && !node.hasAttribute("tabindex")) {
      node.setAttribute("tabindex", "-1");
    }
    target.focus({ preventScroll: true });
  }

  function onKeydown(event: KeyboardEvent) {
    if (
      event.key !== "Tab" ||
      event.defaultPrevented ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey
    ) {
      return;
    }

    const focusable = getFocusable();
    if (focusable.length === 0) {
      event.preventDefault();
      if (!node.hasAttribute("tabindex")) node.setAttribute("tabindex", "-1");
      node.focus({ preventScroll: true });
      return;
    }

    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;

    if (!(active instanceof HTMLElement) || !focusable.includes(active)) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus({ preventScroll: true });
      return;
    }

    if (event.shiftKey && active === first) {
      event.preventDefault();
      last.focus({ preventScroll: true });
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus({ preventScroll: true });
    }
  }

  node.addEventListener("keydown", onKeydown);
  // portal で body 直下へ移動された直後にフォーカスする
  queueMicrotask(focusInitial);

  return {
    destroy() {
      destroyed = true;
      node.removeEventListener("keydown", onKeydown);
      if (
        previouslyFocused &&
        previouslyFocused.isConnected &&
        previouslyFocused !== document.body &&
        previouslyFocused !== document.documentElement &&
        !previouslyFocused.hasAttribute("disabled")
      ) {
        previouslyFocused.focus({ preventScroll: true });
      }
    },
  };
}
