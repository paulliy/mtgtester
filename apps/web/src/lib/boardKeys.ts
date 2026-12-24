/**
 * Keyboard access for a clickable part of the board that can't be a real `<button>`: a permanent's
 * tile (it is dragged, and holds its own mana buttons) or a seat's badge. Bind the result with
 * `v-bind`; it is empty while a click would do nothing, so Tab only stops where there is something
 * to do.
 *
 * `label` is null where the element's own text already names it.
 *
 * Enter and Space act only when the keyboard put the focus there. A mouse click focuses the
 * element too, and after one those keys must still confirm the choice or pass priority.
 */
export interface BoardKeyAttrs {
  role?: 'button';
  tabindex?: 0;
  'aria-label'?: string;
  onFocus?: (event: FocusEvent) => void;
  onBlur?: () => void;
  onKeydown?: (event: KeyboardEvent) => void;
}

let keyboardFocused: EventTarget | null = null;

/** Whether the keyboard, not the mouse, moved the focus here. */
export function focusedByKeyboard(event: FocusEvent): boolean {
  return event.currentTarget instanceof Element && event.currentTarget.matches(':focus-visible');
}

export function boardKeys(
  usable: boolean,
  label: string | null,
  act: () => void,
  onKeyboardFocus?: (focused: boolean) => void,
): BoardKeyAttrs {
  if (!usable) return {};
  return {
    role: 'button',
    tabindex: 0,
    ...(label === null ? {} : { 'aria-label': label }),
    onFocus: (event) => {
      keyboardFocused = focusedByKeyboard(event) ? event.currentTarget : null;
      onKeyboardFocus?.(keyboardFocused !== null);
    },
    onBlur: () => {
      keyboardFocused = null;
      onKeyboardFocus?.(false);
    },
    onKeydown: (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      // A key pressed on a button inside the tile is that button's.
      if (event.target !== event.currentTarget || event.currentTarget !== keyboardFocused) return;
      event.preventDefault();
      // The board's own shortcuts (Enter confirms, Space passes) must not also see the key.
      event.stopPropagation();
      act();
    },
  };
}
