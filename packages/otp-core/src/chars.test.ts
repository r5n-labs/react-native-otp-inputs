import { describe, expect, it } from 'bun:test';
import { isComplete, type ResolvedOtpOptions, resolveOptions, sanitize } from './index';

const numeric = resolveOptions({ length: 6 });

describe('sanitize', () => {
  it('keeps only accepted characters and truncates to length', () => {
    expect(sanitize('12a3-4 5_6789', numeric)).toBe('123456');
    expect(sanitize('', numeric)).toBe('');
    expect(sanitize('abc', numeric)).toBe('');
  });

  it('normalises full-width and mathematical digits (NFKC)', () => {
    expect(sanitize('１２３４５６', numeric)).toBe('123456');
    expect(sanitize('𝟏𝟐𝟑', numeric)).toBe('123');
  });

  it('maps Arabic-Indic and Extended Arabic-Indic digits to ASCII', () => {
    expect(sanitize('٠١٢٣٤٥٦٧٨٩', resolveOptions({ length: 10 }))).toBe('0123456789');
    expect(sanitize('۰۱۲۳۴۵۶۷۸۹', resolveOptions({ length: 10 }))).toBe('0123456789');
    expect(sanitize('١٢٣abc', resolveOptions({ length: 6, charset: 'any' }))).toBe('123abc');
  });

  it('strips zero-width, bidi, format characters and whitespace', () => {
    expect(sanitize('1\u200B2\u200C3\u200D4\u2060\uFEFF5\u00AD6', numeric)).toBe('123456');
    expect(sanitize('\u200E12\u200F34\u202A56\u202C', numeric)).toBe('123456');
    const any = resolveOptions({ length: 6, charset: 'any' });
    expect(sanitize(' a\tb\nc\u00A0d\u3000e\u2028f ', any)).toBe('abcdef');
    expect(sanitize('a\u0000b\u007Fc', any)).toBe('abc');
    expect(sanitize('a\uFE0Eb\u{E0100}c\u{E01EF}d\u{E0001}', any)).toBe('abcd');
  });

  it('drops variation selectors from the first to the last code point of their ranges', () => {
    const any = resolveOptions({ length: 8, charset: 'any' });
    expect(sanitize('a\uFE00b\uFE0Fc\u{E0100}d\u{E01EF}e', any)).toBe('abcde');
    expect(sanitize('a\uFE20', any)).toBe('a\uFE20');
  });

  it('applies the built-in charsets to ASCII letters and digits', () => {
    const alpha = resolveOptions({ length: 8, charset: 'alphabetic' });
    const alnum = resolveOptions({ length: 8, charset: 'alphanumeric' });
    expect(sanitize('aB1-cD2é', alpha)).toBe('aBcD');
    expect(sanitize('aB1-cD2é', alnum)).toBe('aB1cD2');
    expect(sanitize('ＡＢ１２', alnum)).toBe('AB12');
  });

  it('applies casing before validation, so a case-sensitive RegExp accepts typed lower case', () => {
    const hex = resolveOptions({ length: 6, charset: /[0-9A-F]/, casing: 'upper' });
    expect(sanitize('de ad-be', hex)).toBe('DEADBE');
    expect(sanitize('xyz', hex)).toBe('');
    const lower = resolveOptions({ length: 4, charset: 'alphabetic', casing: 'lower' });
    expect(sanitize('AbCd', lower)).toBe('abcd');
  });

  it('counts code points, so an emoji is one character under charset any', () => {
    const any = resolveOptions({ length: 3, charset: 'any' });
    expect(sanitize('😀a🎉b', any)).toBe('😀a🎉');
    expect(sanitize('❤\uFE0F👍🏽', any)).toBe('❤👍🏽');
    expect(sanitize('👨\u200D👩\u200D👧', any)).toBe('👨👩👧');
  });

  it('tests a RegExp charset against one code point at a time', () => {
    const emoji = resolveOptions({ length: 2, charset: /\p{Extended_Pictographic}/u });
    expect(sanitize('a😀b🎉c', emoji)).toBe('😀🎉');
  });

  it('expands case mappings that produce several characters', () => {
    const any = resolveOptions({ length: 4, charset: 'any', casing: 'upper' });
    expect(sanitize('ßa', any)).toBe('SSA');
  });

  it('rejects hand-made options with an unknown charset or casing', () => {
    const badCharset = { ...numeric, charset: 'hex' } as unknown as ResolvedOtpOptions;
    expect(() => sanitize('1', badCharset)).toThrow(
      /^sanitize: "charset" must be "numeric", .*, received "hex"$/,
    );
    const badCasing = { ...numeric, casing: 'title' } as unknown as ResolvedOtpOptions;
    expect(() => sanitize('1', badCasing)).toThrow(TypeError);
  });

  it('stops early on huge input', () => {
    const huge = '1'.repeat(1_000_000);
    expect(sanitize(huge, numeric)).toBe('111111');
  });
});

describe('idempotence (C:S4-4)', () => {
  it.each([
    ['\u0390', resolveOptions({ length: 3, charset: 'any', casing: 'upper' })],
    ['i\u0307a', resolveOptions({ length: 3, charset: 'any', casing: 'upper' })],
    ['e \u0301x', resolveOptions({ length: 3, charset: 'any' })],
  ])('C:S4-4: sanitize(sanitize(%j)) equals sanitize(%j)', (raw, options) => {
    const once = sanitize(raw, options);
    expect(sanitize(once, options)).toBe(once);
    expect(isComplete(once, options)).toBe(Array.from(once).length === options.length);
  });

  it('C:S4-4: composes a cased sequence before counting', () => {
    const upper = resolveOptions({ length: 3, charset: 'any', casing: 'upper' });
    expect(Array.from(sanitize('\u0390', upper))).toEqual(['\u03AA', '\u0301']);
    expect(sanitize('i\u0307ab', upper)).toBe('\u0130AB');
  });
});

describe('isComplete', () => {
  it('requires exactly length sanitised characters', () => {
    expect(isComplete('123456', numeric)).toBe(true);
    expect(isComplete('12345', numeric)).toBe(false);
    expect(isComplete('1234567', numeric)).toBe(false);
    expect(isComplete('12345a', numeric)).toBe(false);
    expect(isComplete('１２３４５６', numeric)).toBe(false);
  });

  it('counts emoji as single characters', () => {
    expect(isComplete('😀😀', resolveOptions({ length: 2, charset: 'any' }))).toBe(true);
  });
});
