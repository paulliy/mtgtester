import type { ComponentPublicInstance } from 'vue';
import { onBeforeUnmount, reactive } from 'vue';

/**
 * Live content-box sizes of named zones, and the space they leave between tiles, for sizing card
 * tiles to fill them (`fitTileWidth`).
 * `zoneRef(key)` is a template ref callback; it accepts an element or a component (a
 * TransitionGroup's root element is used). A zone with a minimum height grows with its tiles, so
 * that minimum is its height here: sizing tiles to the grown zone would resize it again.
 */
export function useZoneSizes() {
  const sizes = reactive(new Map<string, { width: number; height: number; gap: number }>());
  const elements = new Map<string, Element>();
  const callbacks = new Map<string, (el: Element | ComponentPublicInstance | null) => void>();
  const observer =
    typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver((entries) => {
          for (const entry of entries) {
            const key = (entry.target as HTMLElement).dataset['zoneKey'];
            if (key === undefined) continue;
            const { width } = entry.contentRect;
            const height = minContentHeight(entry.target) || entry.contentRect.height;
            const prev = sizes.get(key);
            if (prev && Math.abs(prev.width - width) < 1 && Math.abs(prev.height - height) < 1) {
              continue;
            }
            const gap = parseFloat(getComputedStyle(entry.target).columnGap) || 0;
            sizes.set(key, { width, height, gap });
          }
        });

  function zoneRef(key: string): (el: Element | ComponentPublicInstance | null) => void {
    const existing = callbacks.get(key);
    if (existing) return existing;
    const callback = (target: Element | ComponentPublicInstance | null): void => {
      const el =
        target === null ? null : target instanceof Element ? target : (target.$el as Element);
      const prev = elements.get(key);
      if (prev === el) return;
      if (prev) observer?.unobserve(prev);
      if (el instanceof HTMLElement) {
        el.dataset['zoneKey'] = key;
        elements.set(key, el);
        observer?.observe(el);
      } else {
        elements.delete(key);
        sizes.delete(key);
      }
    };
    callbacks.set(key, callback);
    return callback;
  }

  onBeforeUnmount(() => observer?.disconnect());

  return { sizes, zoneRef };
}

function minContentHeight(zone: Element): number {
  const style = getComputedStyle(zone);
  const height = parseFloat(style.minHeight) || 0;
  return Math.max(0, height - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom));
}
