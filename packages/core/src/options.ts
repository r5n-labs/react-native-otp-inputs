/**
 * Built-in character sets.
 *
 * - `numeric`: ASCII digits `0-9`.
 * - `alphabetic`: ASCII letters `A-Z`, `a-z`.
 * - `alphanumeric`: ASCII digits and letters.
 * - `any`: every code point except whitespace, control and format characters.
 *
 * Input is normalised before it is validated (NFKC, Arabic-Indic digits to ASCII), so full-width
 * and Arabic-Indic digits typed on RTL or CJK keyboards are accepted by `numeric`.
 */
export type OtpCharset = 'numeric' | 'alphanumeric' | 'alphabetic' | 'any';

/** Case transform applied to every accepted character before it is validated and stored. */
export type OtpCasing = 'preserve' | 'upper' | 'lower';

/**
 * Configuration of a one-time code. Pass it through {@link resolveOptions} (or to
 * `createOtpController`) to validate it.
 */
export interface OtpOptions {
  /** Number of characters in a complete code: an integer from 1 to 32. */
  length: number;
  /**
   * Accepted characters. Default `'numeric'`. A `RegExp` is tested against one code point at a
   * time (after casing); it must not use the `g` or `y` flag. Use the `u` flag to match astral
   * characters such as emoji.
   */
  charset?: OtpCharset | RegExp | undefined;
  /** Case transform. Default `'preserve'`. */
  casing?: OtpCasing | undefined;
  /** Visual grouping, for example `[3, 3]`. Positive integers that add up to `length`. Default `[length]`. */
  groups?: readonly number[] | undefined;
}

/** Frozen, validated form of {@link OtpOptions} with every default applied. */
export interface ResolvedOtpOptions {
  readonly length: number;
  readonly charset: OtpCharset | RegExp;
  readonly casing: OtpCasing;
  readonly groups: readonly number[];
}

const MAX_LENGTH = 32;
/** @internal */
export const CHARSET_REQUIREMENT =
  'be "numeric", "alphanumeric", "alphabetic", "any" or a RegExp without the g or y flag';
/** @internal */
export const CASING_REQUIREMENT = 'be "preserve", "upper" or "lower"';
const CHARSETS: readonly unknown[] = ['numeric', 'alphanumeric', 'alphabetic', 'any'];
const CASINGS: readonly unknown[] = ['preserve', 'upper', 'lower'];

const describe = (value: unknown): string =>
  typeof value === 'string'
    ? JSON.stringify(value)
    : Array.isArray(value)
      ? `[${value.map(describe).join(', ')}]`
      : typeof value === 'object' && value !== null && !(value instanceof RegExp)
        ? Object.prototype.toString.call(value)
        : String(value);

/**
 * Builds a configuration error in the `fn: "option" must ..., received <value>` format.
 * @internal
 */
export const configError = (
  fn: string,
  option: string,
  requirement: string,
  received: unknown,
  ErrorType: typeof TypeError | typeof RangeError = TypeError,
): Error => new ErrorType(`${fn}: "${option}" must ${requirement}, received ${describe(received)}`);

const isPositiveInteger = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value > 0;

/** @internal */
export const resolve = (options: OtpOptions, fn: string): ResolvedOtpOptions => {
  if (typeof options !== 'object' || options === null) {
    throw configError(fn, 'options', 'be an object', options);
  }
  const { length, charset = 'numeric', casing = 'preserve', groups = [length] } = options;
  if (!isPositiveInteger(length) || length > MAX_LENGTH) {
    throw configError(fn, 'length', `be an integer from 1 to ${MAX_LENGTH}`, length, RangeError);
  }
  if (charset instanceof RegExp ? charset.global || charset.sticky : !CHARSETS.includes(charset)) {
    throw configError(fn, 'charset', CHARSET_REQUIREMENT, charset);
  }
  if (!CASINGS.includes(casing)) {
    throw configError(fn, 'casing', CASING_REQUIREMENT, casing);
  }
  if (!Array.isArray(groups)) {
    throw configError(fn, 'groups', 'be an array', groups);
  }
  if (!groups.every(isPositiveInteger) || groups.reduce((sum, size) => sum + size, 0) !== length) {
    throw configError(
      fn,
      'groups',
      `contain positive integers that add up to "length" (${length})`,
      groups,
      RangeError,
    );
  }
  return Object.freeze({ length, charset, casing, groups: Object.freeze([...groups]) });
};

/**
 * Validates options and returns their frozen, normalised form. Every pure function of this
 * package takes the resolved form, so validation happens once.
 *
 * @throws RangeError when `length` is not an integer from 1 to 32, or `groups` do not add up to it.
 * @throws TypeError when `charset`, `casing` or `groups` have the wrong type or value.
 *
 * @example
 * ```ts
 * const options = resolveOptions({ length: 6, groups: [3, 3] });
 * sanitize('12-34 56', options); // '123456'
 * ```
 */
export function resolveOptions(options: OtpOptions): ResolvedOtpOptions {
  return resolve(options, 'resolveOptions');
}

/** @internal */
export const sameOptions = (a: ResolvedOtpOptions, b: ResolvedOtpOptions): boolean =>
  a.length === b.length &&
  a.casing === b.casing &&
  String(a.charset) === String(b.charset) &&
  a.groups.join() === b.groups.join();
