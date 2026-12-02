import { describe, expect, it } from 'bun:test';
import { getSlots, type OtpSlot, resolveOptions } from './index';

const six = resolveOptions({ length: 6, groups: [3, 3] });
const active = (slots: readonly OtpSlot[]): number[] =>
  slots.filter((slot) => slot.isActive).map((slot) => slot.index);

describe('getSlots', () => {
  it('returns one frozen slot per cell with characters and fill state', () => {
    const slots = getSlots('12', { start: 2, end: 2 }, true, six);
    expect(slots).toHaveLength(6);
    expect(Object.isFrozen(slots)).toBe(true);
    expect(Object.isFrozen(slots[0])).toBe(true);
    expect(slots.map((slot) => slot.char)).toEqual(['1', '2', '', '', '', '']);
    expect(slots.map((slot) => slot.isFilled)).toEqual([true, true, false, false, false, false]);
    expect(slots[2]).toEqual({
      index: 2,
      char: '',
      isFilled: false,
      isActive: true,
      groupIndex: 0,
      isFirstInGroup: false,
      isLastInGroup: true,
    });
  });

  it('marks group membership and boundaries', () => {
    const slots = getSlots(
      '',
      { start: 0, end: 0 },
      false,
      resolveOptions({ length: 5, groups: [2, 1, 2] }),
    );
    expect(slots.map((slot) => slot.groupIndex)).toEqual([0, 0, 1, 2, 2]);
    expect(slots.map((slot) => slot.isFirstInGroup)).toEqual([true, false, true, true, false]);
    expect(slots.map((slot) => slot.isLastInGroup)).toEqual([false, true, true, false, true]);
  });

  it('marks the caret cell, keeping the last cell active when the value is complete', () => {
    expect(active(getSlots('', { start: 0, end: 0 }, true, six))).toEqual([0]);
    expect(active(getSlots('123', { start: 1, end: 1 }, true, six))).toEqual([1]);
    expect(active(getSlots('123456', { start: 6, end: 6 }, true, six))).toEqual([5]);
  });

  it('marks every cell covered by a range', () => {
    expect(active(getSlots('123456', { start: 1, end: 4 }, true, six))).toEqual([1, 2, 3]);
    expect(active(getSlots('123456', { start: 0, end: 6 }, true, six))).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('marks nothing while unfocused', () => {
    expect(active(getSlots('12', { start: 2, end: 2 }, false, six))).toEqual([]);
  });

  it('puts one emoji in one cell', () => {
    const slots = getSlots(
      '😀a',
      { start: 2, end: 2 },
      true,
      resolveOptions({ length: 3, charset: 'any' }),
    );
    expect(slots.map((slot) => slot.char)).toEqual(['😀', 'a', '']);
  });
});
