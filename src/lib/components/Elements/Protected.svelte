<script lang="ts">
  import { Shield } from "@lucide/svelte";
  interface Props {
    zIndex: number | undefined;
    class?: string | undefined;
    size?: number | undefined;
  }
  let { zIndex, class: className, size: sizeNum }: Props = $props();
</script>

<Shield
  size={sizeNum || 14}
  class={`${className || "absolute top-1 left-0 "} text-yellow-600 fill-yellow-400`}
  style={`z-index:${zIndex || 10 + 1}`}
/>
