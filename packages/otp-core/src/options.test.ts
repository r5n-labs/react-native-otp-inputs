import { describe, expect, it } from 'bun:test';
import { type OtpOptions, resolveOptions } from './index';

describe('resolveOptions', () => {
  it('applies defaults and freezes the result', () => {
    const options = resolveOptions({ length: 6 });
    expect(options).toEqual({ length: 6, charset: 'numeric', casing: 'preserve', groups: [6] });
    expect(Object.isFrozen(options)).toBe(true);
    expect(Object.isFrozen(options.groups)).toBe(true);
  });

  it('treats explicit undefined as the default', () => {
    expect(
      resolveOptions({ length: 4, charset: undefined, casing: undefined, groups: undefined }),
    ).toEqual({ length: 4, charset: 'numeric', casing: 'preserve', groups: [4] });
  });

  it('copies groups so later mutation of the input cannot leak in', () => {
    const groups = [3, 3];
    const options = resolveOptions({ length: 6, groups });
    groups[0] = 5;
    expect(options.groups).toEqual([3, 3]);
  });

  it('accepts every built-in charset and casing, and a RegExp charset', () => {
    for (const charset of ['numeric', 'alphanumeric', 'alphabetic', 'any'] as const) {
      expect(resolveOptions({ length: 1, charset }).charset).toBe(charset);
    }
    for (const casing of ['preserve', 'upper', 'lower'] as const) {
      expect(resolveOptions({ length: 1, casing }).casing).toBe(casing);
    }
    const hex = /[0-9A-F]/i;
    expect(resolveOptions({ length: 1, charset: hex }).charset).toBe(hex);
  });

  it.each([0, 33, 2.5, -1, Number.NaN, Number.POSITIVE_INFINITY])(
    'rejects length %d with a RangeError naming the option and the value',
    (length) => {
      expect(() => resolveOptions({ length })).toThrow(RangeError);
      expect(() => resolveOptions({ length })).toThrow(
        `resolveOptions: "length" must be an integer from 1 to 32, received ${String(length)}`,
      );
    },
  );

  it('accepts the boundary lengths 1 and 32', () => {
    expect(resolveOptions({ length: 1 }).length).toBe(1);
    expect(resolveOptions({ length: 32 }).length).toBe(32);
  });

  it('rejects a non-numeric length coming from JavaScript', () => {
    const options = { length: '6' } as unknown as OtpOptions;
    expect(() => resolveOptions(options)).toThrow('received "6"');
  });

  it('rejects unknown charsets and stateful RegExp flags with a TypeError', () => {
    const unknown = { length: 6, charset: 'hex' } as unknown as OtpOptions;
    expect(() => resolveOptions(unknown)).toThrow(TypeError);
    expect(() => resolveOptions(unknown)).toThrow(/"charset" must be .*, received "hex"$/);
    expect(() => resolveOptions({ length: 6, charset: /\d/g })).toThrow('received /\\d/g');
    expect(() => resolveOptions({ length: 6, charset: /\d/y })).toThrow(TypeError);
  });

  it('rejects unknown casings', () => {
    const options = { length: 6, casing: 'title' } as unknown as OtpOptions;
    expect(() => resolveOptions(options)).toThrow(
      'resolveOptions: "casing" must be "preserve", "upper" or "lower", received "title"',
    );
  });

  it('rejects groups that are not an array, not positive integers or do not add up', () => {
    const notArray = { length: 6, groups: '3,3' } as unknown as OtpOptions;
    expect(() => resolveOptions(notArray)).toThrow(TypeError);
    expect(() => resolveOptions({ length: 6, groups: [3, 2] })).toThrow(RangeError);
    expect(() => resolveOptions({ length: 6, groups: [3, 2] })).toThrow(
      'resolveOptions: "groups" must contain positive integers that add up to "length" (6), received [3, 2]',
    );
    expect(() => resolveOptions({ length: 6, groups: [6, 0] })).toThrow(RangeError);
    expect(() => resolveOptions({ length: 6, groups: [1.5, 4.5] })).toThrow(RangeError);
    expect(() => resolveOptions({ length: 6, groups: [] })).toThrow(RangeError);
  });

  it('rejects a missing options object', () => {
    const missing = undefined as unknown as OtpOptions;
    expect(() => resolveOptions(missing)).toThrow(
      'resolveOptions: "options" must be an object, received undefined',
    );
    expect(() => resolveOptions(null as unknown as OtpOptions)).toThrow('received null');
  });

  it('describes object values without serialising them', () => {
    const options = { length: 6, charset: { source: 'x' } } as unknown as OtpOptions;
    expect(() => resolveOptions(options)).toThrow('received [object Object]');
  });
});
