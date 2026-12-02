import { codePointLength, sanitize, select, toChars } from './chars';
import { wholeCode } from './extract';
import type { ResolvedOtpOptions } from './options';
import type { OtpInputKind, OtpInputResult, OtpSelection, OtpSnapshot } from './types';

/** Where a native edit happened: `before[start..removedEnd]` became `after[start..insertedEnd]`. */
interface Edit {
  start: number;
  removedEnd: number;
  insertedEnd: number;
}

const isOffset = (offset: number | undefined, max: number): offset is number =>
  offset !== undefined && Number.isInteger(offset) && offset >= 0 && offset <= max;

const matches = (
  a: readonly string[],
  aFrom: number,
  b: readonly string[],
  bFrom: number,
  count: number,
) => {
  for (let i = 0; i < count; i++) if (a[aFrom + i] !== b[bFrom + i]) return false;
  return true;
};

/**
 * Locates the edit between the previous value and the native text. Evidence, strongest first:
 * the native caret after the edit (everything after it is the untouched tail), the previous
 * selection (a native edit replaces it), then a plain common prefix/suffix diff.
 */
const locate = (
  before: readonly string[],
  after: readonly string[],
  caret: number | undefined,
  previous: OtpSelection,
): Edit => {
  const shortest = Math.min(before.length, after.length);
  let prefix = 0;
  while (prefix < shortest && before[prefix] === after[prefix]) prefix++;

  if (isOffset(caret, after.length)) {
    const tail = after.length - caret;
    if (tail <= before.length && matches(before, before.length - tail, after, caret, tail)) {
      const removedEnd = before.length - tail;
      return { start: Math.min(prefix, caret, removedEnd), removedEnd, insertedEnd: caret };
    }
  }

  const { start, end } = previous;
  const tail = before.length - end;
  if (
    isOffset(start, end) &&
    isOffset(end, before.length) &&
    after.length >= start + tail &&
    prefix >= start &&
    matches(before, end, after, after.length - tail, tail)
  ) {
    return { start, removedEnd: end, insertedEnd: after.length - tail };
  }

  let suffix = 0;
  while (
    suffix < shortest - prefix &&
    before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  ) {
    suffix++;
  }
  return { start: prefix, removedEnd: before.length - suffix, insertedEnd: after.length - suffix };
};

const kindOf = (inserted: number, replaced: number): OtpInputKind =>
  inserted > 1 ? 'paste' : replaced > 0 ? 'replace' : 'type';

const result = (chars: readonly string[], caret: number, kind: OtpInputKind): OtpInputResult =>
  Object.freeze({ value: chars.join(''), selection: select(caret, caret, chars.length), kind });

/**
 * Turns one native input event into the next state. Pure: give it the previous value and
 * selection, the full text the native field now holds, and the native selection after the edit
 * (in code points of `nextRaw`; pass `undefined` when the platform does not report it, as React
 * Native's `onChangeText` does not).
 *
 * Semantics (positions are code points):
 * - The edit is located from the native caret, the previous selection, or a prefix/suffix diff.
 *   Only the inserted segment is normalised and filtered; the rest is the previous value.
 * - A segment that holds a whole code **replaces** the value: '1' + paste '123456' gives
 *   '123456', and pasting over a complete value or a selected range swaps the code. A whole code
 *   is what `extractCode` finds, or a bare code (only valid characters, spaces and separators)
 *   with exactly `length` valid characters, or the same code inserted twice (iOS autofill).
 * - Otherwise the valid characters are inserted at the edit when they fit the free cells. One
 *   typed character in a full value overwrites the character after the caret (typing '9' with
 *   the caret before '3' in '123456' gives '129456'); at the end of a full value it is ignored.
 * - An edit is rejected as a whole, keeping the value and the previous selection, when it inserts
 *   only invalid characters, or several valid characters that do not fit the free cells, or a
 *   segment of at least `length` code points that is no whole code yet would fill every cell:
 *   text that is not a code never becomes a complete value ("Your code is 4821. Call 0800 123
 *   456" or "Ref 2026-11" with length 6).
 * - Deletions shift the tail left, so the value stays contiguous.
 * - The caret lands after the last inserted character, or at the deletion point.
 *
 * @example
 * ```ts
 * const options = resolveOptions({ length: 6 });
 * const prev = { value: '12', selection: { start: 2, end: 2 } };
 * applyInput(prev, '12a3', { start: 4, end: 4 }, options);
 * // { value: '123', selection: { start: 3, end: 3 }, kind: 'paste' }
 * ```
 */
export function applyInput(
  prev: Pick<OtpSnapshot, 'value' | 'selection'>,
  nextRaw: string,
  nextSelection: OtpSelection | undefined,
  options: ResolvedOtpOptions,
): OtpInputResult {
  const fn = 'applyInput';
  const { length } = options;
  const before = Array.from(prev.value);
  const after = Array.from(nextRaw);
  const { start, removedEnd, insertedEnd } = locate(
    before,
    after,
    nextSelection?.end,
    prev.selection,
  );
  const head = toChars(before.slice(0, start).join(''), options, fn);
  const tail = toChars(before.slice(removedEnd).join(''), options, fn);
  const removed = removedEnd - start;
  const inserted = insertedEnd - start;

  if (inserted === 0) {
    const chars = [...head, ...tail];
    if (removed > 0) return result(chars, head.length, 'delete');
    const { start: from, end: to } = nextSelection ?? prev.selection;
    return Object.freeze({
      value: chars.join(''),
      selection: select(from, to, chars.length),
      kind: 'replace',
    });
  }

  const segment = after.slice(start, insertedEnd).join('');
  // Capped: only counts up to a doubled code matter, and a huge paste needs no huge array.
  const chars = toChars(segment, options, fn, 2 * length + 1);
  const code = inserted >= length ? wholeCode(segment, chars, options, fn) : null;
  if (code !== null) return result(code, length, kindOf(inserted, before.length));

  // Several characters must fit the free cells, and a long segment that is not a whole code may
  // not fill every cell either ("Ref 2026-11" into an empty field).
  const room = length - head.length - tail.length;
  const overflows = chars.length > room || (inserted >= length && chars.length >= length);
  if (chars.length === 0 || (chars.length > 1 && overflows)) {
    const value = sanitize(prev.value, options);
    return Object.freeze({
      value,
      selection: select(prev.selection.start, prev.selection.end, codePointLength(value)),
      kind: kindOf(inserted, removed),
    });
  }

  const overwritten = Math.min(
    Math.max(head.length + chars.length + tail.length - length, 0),
    tail.length,
  );
  const kept = tail.slice(overwritten);
  const added = chars.slice(0, length - head.length - kept.length);
  return result(
    [...head, ...added, ...kept],
    head.length + added.length,
    kindOf(inserted, removed + overwritten),
  );
}
