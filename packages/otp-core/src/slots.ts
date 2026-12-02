import type { ResolvedOtpOptions } from './options';
import type { OtpSelection, OtpSlot } from './types';

/**
 * Computes the render state of every cell (`options.length` entries, frozen).
 *
 * Active cells (only while focused): a caret marks the single cell
 * `min(selection.start, length - 1)`, so a complete value keeps the last cell active; a range
 * marks every cell it covers.
 *
 * @example
 * ```ts
 * const options = resolveOptions({ length: 4, groups: [2, 2] });
 * getSlots('12', { start: 2, end: 2 }, true, options)[2];
 * // { index: 2, char: '', isFilled: false, isActive: true, groupIndex: 1, isFirstInGroup: true, ... }
 * ```
 */
export function getSlots(
  value: string,
  selection: OtpSelection,
  isFocused: boolean,
  options: ResolvedOtpOptions,
): readonly OtpSlot[] {
  const chars = Array.from(value);
  const { length, groups } = options;
  const { start, end } = selection;
  const caret = start === end ? Math.min(start, length - 1) : -1;
  const slots: OtpSlot[] = [];
  groups.forEach((size, groupIndex) => {
    for (let offset = 0; offset < size; offset++) {
      const index = slots.length;
      const char = chars[index] ?? '';
      slots.push(
        Object.freeze({
          index,
          char,
          isFilled: char !== '',
          isActive: isFocused && (caret < 0 ? index >= start && index < end : index === caret),
          groupIndex,
          isFirstInGroup: offset === 0,
          isLastInGroup: offset === size - 1,
        }),
      );
    }
  });
  return Object.freeze(slots);
}

/**
 * Reuses unchanged slot objects (and the whole array when nothing changed) so that memoised cells
 * keep their props.
 * @internal
 */
export const reuseSlots = (
  previous: readonly OtpSlot[],
  next: readonly OtpSlot[],
): readonly OtpSlot[] => {
  let changed = previous.length !== next.length;
  const merged = next.map((slot, index) => {
    const old = previous[index];
    if (old && (Object.keys(slot) as (keyof OtpSlot)[]).every((key) => old[key] === slot[key])) {
      return old;
    }
    changed = true;
    return slot;
  });
  return changed ? Object.freeze(merged) : previous;
};
