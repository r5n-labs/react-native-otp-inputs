import type { ResolvedOtpOptions } from './options';

/**
 * A caret (`start === end`) or a range. Offsets count **code points** of the string they refer to
 * (an emoji is one unit, as in `Array.from(value)`), not UTF-16 code units. The DOM binder converts
 * at the boundary.
 */
export interface OtpSelection {
  readonly start: number;
  readonly end: number;
}

/** Render state of one visual cell. */
export interface OtpSlot {
  /** Position of the cell, from 0. */
  readonly index: number;
  /** The character in the cell, `''` when empty. */
  readonly char: string;
  readonly isFilled: boolean;
  /**
   * The focused caret or selection is on this cell. A caret marks one cell,
   * `min(selection.start, length - 1)`; a range marks every cell it covers; nothing is active
   * while unfocused.
   */
  readonly isActive: boolean;
  /** Index of the group (see `OtpOptions.groups`) the cell belongs to. */
  readonly groupIndex: number;
  readonly isFirstInGroup: boolean;
  readonly isLastInGroup: boolean;
}

/**
 * Immutable state of a controller. A new object is created only when something changed, so it is
 * safe for `useSyncExternalStore` and identity comparisons. Unchanged slots keep their identity too.
 */
export interface OtpSnapshot {
  /** Sanitised, contiguous value: never longer than `options.length`. */
  readonly value: string;
  readonly selection: OtpSelection;
  readonly isFocused: boolean;
  /** `value` has exactly `options.length` characters. */
  readonly isComplete: boolean;
  /** One entry per cell (`options.length` entries). */
  readonly slots: readonly OtpSlot[];
  /** The options the snapshot was computed with; replaced only when `update()` changes them. */
  readonly options: ResolvedOtpOptions;
}

/**
 * What a native edit did:
 * - `type`: one character inserted, nothing replaced;
 * - `delete`: characters removed, nothing inserted;
 * - `paste`: several characters inserted at once (paste, autofill, drop, IME commit);
 * - `replace`: one character inserted over existing characters (a selection, or the character
 *   under the caret when the value is full), or the text did not change at all.
 */
export type OtpInputKind = 'type' | 'delete' | 'paste' | 'replace';

/** Result of `applyInput`. */
export interface OtpInputResult {
  /** The next sanitised value. */
  readonly value: string;
  /** The next selection, in code points of `value`. */
  readonly selection: OtpSelection;
  readonly kind: OtpInputKind;
}
