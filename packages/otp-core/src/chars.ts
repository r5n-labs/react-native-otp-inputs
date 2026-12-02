import {
  CASING_REQUIREMENT,
  CHARSET_REQUIREMENT,
  configError,
  type OtpCasing,
  type OtpCharset,
  type ResolvedOtpOptions,
} from './options';
import type { OtpSelection } from './types';

const DIGIT = /[0-9]/;
const LETTER = /[A-Za-z]/;
const ALPHANUMERIC = /[0-9A-Za-z]/;
/** Arabic-Indic (U+0660-0669) and Extended Arabic-Indic (U+06F0-06F9) digits. */
const ARABIC_DIGITS = /[\u0660-\u0669\u06F0-\u06F9]/g;
/** Format characters: zero-width, bidi marks, BOM, soft hyphen, tags. */
const FORMAT = /\p{Cf}/u;
/** Control characters and every Unicode space, line and paragraph separator. */
const SPACE = /[\p{Cc}\p{Z}]/u;

/**
 * NFKC (full-width forms, mathematical digits, ligatures) plus Arabic-Indic digits to ASCII.
 * Both preserve code point positions closely enough for the diff in `applyInput`, which only ever
 * normalises the inserted segment.
 * @internal
 */
export const normalise = (raw: string): string =>
  raw.normalize('NFKC').replace(ARABIC_DIGITS, (digit) => String(digit.charCodeAt(0) & 15));

/**
 * Format characters and variation selectors (U+FE00-FE0F, U+E0100-E01EF), which only change
 * presentation. `char` is one code point, so string comparison orders it by code point; selectors
 * are combining characters and do not belong in a regular-expression character class.
 * @internal
 */
export const isIgnorable = (char: string): boolean =>
  FORMAT.test(char) ||
  (char >= '\uFE00' && char <= '\uFE0F') ||
  (char >= '\u{E0100}' && char <= '\u{E01EF}');

/** @internal */
export const isSpace = (char: string): boolean => SPACE.test(char);

/** @internal */
export const isDigit = (char: string): boolean => DIGIT.test(char);

/** @internal */
export const applyCasing = (char: string, casing: OtpCasing, fn: string): string => {
  switch (casing) {
    case 'preserve':
      return char;
    case 'upper':
      return char.toUpperCase();
    case 'lower':
      return char.toLowerCase();
    default: {
      const invalid: never = casing;
      throw configError(fn, 'casing', CASING_REQUIREMENT, invalid);
    }
  }
};

/**
 * Returns the validity test for one code point under `charset`. Resolving the charset once per
 * call keeps the per-character loop free of option checks.
 * @internal
 */
export const charTest = (charset: OtpCharset | RegExp, fn: string): ((char: string) => boolean) => {
  if (charset instanceof RegExp) return (char) => charset.test(char);
  switch (charset) {
    case 'numeric':
      return (char) => DIGIT.test(char);
    case 'alphabetic':
      return (char) => LETTER.test(char);
    case 'alphanumeric':
      return (char) => ALPHANUMERIC.test(char);
    case 'any':
      return () => true;
    default: {
      const invalid: never = charset;
      throw configError(fn, 'charset', CHARSET_REQUIREMENT, invalid);
    }
  }
};

/**
 * Normalises `raw`, drops whitespace, control and format characters, applies casing, normalises
 * again (casing and dropped characters can leave sequences NFKC composes, so a second pass would
 * change the result: C:S4-4) and keeps the code points the charset accepts, up to `limit`.
 * @internal
 */
export const toChars = (
  raw: string,
  options: ResolvedOtpOptions,
  fn: string,
  limit: number = Number.POSITIVE_INFINITY,
): string[] => {
  const accepts = charTest(options.charset, fn);
  let kept = '';
  for (const char of normalise(raw)) {
    if (!isIgnorable(char) && !isSpace(char)) kept += applyCasing(char, options.casing, fn);
  }
  const chars: string[] = [];
  for (const char of kept.normalize('NFKC')) {
    if (chars.length >= limit) break;
    if (accepts(char)) chars.push(char);
  }
  return chars;
};

/** Number of code points (not UTF-16 code units) in `text`. @internal */
export const codePointLength = (text: string): number => {
  let count = 0;
  for (const _ of text) count++;
  return count;
};

const clamp = (offset: number, max: number): number =>
  offset > 0 ? Math.min(Math.trunc(offset), max) : 0;

/**
 * Builds a frozen selection clamped to `0..max` with `start <= end`. Non-finite or negative
 * offsets clamp to 0.
 * @internal
 */
export const select = (start: number, end: number, max: number): OtpSelection => {
  const from = clamp(start, max);
  const to = clamp(end, max);
  return Object.freeze(from <= to ? { start: from, end: to } : { start: to, end: from });
};

/**
 * Keeps only the characters `options` accept, normalised and cased, truncated to `options.length`.
 * Positions are counted in code points, so an emoji under `charset: 'any'` is one character.
 *
 * @example
 * ```ts
 * sanitize('１２3-4٥6', resolveOptions({ length: 6 })); // '123456'
 * ```
 */
export function sanitize(raw: string, options: ResolvedOtpOptions): string {
  return toChars(raw, options, 'sanitize', options.length).join('');
}

/**
 * `true` when `value` is already sanitised under `options` and has exactly `options.length`
 * characters.
 */
export function isComplete(value: string, options: ResolvedOtpOptions): boolean {
  return codePointLength(value) === options.length && sanitize(value, options) === value;
}
