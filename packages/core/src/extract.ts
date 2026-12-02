import {
  applyCasing,
  charTest,
  codePointLength,
  isDigit,
  isIgnorable,
  isSpace,
  normalise,
  toChars,
} from './chars';
import type { ResolvedOtpOptions } from './options';

/** Characters that may sit between digit groups of one code: "123-456", "12.34.56", "123 456". */
const SEPARATOR = /[-.\u00B7\u2010-\u2015\u2212\u30FB]/;
/** Under `charset: 'any'`, punctuation delimits candidates instead of belonging to them. */
const WORDLIKE = /[\p{L}\p{N}\p{M}\p{S}]/u;
const SPACES = /[\p{Cc}\p{Z}]+/u;
/** All-capitals SMS words ranked below every other candidate of the same length. */
const STOP_WORDS = new Set(
  'CODE YOUR THE THIS THAT YOU FOR OTP PIN SMS ENTER LOGIN SHARE VERIFY TOKEN PASSCODE'.split(' '),
);

/** A run of accepted characters; `chars` is capped because only exact-length runs matter. */
interface Run {
  chars: string[];
  count: number;
  /** Digit groups joined into this run, and the size of the first one. */
  groups: number;
  size: number;
  /** Every joined group has the size of the first ("123 456", "12.34.56", not "2026-11"). */
  even: boolean;
  digitsOnly: boolean;
  hasDigit: boolean;
  hasLower: boolean;
}

interface Scan {
  /** Joined digit groups (or a single group) waiting to be evaluated. */
  chain: Run | null;
  /** The group being read. */
  group: Run | null;
  /** Separators since the last group, or -1 when anything else came in between. */
  gap: number;
  gapBeforeGroup: number;
  /** First exact-length candidate of evenly sized digit groups joined by separators. */
  joined: string | null;
  /** First exact-length candidate without digits or lower-case letters, and the first stop word. */
  upper: string | null;
  stop: string | null;
  /** First exact-length candidate with lower-case letters and no digits. */
  lower: string | null;
  runs: number;
  strays: number;
}

/** Records a finished run; returns its code when it wins outright (one group with a digit). */
const evaluate = (scan: Scan, run: Run, length: number): string | null => {
  scan.runs++;
  if (run.count !== length) return null;
  const code = run.chars.join('');
  if (run.hasDigit && run.groups === 1) return code;
  if (run.hasDigit) {
    if (run.even) scan.joined ??= code;
  } else if (run.hasLower) scan.lower ??= code;
  else if (STOP_WORDS.has(code.toUpperCase())) scan.stop ??= code;
  else scan.upper ??= code;
  return null;
};

/** Ends the current group: joins it to the chain ("123 456") or evaluates the previous chain. */
const closeGroup = (scan: Scan, length: number): string | null => {
  const { group, chain } = scan;
  if (group === null) return null;
  scan.group = null;
  scan.gap = 0;
  group.size = group.count;
  if (chain !== null && scan.gapBeforeGroup === 1 && chain.digitsOnly && group.digitsOnly) {
    chain.count += group.count;
    chain.groups++;
    chain.even &&= group.size === chain.size;
    chain.chars.push(...group.chars.slice(0, length + 1 - chain.chars.length));
    return null;
  }
  scan.chain = group;
  return chain === null ? null : evaluate(scan, chain, length);
};

/**
 * Finds a one-time code in free text such as an SMS body or clipboard content, or returns `null`
 * when there is no plausible code. Runs in linear time and keeps at most `length + 1` characters
 * per candidate, so hostile input (megabytes of digits or separators) is safe.
 *
 * Rules, in order:
 * 1. An origin-bound line (`@example.com #123456`, the iOS domain-bound SMS and WebOTP format)
 *    wins when its code is valid and has exactly `length` characters.
 * 2. Otherwise candidates are maximal runs of accepted characters. Digit runs joined by one
 *    separator (space, dash, dot) form one joined candidate ("123 456", "123-456", "12.34.56")
 *    when the groups have equal sizes; "2026-11" or "0800 123" are no candidates. A candidate
 *    counts only with exactly `length` characters, so a 7-digit number never yields a 6-digit
 *    code, and "555-123" inside "0800 555-123" is never one.
 * 3. Ranking: the first contiguous candidate containing a digit; else the first joined
 *    candidate (so "12.05.26" or "555-123" lose to a later "834912"); else the first candidate
 *    without lower-case letters ("ABCDEF") that is not a common SMS word such as "YOUR" or
 *    "CODE"; else the first such word. A lower-case word is returned only when it is the
 *    entire text.
 *
 * Text is normalised as in `sanitize`, and the result is cased.
 *
 * @example
 * ```ts
 * const options = resolveOptions({ length: 6 });
 * extractCode('Your code is 123-456.', options); // '123456'
 * extractCode('<#> 123456 FA+9qCX9VSu', options); // '123456'
 * extractCode('Call 0800 123 456', options); // null
 * ```
 */
export function extractCode(text: string, options: ResolvedOtpOptions): string | null {
  const fn = 'extractCode';
  const { length, casing, charset } = options;
  const accepts = charTest(charset, fn);
  const normalised = normalise(text);

  let origin = '';
  for (const token of normalised.split(SPACES)) {
    if (origin.length > 1 && token.startsWith('#')) {
      const code = toChars(token.slice(1), options, fn);
      if (code.length === length && codePointLength(token) === length + 1) return code.join('');
    }
    origin = token.startsWith('@') ? token : '';
  }

  const scan: Scan = {
    chain: null,
    group: null,
    gap: -1,
    gapBeforeGroup: -1,
    joined: null,
    upper: null,
    stop: null,
    lower: null,
    runs: 0,
    strays: 0,
  };

  for (const char of normalised) {
    if (isIgnorable(char)) continue;
    if (isSpace(char) || SEPARATOR.test(char)) {
      const code = closeGroup(scan, length);
      if (code !== null) return code;
      if (scan.gap >= 0) scan.gap++;
      continue;
    }
    const cased = applyCasing(char, casing, fn);
    if ((charset !== 'any' || WORDLIKE.test(char)) && [...cased].every(accepts)) {
      const group = scan.group ?? emptyGroup(scan);
      for (const accepted of cased) {
        if (group.chars.length <= length) group.chars.push(accepted);
        group.count++;
      }
      group.digitsOnly &&= isDigit(char);
      group.hasDigit ||= isDigit(char);
      group.hasLower ||= char !== char.toUpperCase();
      continue;
    }
    const code = closeGroup(scan, length);
    if (code !== null) return code;
    scan.strays++;
    scan.gap = -1;
  }

  const code = closeGroup(scan, length) ?? (scan.chain && evaluate(scan, scan.chain, length));
  return (
    code ??
    scan.joined ??
    scan.upper ??
    scan.stop ??
    (scan.runs === 1 && scan.strays === 0 ? scan.lower : null)
  );
}

const emptyGroup = (scan: Scan): Run => {
  scan.gapBeforeGroup = scan.gap;
  scan.group = {
    chars: [],
    count: 0,
    groups: 1,
    size: 0,
    even: true,
    digitsOnly: true,
    hasDigit: false,
    hasLower: false,
  };
  return scan.group;
};

/**
 * Whether `text` is a bare code: nothing but valid characters, spaces and separators.
 * @internal
 */
export const isBare = (text: string, options: ResolvedOtpOptions, fn: string): boolean => {
  const accepts = charTest(options.charset, fn);
  for (const char of normalise(text)) {
    if (isIgnorable(char) || isSpace(char) || SEPARATOR.test(char)) continue;
    if (![...applyCasing(char, options.casing, fn)].every(accepts)) return false;
  }
  return true;
};

/**
 * The whole code carried by `text`, whose valid characters are `chars`, or `null` (C:S3-3): the
 * code `extractCode` finds, else for a bare code its characters when there are exactly `length`
 * ("12 3456"), or one half when the same code arrived twice (iOS autofill, "123456123456").
 * Never builds a code from other text.
 * @internal
 */
export const wholeCode = (
  text: string,
  chars: readonly string[],
  options: ResolvedOtpOptions,
  fn: string,
): string[] | null => {
  const { length } = options;
  const code = extractCode(text, options);
  if (code !== null) return Array.from(code);
  if (!isBare(text, options, fn)) return null;
  const half = chars.slice(0, length);
  return chars.length === length ||
    (chars.length === 2 * length && half.join('') === chars.slice(length).join(''))
    ? half
    : null;
};
