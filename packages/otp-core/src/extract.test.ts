import { describe, expect, it } from 'bun:test';
import { extractCode, type ResolvedOtpOptions, resolveOptions } from './index';

const six = resolveOptions({ length: 6 });
const four = resolveOptions({ length: 4 });
const alnum = resolveOptions({ length: 6, charset: 'alphanumeric' });

describe('extractCode', () => {
  it.each([
    ['123456', '123456'],
    ['Your code is 123456', '123456'],
    ['Your code is 123-456.', '123456'],
    ['123 456', '123456'],
    ['12.34.56', '123456'],
    ['code: 12 34 56', '123456'],
    ['G-123456 is your Google verification code.', '123456'],
    ['<#> 123456 AbCdEf12345', '123456'],
    ['<#> Your ExampleApp code is: 123456\nFA+9qCX9VSu', '123456'],
    ['123456 is your code.\n\n@example.com #123456', '123456'],
    ['  \t123456\n', '123456'],
    ['Kod: ١٢٣٤٥٦', '123456'],
    ['رمز التحقق ۱۲۳۴۵۶', '123456'],
    ['您的验证码是123456，请勿泄露', '123456'],
    ['认证码：１２３４５６', '123456'],
    ['Code\u00A0123\u202F456', '123456'],
    ['1\u200B2\u200B3\u200B4\u200B5\u200B6', '123456'],
    ['123–456', '123456'],
    ['Your code is 123456. Valid for 10 minutes.', '123456'],
    ['Code 482193, expires 12.05.2025', '482193'],
  ])('finds the code in %j', (text, code) => {
    expect(extractCode(text, six)).toBe(code);
  });

  it.each([
    ['', 'empty text'],
    ['no digits here', 'no candidate'],
    ['12345', 'too short'],
    ['1234567', 'a longer number never yields a substring'],
    ['Call 0800 123 456', 'separated groups adding up to more than length'],
    ['Your code is 123 456 789', 'three groups of three'],
    ['ID12345678', 'longer run glued to letters'],
    ['123  456', 'two separators break a group chain'],
    ['123. 456', 'sentence end breaks a group chain'],
  ])('returns null for %j (%s)', (text) => {
    expect(extractCode(text, six)).toBeNull();
  });

  it('picks the first exact-length candidate when there are several', () => {
    expect(extractCode('Use 1234 or 5678', four)).toBe('1234');
    expect(extractCode('Order 98765, code 4821', four)).toBe('4821');
  });

  it('prefers the origin-bound code over earlier candidates', () => {
    expect(extractCode('Order 987654: your code is 111111\n@shop.example #123456', six)).toBe(
      '123456',
    );
    expect(extractCode('@shop.example #123456 %iframe.example', six)).toBe('123456');
  });

  it('ignores a malformed origin-bound line and falls back to the text', () => {
    expect(extractCode('code 654321 @shop.example #12345x', six)).toBe('654321');
    expect(extractCode('code 654321 @ #123456', six)).toBe('654321');
    expect(extractCode('code 654321 shop.example #123456', six)).toBe('654321');
  });

  describe('ranking (C:S3-2)', () => {
    it.each([
      ['Login on 12.05.26: your code is 834912', six, '834912'],
      ['Call 555-123 if this was not you. Code: 834912', six, '834912'],
      ['Ref 2026-11, call 0800 123', six, null],
      ['YOUR CODE IS ABCD', resolveOptions({ length: 4, charset: 'alphabetic' }), 'ABCD'],
    ])('C:S3-2: %s', (text, options, expected) => {
      expect(extractCode(text, options)).toBe(expected);
    });

    it.each([
      ['123-456', '123456'],
      ['123 456', '123456'],
      ['Your code is 123 456.', '123456'],
      ['Code: 12.34.56', '123456'],
      ['Login on 12.05.26', '120526'],
      ['Call +1 555 123 4567', null],
      ['Your code: 0800 123456', null],
    ])('C:S3-2: keeps evenly grouped codes as a fallback: %s', (text, expected) => {
      expect(extractCode(text, six)).toBe(expected);
    });

    it('C:S3-2: ranks joined digits above letters and common words below other letters', () => {
      expect(extractCode('Ref ABCDEF, code 123-456', alnum)).toBe('123456');
      const letters = resolveOptions({ length: 4, charset: 'alphabetic' });
      expect(extractCode('ABCD IS YOUR CODE', letters)).toBe('ABCD');
      expect(extractCode('YOUR CODE', letters)).toBe('YOUR');
      const lower = resolveOptions({ length: 4, charset: 'alphabetic', casing: 'lower' });
      expect(extractCode('YOUR CODE IS ABCD', lower)).toBe('abcd');
    });

    it('C:S3-2: keeps the origin-bound line first', () => {
      expect(extractCode('Code 834912\n\n@app.example #123456', six)).toBe('123456');
    });
  });

  describe('non-numeric charsets', () => {
    it('prefers candidates containing a digit, so ordinary words are skipped', () => {
      expect(extractCode('Your code is A1B2C3', alnum)).toBe('A1B2C3');
      expect(extractCode('Please enter 4K9P2Z now', alnum)).toBe('4K9P2Z');
      expect(
        extractCode(
          'Use 4 digit code A1B2',
          resolveOptions({ length: 4, charset: 'alphanumeric' }),
        ),
      ).toBe('A1B2');
    });

    it('accepts an upper-case word when nothing contains a digit', () => {
      const alpha = resolveOptions({ length: 6, charset: 'alphabetic' });
      expect(extractCode('Please enter ABCDEF', alpha)).toBe('ABCDEF');
      expect(extractCode('Your code is QWERTY', alnum)).toBe('QWERTY');
    });

    it('accepts a lower-case word only when it is the whole text', () => {
      const alpha = resolveOptions({ length: 6, charset: 'alphabetic' });
      expect(extractCode('abcdef', alpha)).toBe('abcdef');
      expect(extractCode('  abcdef. ', alpha)).toBe('abcdef');
      expect(extractCode('Please enter abcdef', alpha)).toBeNull();
      expect(extractCode('abcdef!', alpha)).toBeNull();
      expect(extractCode('abc def', alpha)).toBeNull();
    });

    it('does not join letter groups across separators', () => {
      expect(extractCode('AB-12CD', alnum)).toBeNull();
      expect(extractCode('G-123456', alnum)).toBe('123456');
    });

    it('applies casing to the result and uses the original case to rank candidates', () => {
      const upper = resolveOptions({ length: 6, charset: /[0-9A-Z]/, casing: 'upper' });
      expect(extractCode('Your code is ab12cd', upper)).toBe('AB12CD');
      expect(
        extractCode(
          'Please enter abcdef ok',
          resolveOptions({ length: 6, charset: 'alphabetic', casing: 'upper' }),
        ),
      ).toBeNull();
    });

    it('treats punctuation as a delimiter under charset any', () => {
      const any = resolveOptions({ length: 6, charset: 'any' });
      expect(extractCode('Hello, your code: ab12cd!', any)).toBe('ab12cd');
      expect(extractCode('Code «😀😀😀😀😀😀»', any)).toBe('😀😀😀😀😀😀');
    });

    it('works with RegExp charsets', () => {
      const hex = resolveOptions({ length: 6, charset: /[0-9a-f]/i });
      expect(extractCode('Token: dead42 (expires soon)', hex)).toBe('dead42');
      expect(extractCode('Token: DEAD42', hex)).toBe('DEAD42');
    });
  });

  it('handles single-character codes', () => {
    expect(extractCode('Press 7 to continue', resolveOptions({ length: 1 }))).toBe('7');
  });

  it('rejects hand-made options with an unknown charset', () => {
    const bad = { ...six, charset: 'hex' } as unknown as ResolvedOtpOptions;
    expect(() => extractCode('123456', bad)).toThrow('extractCode: "charset"');
  });

  describe('runs in linear time on hostile input', () => {
    const megabyte = 1_000_000;
    const cases: [string, string, ResolvedOtpOptions][] = [
      ['digits', '1'.repeat(megabyte), six],
      ['digit groups joined by spaces', '1 '.repeat(megabyte / 2), six],
      ['digit groups joined by dashes', '12-'.repeat(megabyte / 3), six],
      ['separators only', '- . '.repeat(megabyte / 4), six],
      ['letters for alphanumeric', 'a'.repeat(megabyte), alnum],
      ['words for alphanumeric', 'abcdefg '.repeat(megabyte / 8), alnum],
      ['origin markers', '@a #b '.repeat(megabyte / 6), six],
      ['mixed noise', 'x1-2.3 4ab'.repeat(megabyte / 10), six],
      ['emoji under any', '😀'.repeat(megabyte / 2), resolveOptions({ length: 6, charset: 'any' })],
    ];
    it.each(cases)('%s', (_name, text, options) => {
      const started = performance.now();
      expect(extractCode(text, options)).toBeNull();
      expect(performance.now() - started).toBeLessThan(2000);
    });

    it('finds a code at the end of a megabyte of noise', () => {
      const text = `${'x '.repeat(megabyte / 2)}code 123456`;
      expect(extractCode(text, six)).toBe('123456');
    });
  });
});
