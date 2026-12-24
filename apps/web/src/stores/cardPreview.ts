/**
 * The hover/Alt-zoom card preview: hovering any card shows a floating close-up near the
 * cursor, holding Alt swaps it to an even larger size. A single store rather than a per-card
 * tooltip — a 4-player board can have 100+ cards visible at once, and one shared overlay avoids
 * that many tooltip DOM nodes and z-index fights.
 */

import { computed, ref, shallowRef } from 'vue';
import { defineStore } from 'pinia';

export interface PreviewCard {
  scryfallId: string | null;
  name: string;
  imageFace?: 'front' | 'back';
  /**
   * Printed text. A card with no printing (a catalog token) has no image, so the preview draws
   * these as a text frame instead; for an imaged card the image already carries them.
   */
  typeLine?: string;
  manaCost?: string | null;
  oracleText?: string;
  /**
   * Live battlefield state, which the printed card cannot show: effective P/T, granted keywords,
   * counters and marked damage. Only battlefield tiles pass these.
   */
  power?: number | null;
  toughness?: number | null;
  keywords?: string[];
  counters?: string;
  damageMarked?: number;
  /** States the tile shows without words (tapped, summoning sick, in combat), named here. */
  status?: string[];
}

export const useCardPreviewStore = defineStore('cardPreview', () => {
  const hovered = shallowRef<PreviewCard | null>(null);
  /** What the pointer or the focus is on. The preview closes with it (see CardPreviewOverlay). */
  const owner = shallowRef<Element | null>(null);
  const altHeld = ref(false);
  const cursorX = ref(0);
  const cursorY = ref(0);

  const previewSize = computed(() => (altHeld.value ? 'large' : 'normal'));

  /** `on` is the listening element: `event.currentTarget`. */
  function show(card: PreviewCard, on: EventTarget | null): void {
    hovered.value = card;
    owner.value = on instanceof Element ? on : null;
  }

  function hide(): void {
    hovered.value = null;
    owner.value = null;
  }

  function updateCursor(x: number, y: number): void {
    cursorX.value = x;
    cursorY.value = y;
  }

  function setAltHeld(value: boolean): void {
    altHeld.value = value;
  }

  return {
    hovered,
    owner,
    altHeld,
    cursorX,
    cursorY,
    previewSize,
    show,
    hide,
    updateCursor,
    setAltHeld,
  };
});
