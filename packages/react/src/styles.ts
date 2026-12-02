import type { CSSProperties } from 'react';

// Functional styles only: they make one real input cover the slot row invisibly. Everything
// visual is left to the consumer (see the data attributes in the README).

/** Containing block for the input overlay. */
export const ROOT_STYLE: CSSProperties = { position: 'relative' };

/**
 * The input covers the whole row, so a press anywhere on it (slots, gaps, padding) focuses the
 * real field, and the platform keeps ownership of typing, the long-press menu and SMS autofill.
 */
export const INPUT_STYLE: CSSProperties = {
  position: 'absolute',
  inset: 0,
  // Inputs have an intrinsic width, so `inset` alone does not stretch them.
  width: '100%',
  height: '100%',
  margin: 0,
  padding: 0,
  border: 0,
  outline: 'none',
  boxShadow: 'none',
  boxSizing: 'border-box',
  appearance: 'none',
  background: 'transparent',
  // Invisible through colours, not opacity: iOS Safari does not offer the long-press Paste menu
  // on a fully transparent field. The text fill colour also wins over the autofill text colour.
  opacity: 1,
  color: 'transparent',
  WebkitTextFillColor: 'transparent',
  caretColor: 'transparent',
  // Forced colours (Windows High Contrast) would replace the transparent colours with system
  // colours and paint the squeezed native text and caret over the first slot.
  forcedColorAdjust: 'none',
  // At least 16px, or iOS Safari zooms the page when the field gains focus.
  fontSize: '16px',
  fontFamily: 'monospace',
  lineHeight: 1,
  // `start` with the squeeze below: a press anywhere else on the row puts the caret at the end of
  // the code in both directions (with `left`, a right-to-left field puts it at the start).
  textAlign: 'start',
  // Squeezes the native text into the start edge, and a native selection highlight shrinks to a
  // sliver.
  letterSpacing: '-0.5em',
};

/**
 * Slots and separators never take pointer events, so a press always reaches the input, even when
 * custom styles stack a slot above it (`position` plus `z-index`).
 */
export const PASSIVE_STYLE: CSSProperties = { pointerEvents: 'none' };

/** `WebkitTextFillColor` -> `-webkit-text-fill-color`. */
const toCssName = (name: string): string =>
  name.replace(/[A-Z]/g, (upper) => `-${upper.toLowerCase()}`);

/**
 * Writes functional styles through the CSSOM when the element has no inline declarations at all.
 * A strict Content Security Policy (`style-src` without `'unsafe-inline'`) blocks the `style`
 * attributes of server-rendered markup, and React does not re-apply styles when it hydrates;
 * CSSOM writes are not subject to that policy. An element that has declarations got them from
 * React, consumer overrides included, so it is left alone. Values are strings or unitless
 * numbers (`0`, `1`).
 */
export const restoreStyle = (element: HTMLElement, style: CSSProperties): void => {
  if (element.style.length > 0) return;
  for (const [name, value] of Object.entries(style)) {
    element.style.setProperty(toCssName(name), String(value));
  }
};
