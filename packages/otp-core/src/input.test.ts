import { describe, expect, it } from 'bun:test';
import {
  applyInput,
  type OtpSelection,
  type ResolvedOtpOptions,
  resolveOptions,
  sanitize,
} from './index';

const six = resolveOptions({ length: 6 });
const caret = (offset: number): OtpSelection => ({ start: offset, end: offset });
const state = (value: string, start = Array.from(value).length, end = start) => ({
  value,
  selection: { start, end },
});

/** Simulates a native field: replaces the selection with `text`, caret after it. */
const nativeInsert = (value: string, selection: OtpSelection, text: string) => {
  const chars = Array.from(value);
  const raw = [...chars.slice(0, selection.start), text, ...chars.slice(selection.end)].join('');
  return { raw, selection: caret(selection.start + Array.from(text).length) };
};

describe('applyInput', () => {
  describe('typing', () => {
    it('appends at the end', () => {
      expect(applyInput(state('12'), '123', caret(3), six)).toEqual({
        value: '123',
        selection: caret(3),
        kind: 'type',
      });
    });

    it('inserts in the middle when there is room, shifting the tail right', () => {
      expect(applyInput(state('1245', 2), '12345', caret(3), six)).toEqual({
        value: '12345',
        selection: caret(3),
        kind: 'type',
      });
    });

    it('ignores extra characters at the end of a full value', () => {
      expect(applyInput(state('123456'), '1234567', caret(7), six)).toEqual({
        value: '123456',
        selection: caret(6),
        kind: 'type',
      });
    });

    it('overwrites the character after the caret when the value is full', () => {
      expect(applyInput(state('123456', 2), '1293456', caret(3), six)).toEqual({
        value: '129456',
        selection: caret(3),
        kind: 'replace',
      });
    });

    it('moves the caret when the same character is typed over itself (#133)', () => {
      expect(applyInput(state('123456', 2), '1233456', caret(3), six)).toEqual({
        value: '123456',
        selection: caret(3),
        kind: 'replace',
      });
      expect(applyInput(state('123456', 2, 3), '123456', caret(3), six)).toEqual({
        value: '123456',
        selection: caret(3),
        kind: 'replace',
      });
    });

    it('replaces a selected range with the typed character', () => {
      expect(applyInput(state('123456', 1, 4), '1956', caret(2), six)).toEqual({
        value: '1956',
        selection: caret(2),
        kind: 'replace',
      });
    });

    it('replaces everything after select-all', () => {
      expect(applyInput(state('123456', 0, 6), '9', caret(1), six)).toEqual({
        value: '9',
        selection: caret(1),
        kind: 'replace',
      });
    });

    it('rejects an invalid character without moving the caret', () => {
      expect(applyInput(state('12'), '12*', caret(3), six)).toEqual({
        value: '12',
        selection: caret(2),
        kind: 'type',
      });
      expect(applyInput(state('1234', 2), '12a34', caret(3), six)).toEqual({
        value: '1234',
        selection: caret(2),
        kind: 'type',
      });
    });

    it('rejects an invalid character typed over a selection without deleting it', () => {
      expect(applyInput(state('123456', 2, 4), '12x56', caret(3), six)).toEqual({
        value: '123456',
        selection: { start: 2, end: 4 },
        kind: 'replace',
      });
    });

    it('normalises typed full-width and Arabic-Indic digits', () => {
      expect(applyInput(state('12'), '12３', caret(3), six).value).toBe('123');
      expect(applyInput(state('12'), '12٣', caret(3), six).value).toBe('123');
    });

    it('applies casing to typed characters', () => {
      const upper = resolveOptions({ length: 4, charset: 'alphanumeric', casing: 'upper' });
      expect(applyInput(state('AB'), 'ABc', caret(3), upper).value).toBe('ABC');
    });
  });

  describe('deleting', () => {
    it('backspaces at the end', () => {
      expect(applyInput(state('123'), '12', caret(2), six)).toEqual({
        value: '12',
        selection: caret(2),
        kind: 'delete',
      });
    });

    it('backspaces in the middle, shifting the tail left', () => {
      expect(applyInput(state('123456', 3), '12456', caret(2), six)).toEqual({
        value: '12456',
        selection: caret(2),
        kind: 'delete',
      });
    });

    it('deletes forward', () => {
      expect(applyInput(state('123456', 2), '12456', caret(2), six)).toEqual({
        value: '12456',
        selection: caret(2),
        kind: 'delete',
      });
    });

    it('deletes a selected range', () => {
      expect(applyInput(state('123456', 1, 5), '16', caret(1), six)).toEqual({
        value: '16',
        selection: caret(1),
        kind: 'delete',
      });
    });

    it('deletes one of several identical characters at the right place', () => {
      expect(applyInput(state('1123', 2), '123', caret(1), six)).toEqual({
        value: '123',
        selection: caret(1),
        kind: 'delete',
      });
    });

    it('clears everything', () => {
      expect(applyInput(state('123456', 0, 6), '', caret(0), six)).toEqual({
        value: '',
        selection: caret(0),
        kind: 'delete',
      });
    });
  });

  describe('pasting and autofill', () => {
    it('fills an empty field with an autofilled code', () => {
      expect(applyInput(state(''), '123456', caret(6), six)).toEqual({
        value: '123456',
        selection: caret(6),
        kind: 'paste',
      });
    });

    it('replaces a partial value with a whole pasted code (G2: never "112345")', () => {
      expect(applyInput(state('1'), '1123456', caret(7), six)).toEqual({
        value: '123456',
        selection: caret(6),
        kind: 'paste',
      });
      expect(applyInput(state('1'), '1123456', undefined, six).value).toBe('123456');
    });

    it('replaces the value when a whole code is pasted before existing characters', () => {
      expect(applyInput(state('1', 0), '1234561', caret(6), six).value).toBe('123456');
      expect(applyInput(state('1', 0), '1234561', undefined, six).value).toBe('123456');
    });

    it('replaces the value when a whole code is pasted over a selected range', () => {
      expect(applyInput(state('123456', 2, 4), '12654321' + '56', caret(8), six)).toEqual({
        value: '654321',
        selection: caret(6),
        kind: 'paste',
      });
    });

    it('replaces a complete value when a different code is pasted at its end', () => {
      expect(applyInput(state('123456'), '123456654321', caret(12), six).value).toBe('654321');
    });

    it('handles iOS inserting the code twice or after existing digits', () => {
      expect(applyInput(state(''), '123456123456', caret(12), six).value).toBe('123456');
      expect(applyInput(state('12'), '12123456', undefined, six).value).toBe('123456');
      expect(applyInput(state('123456'), '123456123456', undefined, six).value).toBe('123456');
    });

    it('extracts the code from pasted text with noise', () => {
      for (const text of [
        'Your code is 123 456',
        'Your code is 123-456.',
        'G-123456',
        '<#> 123456 AbCdEf12345',
      ]) {
        expect(applyInput(state(''), text, caret(Array.from(text).length), six).value).toBe(
          '123456',
        );
      }
      expect(applyInput(state('99'), '99Code: 123456', caret(14), six).value).toBe('123456');
    });

    it('C:S3-3: rejects a long paste that holds no code instead of truncating it', () => {
      expect(applyInput(state('12'), '121234567', caret(9), six)).toEqual({
        value: '12',
        selection: caret(2),
        kind: 'paste',
      });
    });

    it('inserts a partial code at the caret', () => {
      expect(applyInput(state('12'), '1234', caret(4), six)).toEqual({
        value: '1234',
        selection: caret(4),
        kind: 'paste',
      });
      expect(applyInput(state('1256', 2), '123456', caret(4), six).value).toBe('123456');
    });

    it('overwrites the tail when a partial paste overflows', () => {
      expect(applyInput(state('1234', 1), '199934', caret(4), six)).toEqual({
        value: '199934',
        selection: caret(4),
        kind: 'paste',
      });
    });

    it('keeps only the valid characters of a partial paste', () => {
      expect(applyInput(state('12'), '12a3b', caret(5), six)).toEqual({
        value: '123',
        selection: caret(3),
        kind: 'paste',
      });
    });

    it('rejects a paste without valid characters', () => {
      expect(applyInput(state('12'), '12abc', caret(5), six)).toEqual({
        value: '12',
        selection: caret(2),
        kind: 'paste',
      });
    });
  });

  describe('text that is not a code (C:S3-3)', () => {
    it('C:S3-3: rejects a paste with more digits than fit and no code', () => {
      const text = 'Your code is 4821. Call 0800 123 456';
      expect(applyInput(state('1'), `1${text}`, caret(text.length + 1), six)).toEqual({
        value: '1',
        selection: caret(1),
        kind: 'paste',
      });
      const alnum = resolveOptions({ length: 6, charset: 'alphanumeric' });
      const words = 'Your code is xkcdqz';
      expect(applyInput(state(''), words, caret(words.length), alnum).value).toBe('');
    });

    it('C:S3-3: accepts a bare code with separators and a code inserted twice', () => {
      expect(applyInput(state(''), '12 3456', caret(7), six).value).toBe('123456');
      expect(applyInput(state(''), '123456 123456', caret(13), six).value).toBe('123456');
      expect(applyInput(state(''), 'Ref 2026-11', caret(11), six).value).toBe('');
    });

    it('C:S3-3: inserts several characters that fit the free cells and rejects ones that do not', () => {
      expect(applyInput(state('12'), '12３４', caret(4), six).value).toBe('1234');
      expect(applyInput(state('1234', 2), '12999934', caret(6), six)).toEqual({
        value: '1234',
        selection: caret(2),
        kind: 'paste',
      });
      expect(applyInput(state('1234', 2), '129934', caret(4), six).value).toBe('129934');
    });
  });

  describe('IME composition', () => {
    it('applies committed full-width text', () => {
      expect(applyInput(state('12'), '12３４', caret(4), six).value).toBe('1234');
    });

    it('drops composition leftovers that are not valid characters', () => {
      expect(applyInput(state('12'), '12かな', caret(4), six)).toEqual({
        value: '12',
        selection: caret(2),
        kind: 'paste',
      });
      expect(applyInput(state('12'), '12ni3', caret(5), six).value).toBe('123');
    });
  });

  describe('code points', () => {
    const any = resolveOptions({ length: 4, charset: 'any' });

    it('counts an emoji as one character for value, room and caret', () => {
      expect(applyInput(state('😀a'), '😀a🎉', caret(3), any)).toEqual({
        value: '😀a🎉',
        selection: caret(3),
        kind: 'type',
      });
      expect(applyInput(state('😀a🎉b'), '😀a🎉b😀', caret(5), any).value).toBe('😀a🎉b');
      expect(applyInput(state('😀a🎉b', 1), '😀a🎉b', caret(1), any).selection).toEqual(caret(1));
      expect(applyInput(state('😀😀', 1), '😀', caret(0), any)).toEqual({
        value: '😀',
        selection: caret(0),
        kind: 'delete',
      });
    });
  });

  describe('selection-only events', () => {
    it('maps a new selection for identical text', () => {
      expect(applyInput(state('1234'), '1234', { start: 1, end: 3 }, six)).toEqual({
        value: '1234',
        selection: { start: 1, end: 3 },
        kind: 'replace',
      });
    });

    it('keeps the previous selection when none is reported', () => {
      expect(applyInput(state('1234', 2), '1234', undefined, six).selection).toEqual(caret(2));
    });

    it('clamps and orders out-of-range selections', () => {
      expect(applyInput(state('1234'), '1234', { start: 9, end: -3 }, six).selection).toEqual({
        start: 0,
        end: 4,
      });
      expect(
        applyInput(state('1234'), '1234', { start: Number.NaN, end: 2 }, six).selection,
      ).toEqual({
        start: 0,
        end: 2,
      });
    });
  });

  describe('robustness', () => {
    it('ignores an inconsistent native caret and falls back to the diff', () => {
      expect(applyInput(state('123'), '1234', caret(1), six)).toEqual({
        value: '1234',
        selection: caret(4),
        kind: 'type',
      });
      expect(applyInput(state('123'), '1234', caret(99), six).value).toBe('1234');
      expect(applyInput(state('123'), '1234', caret(1.5), six).value).toBe('1234');
    });

    it('diffs prefix and suffix when neither the caret nor the previous selection explain the edit', () => {
      expect(applyInput(state('1234'), '134', undefined, six)).toEqual({
        value: '134',
        selection: caret(1),
        kind: 'delete',
      });
      expect(applyInput(state('1234', 0), '12934', undefined, six)).toEqual({
        value: '12934',
        selection: caret(3),
        kind: 'type',
      });
    });

    it('ignores a stale previous selection', () => {
      expect(applyInput(state('1234', 2), '12349', undefined, six)).toEqual({
        value: '12349',
        selection: caret(5),
        kind: 'type',
      });
      expect(applyInput(state('1234', 3, 1), '12349', undefined, six).value).toBe('12349');
    });

    it('trusts the native caret over a previous selection that is stale', () => {
      // Text inserted before an untouched value: the caret says where, the old selection (at the end)
      // would put the character after the value.
      expect(applyInput(state('11', 2), '111', caret(1), six)).toEqual({
        value: '111',
        selection: caret(1),
        kind: 'type',
      });
    });

    it('reads a replaced selection from the previous selection when no caret is reported', () => {
      // The diff alone would read '1234' -> '134' as a deletion of one character.
      expect(applyInput(state('1234', 1, 3), '134', undefined, six)).toEqual({
        value: '134',
        selection: caret(2),
        kind: 'replace',
      });
    });

    it('sanitises a previous value that is not valid under the options', () => {
      expect(applyInput(state('1a2'), '1a23', caret(4), six).value).toBe('123');
      expect(applyInput(state('1a2'), '1a2x', caret(4), six).value).toBe('12');
    });

    it('does not freeze on huge native text', () => {
      const huge = '7'.repeat(1_000_000);
      expect(applyInput(state(''), huge, caret(huge.length), six).value).toBe('');
      const code = `${'x'.repeat(1_000_000)} 123456`;
      expect(applyInput(state(''), code, caret(code.length), six).value).toBe('123456');
    });

    it('treats a single character as a whole code when length is 1', () => {
      const one = resolveOptions({ length: 1 });
      expect(applyInput(state('5'), '57', caret(2), one)).toEqual({
        value: '7',
        selection: caret(1),
        kind: 'replace',
      });
      expect(applyInput(state(''), '7', caret(1), one).kind).toBe('type');
    });
  });

  describe('properties', () => {
    const options: ResolvedOtpOptions[] = [
      six,
      resolveOptions({ length: 4, charset: 'alphanumeric', casing: 'upper' }),
      resolveOptions({ length: 5, charset: 'any' }),
    ];
    const alphabet = ['1', '2', '9', 'a', 'Z', '-', ' ', '😀', '٣', '３', '\u200B'];
    let seed = 42;
    const random = (max: number): number => {
      seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31;
      return seed % max;
    };
    const randomText = (max: number): string =>
      Array.from({ length: random(max + 1) }, () => alphabet[random(alphabet.length)]).join('');

    it('always yields a valid value and an ordered in-range selection, collapsed after a change', () => {
      for (const option of options) {
        let current = state('');
        for (let step = 0; step < 2_000; step++) {
          const chars = Array.from(current.value);
          const a = random(chars.length + 1);
          const b = random(chars.length + 1);
          const selection = { start: Math.min(a, b), end: Math.max(a, b) };
          const edit = nativeInsert(current.value, selection, randomText(step % 10 === 0 ? 12 : 2));
          const next = applyInput(
            { value: current.value, selection },
            edit.raw,
            step % 3 === 0 ? undefined : edit.selection,
            option,
          );
          const length = Array.from(next.value).length;
          expect(sanitize(next.value, option)).toBe(next.value);
          expect(length).toBeLessThanOrEqual(option.length);
          expect(next.selection.start).toBeLessThanOrEqual(next.selection.end);
          expect(next.selection.end).toBeLessThanOrEqual(length);
          if (next.value !== current.value) expect(next.selection.start).toBe(next.selection.end);
          current = { value: next.value, selection: next.selection };
        }
      }
    });

    it('typing every character one by one gives the sanitised text', () => {
      for (let round = 0; round < 200; round++) {
        const text = randomText(20);
        let current = state('');
        for (const char of text) {
          const edit = nativeInsert(current.value, current.selection, char);
          const next = applyInput(current, edit.raw, edit.selection, six);
          current = { value: next.value, selection: next.selection };
        }
        expect(current.value).toBe(sanitize(text, six));
      }
    });

    it('backspacing from the end removes exactly one character per step', () => {
      let current = state('123456');
      for (let expected = 5; expected >= 0; expected--) {
        const raw = current.value.slice(0, -1);
        const next = applyInput(current, raw, caret(raw.length), six);
        expect(next.value).toBe('123456'.slice(0, expected));
        current = { value: next.value, selection: next.selection };
      }
    });
  });
});
