import { describe, expect, it, mock } from 'bun:test';
import { createOtpController, type OtpControllerOptions, type OtpSnapshot } from './index';

const setup = (options: Partial<OtpControllerOptions> = {}) => {
  const onChange = mock<(value: string) => void>();
  const onComplete = mock<(value: string) => void>();
  const controller = createOtpController({ length: 6, onChange, onComplete, ...options });
  const listener = mock<() => void>();
  controller.subscribe(listener);
  return { controller, onChange, onComplete, listener };
};

const caret = (offset: number) => ({ start: offset, end: offset });

describe('createOtpController', () => {
  describe('initial state', () => {
    it('starts empty, unfocused, with the caret at 0', () => {
      const { controller } = setup();
      const snapshot = controller.getSnapshot();
      expect(snapshot.value).toBe('');
      expect(snapshot.selection).toEqual(caret(0));
      expect(snapshot.isFocused).toBe(false);
      expect(snapshot.isComplete).toBe(false);
      expect(snapshot.slots).toHaveLength(6);
      expect(snapshot.options).toEqual({
        length: 6,
        charset: 'numeric',
        casing: 'preserve',
        groups: [6],
      });
      expect(Object.isFrozen(snapshot)).toBe(true);
    });

    it('sanitises defaultValue and value without firing callbacks', () => {
      const fromDefault = setup({ defaultValue: '12a3' });
      expect(fromDefault.controller.getSnapshot().value).toBe('123');
      expect(fromDefault.controller.getSnapshot().selection).toEqual(caret(3));
      const controlled = setup({ value: '123456', defaultValue: '999' });
      expect(controlled.controller.getSnapshot().value).toBe('123456');
      expect(controlled.controller.getSnapshot().isComplete).toBe(true);
      expect(controlled.onChange).not.toHaveBeenCalled();
      expect(controlled.onComplete).not.toHaveBeenCalled();
    });

    it('extracts a code from a long initial value', () => {
      expect(setup({ defaultValue: 'Call 0800, code 123456' }).controller.getSnapshot().value).toBe(
        '123456',
      );
    });

    it('validates options and initial values', () => {
      expect(() => createOtpController({ length: 0 })).toThrow(
        'createOtpController: "length" must be an integer from 1 to 32, received 0',
      );
      const bad = { length: 6, defaultValue: 123 } as unknown as OtpControllerOptions;
      expect(() => createOtpController(bad)).toThrow(
        'createOtpController: "defaultValue" must be a string, received 123',
      );
      const badValue = { length: 6, value: 123 } as unknown as OtpControllerOptions;
      expect(() => createOtpController(badValue)).toThrow('"value" must be a string');
    });
  });

  describe('input', () => {
    it('commits, notifies once, then calls onChange and onComplete in order', () => {
      const calls: string[] = [];
      const controller = createOtpController({
        length: 4,
        onChange: (value) => calls.push(`change:${value}:${controller.getSnapshot().value}`),
        onComplete: (value) => calls.push(`complete:${value}`),
      });
      controller.subscribe(() => calls.push(`notify:${controller.getSnapshot().value}`));
      controller.input('1234', caret(4));
      expect(calls).toEqual(['notify:1234', 'change:1234:1234', 'complete:1234']);
    });

    it('types a code one character at a time (#115: no lost keystrokes)', () => {
      const { controller, onChange, onComplete, listener } = setup();
      for (const text of ['1', '12', '123', '1234', '12345', '123456']) controller.input(text);
      expect(controller.getSnapshot().value).toBe('123456');
      expect(onChange.mock.calls.map(([value]) => value)).toEqual([
        '1',
        '12',
        '123',
        '1234',
        '12345',
        '123456',
      ]);
      expect(onComplete).toHaveBeenCalledOnce();
      expect(onComplete).toHaveBeenCalledWith('123456');
      expect(listener).toHaveBeenCalledTimes(6);
    });

    it('handles deletion that arrives only as shorter text (no key events, #213)', () => {
      const { controller, onChange } = setup();
      for (const text of ['1', '12', '123', '12']) controller.input(text);
      expect(controller.getSnapshot().value).toBe('12');
      expect(onChange).toHaveBeenCalledTimes(4);
    });

    it('does not call onChange for rejected characters or identical values', () => {
      const { controller, onChange, listener } = setup({ defaultValue: '12' });
      controller.input('12*', caret(3));
      controller.input('12', caret(2));
      expect(onChange).not.toHaveBeenCalled();
      expect(listener).not.toHaveBeenCalled();
    });

    it('notifies without callbacks when only the caret moves (#133)', () => {
      const { controller, onChange, listener } = setup({ defaultValue: '123456' });
      controller.setSelection({ start: 2, end: 3 });
      listener.mockClear();
      controller.input('123456', caret(3));
      expect(controller.getSnapshot().selection).toEqual(caret(3));
      expect(onChange).not.toHaveBeenCalled();
      expect(listener).toHaveBeenCalledOnce();
    });

    it('fires onComplete for a pasted whole code', () => {
      const { controller, onChange, onComplete } = setup({ defaultValue: '1' });
      controller.input('1123456', caret(7));
      expect(controller.getSnapshot().value).toBe('123456');
      expect(onChange).toHaveBeenCalledOnce();
      expect(onComplete).toHaveBeenCalledWith('123456');
    });
  });

  describe('onComplete (G6)', () => {
    it('fires again when one complete code is edited into another', () => {
      const { controller, onComplete } = setup();
      controller.input('123456');
      controller.setSelection({ start: 2, end: 3 });
      controller.input('129456', caret(3));
      controller.input('129456654321', caret(12));
      expect(onComplete.mock.calls.map(([value]) => value)).toEqual(['123456', '129456', '654321']);
    });

    it('does not fire for an unchanged value, controlled updates or silent sets', () => {
      const { controller, onComplete, onChange } = setup({ value: '123456' });
      controller.setSelection({ start: 2, end: 3 });
      controller.input('123456', caret(3));
      controller.update({ value: '654321' });
      controller.setValue('111111', { silent: true });
      expect(onComplete).not.toHaveBeenCalled();
      expect(onChange).not.toHaveBeenCalled();
    });

    it('fires after the value became incomplete and complete again', () => {
      const { controller, onComplete } = setup({ defaultValue: '123456' });
      controller.input('12345');
      controller.input('123456');
      expect(onComplete).toHaveBeenCalledOnce();
    });
  });

  describe('setValue and clear', () => {
    it('sets, sanitises and moves the caret to the end, firing callbacks', () => {
      const { controller, onChange, onComplete } = setup();
      controller.setFocused(true);
      controller.setValue('12-34');
      expect(controller.getSnapshot().value).toBe('1234');
      expect(controller.getSnapshot().selection).toEqual(caret(4));
      expect(onChange).toHaveBeenCalledWith('1234');
      controller.setValue('Your code is 123456');
      expect(controller.getSnapshot().value).toBe('123456');
      expect(onComplete).toHaveBeenCalledWith('123456');
    });

    it('skips callbacks when silent but still notifies subscribers', () => {
      const { controller, onChange, listener } = setup();
      controller.setValue('12', { silent: true });
      expect(controller.getSnapshot().value).toBe('12');
      expect(onChange).not.toHaveBeenCalled();
      expect(listener).toHaveBeenCalledOnce();
    });

    it('rejects a non-string value', () => {
      const { controller } = setup();
      expect(() => controller.setValue(5 as unknown as string)).toThrow(
        'setValue: "value" must be a string, received 5',
      );
    });

    it('clears with a user-visible change', () => {
      const { controller, onChange } = setup({ defaultValue: '123' });
      controller.clear();
      expect(controller.getSnapshot().value).toBe('');
      expect(controller.getSnapshot().selection).toEqual(caret(0));
      expect(onChange).toHaveBeenCalledWith('');
      controller.clear();
      expect(onChange).toHaveBeenCalledOnce();
    });
  });

  describe('selection and focus', () => {
    it('clamps and orders selections and marks active slots only while focused', () => {
      const { controller, listener } = setup({ defaultValue: '1234' });
      controller.setSelection({ start: 9, end: 1 });
      expect(controller.getSnapshot().selection).toEqual({ start: 1, end: 4 });
      expect(controller.getSnapshot().slots.some((slot) => slot.isActive)).toBe(false);
      controller.setFocused(true);
      expect(controller.getSnapshot().slots.filter((slot) => slot.isActive)).toHaveLength(3);
      controller.setFocused(true);
      expect(listener).toHaveBeenCalledTimes(2);
      controller.setFocused(false);
      expect(controller.getSnapshot().isFocused).toBe(false);
    });

    it('rejects a non-boolean focus flag and leaves the state untouched', () => {
      const { controller, listener } = setup();
      expect(() => controller.setFocused('yes' as unknown as boolean)).toThrow(
        new TypeError('setFocused: "isFocused" must be a boolean, received "yes"'),
      );
      expect(() => controller.setFocused(1 as unknown as boolean)).toThrow(TypeError);
      expect(controller.getSnapshot().isFocused).toBe(false);
      expect(listener).not.toHaveBeenCalled();
    });
  });

  describe('snapshot identity', () => {
    it('keeps the same snapshot while nothing changes', () => {
      const { controller } = setup({ defaultValue: '12' });
      const first = controller.getSnapshot();
      controller.setSelection(caret(2));
      controller.update({ length: 6, value: undefined });
      controller.update({ onChange: () => {} });
      expect(controller.getSnapshot()).toBe(first);
    });

    it('reuses unchanged slots and the selection object', () => {
      const { controller } = setup({ defaultValue: '12' });
      controller.setFocused(true);
      const before = controller.getSnapshot();
      controller.input('123', caret(3));
      const after = controller.getSnapshot();
      expect(after).not.toBe(before);
      expect(after.slots[0]).toBe(before.slots[0]);
      expect(after.slots[5]).toBe(before.slots[5]);
      expect(after.slots[2]).not.toBe(before.slots[2]);
      controller.setFocused(false);
      controller.setFocused(true);
      expect(controller.getSnapshot().selection).toBe(after.selection);
      expect(controller.getSnapshot().slots).not.toBe(after.slots);
    });

    it('works with an unbound getSnapshot and subscribe (useSyncExternalStore)', () => {
      const { controller } = setup();
      const { getSnapshot, subscribe } = controller;
      const seen: OtpSnapshot[] = [];
      subscribe(() => seen.push(getSnapshot()));
      controller.input('1');
      expect(seen[0]?.value).toBe('1');
    });
  });

  describe('subscribe', () => {
    it('returns an idempotent unsubscribe that only removes its own subscription', () => {
      const controller = createOtpController({ length: 4 });
      const listener = mock();
      const first = controller.subscribe(listener);
      controller.subscribe(listener);
      first();
      first();
      controller.input('1');
      expect(listener).toHaveBeenCalledOnce();
    });

    it('does not call a listener removed by an earlier listener in the same round', () => {
      const controller = createOtpController({ length: 4 });
      const late = mock();
      let removeLate = (): void => {};
      controller.subscribe(() => removeLate());
      removeLate = controller.subscribe(late);
      controller.input('1');
      expect(late).not.toHaveBeenCalled();
    });
  });

  describe('update', () => {
    it('reconciles a controlled value silently and moves the caret to the end', () => {
      const { controller, onChange, listener } = setup({ value: '' });
      controller.setFocused(true);
      listener.mockClear();
      controller.update({ value: '1234' });
      expect(controller.getSnapshot().value).toBe('1234');
      expect(controller.getSnapshot().selection).toEqual(caret(4));
      expect(listener).toHaveBeenCalledOnce();
      expect(onChange).not.toHaveBeenCalled();
    });

    it('reverts an optimistic edit when the parent keeps its value', () => {
      const { controller, onChange } = setup({ value: '12' });
      controller.input('123', caret(3));
      expect(onChange).toHaveBeenCalledWith('123');
      controller.update({ value: '12' });
      expect(controller.getSnapshot().value).toBe('12');
    });

    it('accepts an echoed value without a change', () => {
      const { controller, listener } = setup({ value: '12' });
      controller.input('123', caret(3));
      listener.mockClear();
      controller.update({ value: '123' });
      expect(listener).not.toHaveBeenCalled();
    });

    it('becomes uncontrolled with value: undefined and keeps the current value', () => {
      const { controller } = setup({ value: '12' });
      controller.update({ value: undefined });
      controller.input('123', caret(3));
      controller.update({ onChange: undefined });
      expect(controller.getSnapshot().value).toBe('123');
    });

    it('re-sanitises the value when length or charset change, without callbacks (#162)', () => {
      const { controller, onChange, onComplete } = setup({ defaultValue: '12345', charset: 'any' });
      controller.update({ length: 4 });
      expect(controller.getSnapshot().value).toBe('1234');
      expect(controller.getSnapshot().isComplete).toBe(true);
      expect(controller.getSnapshot().slots).toHaveLength(4);
      controller.update({ charset: 'alphabetic' });
      expect(controller.getSnapshot().value).toBe('');
      expect(onChange).not.toHaveBeenCalled();
      expect(onComplete).not.toHaveBeenCalled();
    });

    it('drops the extra slots when a shorter length leaves the remaining slots unchanged', () => {
      const controller = createOtpController({ length: 6, groups: [2, 2, 2] });
      const before = controller.getSnapshot().slots;
      controller.update({ length: 4, groups: [2, 2] });
      const { slots } = controller.getSnapshot();
      expect(slots.map((slot) => slot.index)).toEqual([0, 1, 2, 3]);
      expect(slots.every((slot, index) => slot === before[index])).toBe(true);
    });

    it('restores defaults for keys set to undefined', () => {
      const { controller } = setup({ casing: 'upper', charset: 'alphabetic' });
      controller.update({ casing: undefined, charset: undefined });
      expect(controller.getSnapshot().options).toEqual({
        length: 6,
        charset: 'numeric',
        casing: 'preserve',
        groups: [6],
      });
    });

    it('keeps the options object for equal options, including fresh RegExp and groups literals', () => {
      const { controller, listener } = setup({ charset: /[0-9a-f]/i, groups: [3, 3] });
      const options = controller.getSnapshot().options;
      for (let render = 0; render < 3; render++) {
        controller.update({ length: 6, charset: /[0-9a-f]/i, groups: [3, 3], value: undefined });
      }
      expect(controller.getSnapshot().options).toBe(options);
      expect(listener).not.toHaveBeenCalled();
    });

    it('updates groups without touching the value', () => {
      const { controller } = setup({ defaultValue: '12' });
      controller.update({ groups: [2, 4] });
      expect(controller.getSnapshot().slots.map((slot) => slot.groupIndex)).toEqual([
        0, 0, 1, 1, 1, 1,
      ]);
      expect(controller.getSnapshot().value).toBe('12');
    });

    it('uses the latest callbacks', () => {
      const { controller, onChange } = setup();
      const next = mock();
      controller.update({ onChange: next });
      controller.input('1');
      expect(onChange).not.toHaveBeenCalled();
      expect(next).toHaveBeenCalledWith('1');
    });

    it('throws for invalid options and leaves the state untouched', () => {
      const { controller } = setup({ defaultValue: '12' });
      const before = controller.getSnapshot();
      expect(() => controller.update({ length: 99 })).toThrow(
        'update: "length" must be an integer from 1 to 32, received 99',
      );
      expect(() => controller.update({ value: 7 as unknown as string })).toThrow(
        'update: "value" must be a string, received 7',
      );
      expect(controller.getSnapshot()).toBe(before);
      controller.input('123', caret(3));
      expect(controller.getSnapshot().options.length).toBe(6);
    });
  });

  describe('controlled onComplete (C:S3-4)', () => {
    it('C:S3-4: waits for the parent to confirm the complete value through update', () => {
      const { controller, onChange, onComplete } = setup({ value: '12345' });
      controller.input('123456', caret(6));
      expect(onChange).toHaveBeenCalledWith('123456');
      expect(onComplete).not.toHaveBeenCalled();
      controller.update({ onChange });
      expect(onComplete).not.toHaveBeenCalled();
      controller.update({ value: '123456' });
      expect(onComplete).toHaveBeenCalledTimes(1);
      expect(onComplete).toHaveBeenCalledWith('123456');
      controller.update({ value: '123456' });
      expect(onComplete).toHaveBeenCalledOnce();
    });

    it('C:S3-4: survives stale reports of the previous value until the parent confirms (stale re-render)', () => {
      const { controller, onComplete, listener } = setup({ length: 4, value: '' });
      controller.input('1234', caret(4));
      listener.mockClear();
      controller.update({ value: '' });
      controller.update({ value: '' });
      expect(controller.getSnapshot().value).toBe('');
      expect(listener).toHaveBeenCalledOnce();
      expect(onComplete).not.toHaveBeenCalled();
      controller.update({ value: '1234' });
      expect(onComplete).toHaveBeenCalledTimes(1);
      expect(onComplete).toHaveBeenCalledWith('1234');
      expect(controller.getSnapshot().value).toBe('1234');
      controller.update({ value: '1234' });
      expect(onComplete).toHaveBeenCalledOnce();
    });

    it('C:S3-4: a synchronous reject still reverts the cells', () => {
      const { controller, onChange, onComplete } = setup({ length: 4, value: '123' });
      controller.input('1239', caret(4));
      expect(onChange).toHaveBeenCalledWith('1239');
      controller.update({ value: '123' });
      expect(controller.getSnapshot().value).toBe('123');
      expect(onComplete).not.toHaveBeenCalled();
    });

    it('C:S3-4: is dropped by an incomplete report and never revived by a later confirming one', () => {
      const shortened = setup({ length: 4, value: '123' });
      shortened.controller.input('1239', caret(4));
      shortened.controller.update({ value: '12' });
      shortened.controller.update({ value: '1239' });
      expect(shortened.onComplete).not.toHaveBeenCalled();
      const rejected = setup({ length: 4, value: '' });
      rejected.controller.input('1234', caret(4));
      rejected.controller.update({ value: '' });
      rejected.controller.update({ value: '1' });
      rejected.controller.update({ value: '1234' });
      expect(rejected.onComplete).not.toHaveBeenCalled();
    });

    it('C:S3-4: a pending completion of a rejected edit fires late if the parent sets that value (known edge)', () => {
      const { controller, onComplete } = setup({ length: 4, value: '' });
      controller.input('1234', caret(4));
      controller.update({ value: '' });
      controller.update({ value: '1234' });
      expect(onComplete).toHaveBeenCalledTimes(1);
      expect(onComplete).toHaveBeenCalledWith('1234');
      const edited = setup({ length: 4, value: '' });
      edited.controller.input('1234', caret(4));
      edited.controller.update({ value: '' });
      edited.controller.input('1', caret(1));
      edited.controller.update({ value: '1' });
      edited.controller.update({ value: '1234' });
      expect(edited.onComplete).not.toHaveBeenCalled();
    });

    it('C:S3-4: is dropped by a later change and by switching to uncontrolled', () => {
      const edited = setup({ value: '12345' });
      edited.controller.input('123456', caret(6));
      edited.controller.input('12345', caret(5));
      edited.controller.update({ value: '123456' });
      expect(edited.onComplete).not.toHaveBeenCalled();
      const silenced = setup({ value: '12345' });
      silenced.controller.input('123456', caret(6));
      silenced.controller.setValue('654321', { silent: true });
      silenced.controller.update({ value: '654321' });
      expect(silenced.onComplete).not.toHaveBeenCalled();
      const released = setup({ value: '12345' });
      released.controller.input('123456', caret(6));
      released.controller.update({ value: undefined });
      expect(released.controller.getSnapshot().value).toBe('123456');
      expect(released.onComplete).not.toHaveBeenCalled();
    });

    it('C:S3-4: covers non-silent setValue and uses the latest onComplete, after subscribers', () => {
      const order: string[] = [];
      const { controller, onComplete } = setup({ value: '' });
      controller.subscribe(() => order.push('notify'));
      controller.setValue('<#> 482193 FA+9qCX9VSu');
      const latest = mock<(value: string) => void>((value) => order.push(`complete:${value}`));
      controller.update({ value: '482193', onComplete: latest });
      expect(onComplete).not.toHaveBeenCalled();
      expect(order).toEqual(['notify', 'complete:482193']);
      const quiet = setup({ value: '', onComplete: undefined });
      quiet.controller.input('123456');
      expect(() => quiet.controller.update({ value: '123456' })).not.toThrow();
    });

    it('C:S3-4: leaves uncontrolled controllers unchanged (G6)', () => {
      const { controller, onComplete } = setup();
      controller.input('123456');
      expect(onComplete).toHaveBeenCalledTimes(1);
      expect(onComplete).toHaveBeenCalledWith('123456');
    });
  });

  describe('controlled parents that normalise the value (device-android finding 2)', () => {
    /** A controlled field whose parent stores `transform(value)` and reports it after render. */
    const normalising = (transform: (value: string) => string, length = 6) => {
      const order: string[] = [];
      let parent = '';
      const onComplete = mock<(value: string) => void>((value) => order.push(`complete:${value}`));
      const controller = createOtpController({
        length,
        charset: 'alphanumeric',
        value: parent,
        onChange: (value) => {
          parent = transform(value);
        },
        onComplete,
      });
      controller.subscribe(() => order.push(`notify:${controller.getSnapshot().value}`));
      const render = () => controller.update({ value: parent });
      return { controller, onComplete, order, render };
    };

    it('device-android finding 2: an upper-casing parent gets onComplete once, with its value', () => {
      const { controller, onComplete, order, render } = normalising((value) => value.toUpperCase());
      controller.input('abc123');
      expect(onComplete).not.toHaveBeenCalled();
      render();
      expect(onComplete).toHaveBeenCalledTimes(1);
      expect(onComplete).toHaveBeenCalledWith('ABC123');
      expect(controller.getSnapshot().value).toBe('ABC123');
      expect(order).toEqual(['notify:abc123', 'notify:ABC123', 'complete:ABC123']);
      render();
      expect(onComplete).toHaveBeenCalledOnce();
      controller.input('ABC12', caret(5));
      render();
      controller.input('ABC12d', caret(6));
      render();
      expect(onComplete.mock.calls).toEqual([['ABC123'], ['ABC12D']]);
    });

    it('device-android finding 2: a parent that strips spaces or maps characters gets its complete value', () => {
      const spaced = normalising((value) => `${value.slice(0, 3)} ${value.slice(3)}`.trim());
      spaced.controller.input('123456');
      spaced.render();
      expect(spaced.onComplete).toHaveBeenCalledTimes(1);
      expect(spaced.onComplete).toHaveBeenCalledWith('123456');
      const mapped = normalising((value) => value.replace(/O/g, '0'));
      mapped.controller.input('ABCO12');
      mapped.render();
      expect(mapped.onComplete).toHaveBeenCalledTimes(1);
      expect(mapped.onComplete).toHaveBeenCalledWith('ABC012');
      expect(mapped.controller.getSnapshot().value).toBe('ABC012');
    });

    it('device-android finding 2: a revert to the value before the edit does not fire', () => {
      const { controller, onComplete } = setup({ value: '' });
      controller.setValue('123456', { silent: true });
      controller.input('123457', caret(6));
      controller.update({ value: '123456' });
      expect(controller.getSnapshot().value).toBe('123456');
      controller.update({ value: '123457' });
      expect(onComplete).not.toHaveBeenCalled();
    });

    it('device-android finding 2: an incomplete report does not fire', () => {
      const { controller, onComplete } = normalising((value) => value.toUpperCase().slice(0, 5));
      controller.input('abc123');
      controller.update({ value: 'ABC12' });
      controller.update({ value: 'ABC123' });
      expect(onComplete).not.toHaveBeenCalled();
    });

    it('device-android finding 2: a newer edit between the completion and the report does not fire', () => {
      const shortened = normalising((value) => value.toUpperCase());
      shortened.controller.input('abc123');
      shortened.controller.input('abc12', caret(5));
      shortened.controller.update({ value: 'ABC123' });
      expect(shortened.onComplete).not.toHaveBeenCalled();
      const replaced = normalising((value) => value.toUpperCase());
      replaced.controller.input('abc123');
      replaced.controller.input('abc124', caret(6));
      replaced.controller.update({ value: 'ABC123' });
      replaced.controller.update({ value: 'ABC124' });
      expect(replaced.onComplete).not.toHaveBeenCalled();
      expect(replaced.controller.getSnapshot().value).toBe('ABC124');
    });

    it('device-android finding 2: stale repeated reports keep the completion pending', () => {
      const { controller, onComplete, render } = normalising((value) => value.toUpperCase());
      controller.input('abc123');
      controller.update({ value: '' });
      controller.update({ value: '' });
      expect(controller.getSnapshot().value).toBe('');
      render();
      expect(onComplete).toHaveBeenCalledTimes(1);
      expect(onComplete).toHaveBeenCalledWith('ABC123');
      const silenced = setup({ length: 4, charset: 'alphanumeric', value: 'ABCD' });
      silenced.controller.setValue('ABC', { silent: true });
      silenced.controller.input('ABCE', caret(4));
      silenced.controller.update({ value: 'ABCD' });
      expect(silenced.onComplete).not.toHaveBeenCalled();
      const moved = setup({ value: '' });
      moved.controller.update({ value: '12' });
      moved.controller.input('123456', caret(6));
      moved.controller.update({ value: '12' });
      moved.controller.update({ value: '123456' });
      expect(moved.onComplete).toHaveBeenCalledTimes(1);
      expect(moved.onComplete).toHaveBeenCalledWith('123456');
      const back = setup({ value: '123456' });
      back.controller.input('123457', caret(6));
      back.controller.input('123456', caret(6));
      back.controller.update({ value: '123456' });
      back.controller.update({ value: '123456' });
      expect(back.onComplete).toHaveBeenCalledTimes(1);
      expect(back.onComplete).toHaveBeenCalledWith('123456');
    });

    it('device-android finding 2: never fires for a report without a pending completion', () => {
      const { controller, onComplete } = setup({ value: '' });
      controller.update({ value: '123456' });
      controller.input('12345', caret(5));
      controller.update({ value: '654321' });
      expect(onComplete).not.toHaveBeenCalled();
    });

    it('device-android finding 2: an async parent (unsupported) fires late only without an edit in between', () => {
      const late = normalising((value) => value.toUpperCase());
      late.controller.input('abc123');
      late.controller.update({ value: '' });
      late.render();
      expect(late.onComplete).toHaveBeenCalledTimes(1);
      expect(late.onComplete).toHaveBeenCalledWith('ABC123');
      const typedOver = normalising((value) => value.toUpperCase());
      typedOver.controller.input('abc123');
      typedOver.controller.update({ value: '' });
      typedOver.controller.input('x', caret(1));
      typedOver.controller.update({ value: 'ABC123' });
      expect(typedOver.onComplete).not.toHaveBeenCalled();
      expect(typedOver.controller.getSnapshot().value).toBe('ABC123');
    });
  });

  describe('controlled parents that normalise the value, with several edits before a render', () => {
    /**
     * A controlled field whose parent stores `transform(value)` from `onChange` while it accepts
     * (otherwise it keeps its state), and the two renders an adapter can run after an edit:
     * `renderInput` re-renders the input alone, which reports the last rendered value again, and
     * `renderParent` commits the parent's state, which reports it.
     */
    const hosted = (initial = '', transform = (value: string) => value.toUpperCase()) => {
      const onComplete = mock<(value: string) => void>();
      let state = initial;
      let rendered = initial;
      let accepting = true;
      const controller = createOtpController({
        length: 6,
        charset: 'alphanumeric',
        value: initial,
        onChange: (value) => {
          if (accepting) state = transform(value);
        },
        onComplete,
      });
      return {
        controller,
        onComplete,
        accept: (next: boolean) => {
          accepting = next;
        },
        type: (raw: string) => controller.input(raw),
        renderInput: () => controller.update({ value: rendered }),
        renderParent: () => {
          rendered = state;
          controller.update({ value: rendered });
        },
      };
    };
    type Host = ReturnType<typeof hosted>;

    const lower = ['x', 'xy', 'xyz', 'xyz7', 'xyz78', 'xyz789'];
    /** The raw edits of a burst whose first renders already upper-cased the start of the text. */
    const mixed = ['x', 'xy', 'XYz', 'XYz7', 'XYz78', 'XYz789'];
    const orders: [string, (host: Host, raws: string[]) => void][] = [
      [
        'the parent renders after every key',
        (host, raws) => {
          for (const raw of raws) {
            host.type(raw);
            host.renderParent();
          }
        },
      ],
      [
        'the parent renders once, after the last key',
        (host, raws) => {
          for (const raw of raws) host.type(raw);
          host.renderParent();
        },
      ],
      [
        'the input re-renders after every key and the parent only after the last',
        (host, raws) => {
          for (const raw of raws) {
            host.type(raw);
            host.renderInput();
          }
          host.renderParent();
        },
      ],
      [
        'the parent renders mid-burst, after the third key',
        (host, raws) => {
          for (const raw of raws.slice(0, 3)) host.type(raw);
          host.renderParent();
          for (const raw of raws.slice(3)) host.type(raw);
          host.renderParent();
        },
      ],
      [
        'the parent renders after the fifth key and the input after the sixth',
        (host, raws) => {
          for (const raw of raws.slice(0, 5)) host.type(raw);
          host.renderParent();
          host.type(raws[5] ?? '');
          host.renderInput();
          host.renderParent();
        },
      ],
    ];

    for (const [raws, label] of [
      [lower, 'lower-case'],
      [mixed, 'partly upper-cased'],
    ] as const) {
      for (const [order, run] of orders) {
        it(`an upper-casing parent gets onComplete once for a ${label} burst when ${order}`, () => {
          const host = hosted();
          run(host, [...raws]);
          host.renderInput();
          host.renderParent();
          expect(host.controller.getSnapshot().value).toBe('XYZ789');
          expect(host.onComplete.mock.calls).toEqual([['XYZ789']]);
        });
      }
    }

    it('an upper-casing parent gets onComplete after the user edited a complete code again', () => {
      const host = hosted();
      host.type('abc123');
      host.renderParent();
      host.type('abc12');
      host.type('abc12d');
      host.renderParent();
      expect(host.onComplete.mock.calls).toEqual([['ABC123'], ['ABC12D']]);
    });

    it('a rejected edit does not keep the next accepted code from firing', () => {
      for (const rerender of ['renderInput', 'renderParent'] as const) {
        const host = hosted();
        host.accept(false);
        host.type('a');
        host[rerender]();
        expect(host.controller.getSnapshot().value).toBe('');
        host.accept(true);
        host.type('abc123');
        host.renderParent();
        expect(host.controller.getSnapshot().value).toBe('ABC123');
        expect(host.onComplete.mock.calls).toEqual([['ABC123']]);
        host.renderInput();
        expect(host.onComplete).toHaveBeenCalledOnce();
      }
    });

    it('several rejected edits do not keep the next accepted code from firing', () => {
      const host = hosted();
      host.accept(false);
      for (const raw of ['a', 'ab', 'abc']) {
        host.type(raw);
        host.renderInput();
      }
      host.type('x');
      host.type('');
      host.renderInput();
      host.accept(true);
      host.type('abc123');
      host.renderParent();
      expect(host.onComplete.mock.calls).toEqual([['ABC123']]);
    });

    it('keys typed after a rejected edit still fire when the parent renders after every key', () => {
      const host = hosted();
      host.accept(false);
      host.type('a');
      host.renderInput();
      host.accept(true);
      for (const raw of ['a', 'ab', 'abc', 'abc1', 'abc12', 'abc123']) {
        host.type(raw);
        host.renderParent();
      }
      expect(host.onComplete.mock.calls).toEqual([['ABC123']]);
    });

    it('a parent that never accepts gets no onComplete, whatever the order of the renders', () => {
      const start = hosted('ABC123');
      start.accept(false);
      start.type('ABC12');
      start.type('ABC12X');
      start.renderParent();
      start.renderInput();
      expect(start.controller.getSnapshot().value).toBe('ABC123');
      const reverted = hosted('ABC123');
      reverted.accept(false);
      reverted.type('ABC12');
      reverted.renderInput();
      reverted.type('ABC12X');
      reverted.renderInput();
      reverted.renderParent();
      expect(reverted.controller.getSnapshot().value).toBe('ABC123');
      const empty = hosted();
      empty.accept(false);
      empty.type('abc123');
      empty.renderInput();
      empty.renderParent();
      expect(empty.controller.getSnapshot().value).toBe('');
      expect(start.onComplete).not.toHaveBeenCalled();
      expect(reverted.onComplete).not.toHaveBeenCalled();
      expect(empty.onComplete).not.toHaveBeenCalled();
    });

    it('a parent that filters the code below its length gets no onComplete from a burst', () => {
      const host = hosted('', (value) => value.toUpperCase().slice(0, 5));
      for (const raw of lower) host.type(raw);
      host.renderParent();
      host.renderInput();
      expect(host.controller.getSnapshot().value).toBe('XYZ78');
      expect(host.onComplete).not.toHaveBeenCalled();
    });

    it('a parent that accepted the first edit and rejects the completing one gets no onComplete', () => {
      const host = hosted('ABC123');
      host.type('ABC12');
      host.accept(false);
      host.type('ABC12X');
      host.renderParent();
      expect(host.controller.getSnapshot().value).toBe('ABC12');
      expect(host.onComplete).not.toHaveBeenCalled();
    });

    it('the answer to an earlier complete edit is not taken for the answer to the latest', () => {
      const adjacent = hosted();
      adjacent.type('abc123');
      adjacent.accept(false);
      adjacent.type('abc124');
      adjacent.renderParent();
      expect(adjacent.controller.getSnapshot().value).toBe('ABC123');
      expect(adjacent.onComplete).not.toHaveBeenCalled();
      const separated = hosted();
      separated.type('abc123');
      separated.accept(false);
      separated.type('abc12');
      separated.type('abc12x');
      separated.renderParent();
      expect(separated.controller.getSnapshot().value).toBe('ABC123');
      expect(separated.onComplete).not.toHaveBeenCalled();
    });

    it('after two complete edits before a render, only an exact report confirms', () => {
      const unrendered = hosted();
      unrendered.type('abc123');
      unrendered.type('abc124');
      unrendered.renderParent();
      expect(unrendered.onComplete).not.toHaveBeenCalled();
      const reverted = hosted();
      reverted.accept(false);
      reverted.type('abc123');
      reverted.renderInput();
      reverted.accept(true);
      reverted.type('abc124');
      reverted.renderParent();
      expect(reverted.controller.getSnapshot().value).toBe('ABC124');
      expect(reverted.onComplete).not.toHaveBeenCalled();
      const plain = hosted('', (value) => value);
      plain.type('123456');
      plain.type('123457');
      plain.renderParent();
      expect(plain.onComplete.mock.calls).toEqual([['123457']]);
    });

    it('after three complete edits before a render, only an exact report confirms', () => {
      const host = hosted();
      host.type('abc123');
      host.type('abc124');
      host.accept(false);
      host.type('abc125');
      host.renderParent();
      expect(host.controller.getSnapshot().value).toBe('ABC124');
      expect(host.onComplete).not.toHaveBeenCalled();
    });

    it('an exact confirmation that repeats the previous report ends the unanswered edits', () => {
      const host = hosted('ABC123');
      host.type('ABC124');
      host.type('ABC123');
      host.renderParent();
      expect(host.onComplete.mock.calls).toEqual([['ABC123']]);
      host.type('abc12');
      host.type('abc12x');
      host.renderParent();
      expect(host.onComplete.mock.calls).toEqual([['ABC123'], ['ABC12X']]);
    });

    it('a complete edit that follows an answered one is confirmed again', () => {
      const host = hosted();
      host.type('abc123');
      host.type('abc124');
      host.renderParent();
      host.type('abc12');
      host.type('abc12x');
      host.renderParent();
      expect(host.onComplete.mock.calls).toEqual([['ABC12X']]);
    });
  });

  describe('setValue text (C:S3-3)', () => {
    it('C:S3-3 setValue: ignores text without valid characters, such as SMS listener errors', () => {
      const { controller, onChange, onComplete, listener } = setup({ defaultValue: '123' });
      controller.setValue('Timeout Error.');
      controller.setValue('   ');
      controller.setValue('Timeout Error.', { silent: true });
      expect(controller.getSnapshot().value).toBe('123');
      expect(onChange).not.toHaveBeenCalled();
      expect(onComplete).not.toHaveBeenCalled();
      expect(listener).not.toHaveBeenCalled();
    });

    it('C:S3-3 setValue: ignores text that is neither a code nor a bare partial code', () => {
      const { controller, onChange } = setup({ defaultValue: '123' });
      controller.setValue('Error: 15');
      controller.setValue('Your code is 4821. Call 0800 123 456');
      controller.setValue('1234567');
      const letters = setup({ charset: 'alphanumeric' });
      letters.controller.setValue('Your code is xkcdqz');
      expect(controller.getSnapshot().value).toBe('123');
      expect(letters.controller.getSnapshot().value).toBe('');
      expect(onChange).not.toHaveBeenCalled();
    });

    it('C:S3-3 setValue: sets codes, bare partial codes, and clears with an empty string', () => {
      const { controller, onChange, onComplete } = setup();
      controller.setValue('12');
      expect(controller.getSnapshot().value).toBe('12');
      controller.setValue('12-3');
      expect(controller.getSnapshot().value).toBe('123');
      controller.setValue('12 3456');
      expect(controller.getSnapshot().value).toBe('123456');
      controller.setValue('654321654321');
      expect(controller.getSnapshot().value).toBe('654321');
      controller.setValue('');
      expect(controller.getSnapshot().value).toBe('');
      expect(onChange.mock.calls.map(([value]) => value)).toEqual([
        '12',
        '123',
        '123456',
        '654321',
        '',
      ]);
      expect(onComplete.mock.calls).toEqual([['123456'], ['654321']]);
    });

    it('C:S3-3 setValue: controlled value and defaultValue keep sanitise semantics', () => {
      const { controller } = setup({ defaultValue: 'Timeout 12' });
      expect(controller.getSnapshot().value).toBe('12');
      controller.update({ value: 'Error: 15' });
      expect(controller.getSnapshot().value).toBe('15');
    });
  });

  describe('re-entrancy and errors', () => {
    it('delivers changes made inside callbacks after the current ones, in order', () => {
      const calls: string[] = [];
      const controller = createOtpController({
        length: 4,
        onChange: (value) => {
          calls.push(`change:${value}`);
          if (value === '1234') controller.clear();
        },
        onComplete: (value) => calls.push(`complete:${value}`),
      });
      controller.subscribe(() => calls.push(`notify:${controller.getSnapshot().value}`));
      controller.input('1234');
      expect(calls).toEqual(['notify:1234', 'change:1234', 'complete:1234', 'notify:', 'change:']);
      expect(controller.getSnapshot().value).toBe('');
    });

    it('supports setValue from onComplete (clear after submit)', () => {
      const onChange = mock();
      const controller = createOtpController({
        length: 2,
        onChange,
        onComplete: () => controller.setValue('', { silent: true }),
      });
      controller.input('12');
      expect(controller.getSnapshot().value).toBe('');
      expect(onChange).toHaveBeenCalledOnce();
    });

    it('commits state before callbacks and rethrows the first error after delivering the rest', () => {
      const listener = mock();
      const onComplete = mock();
      const controller = createOtpController({
        length: 2,
        onChange: () => {
          throw new Error('onChange failed');
        },
        onComplete,
      });
      controller.subscribe(() => {
        throw new Error('listener failed');
      });
      controller.subscribe(listener);
      expect(() => controller.input('12')).toThrow('listener failed');
      expect(controller.getSnapshot().value).toBe('12');
      expect(listener).toHaveBeenCalledOnce();
      expect(onComplete).toHaveBeenCalledWith('12');
      listener.mockClear();
      expect(() => controller.input('1')).toThrow('listener failed');
      expect(listener).toHaveBeenCalledOnce();
    });
  });

  describe('destroy', () => {
    it('makes every later call a no-op and keeps the last snapshot readable', () => {
      const { controller, onChange, listener } = setup({ defaultValue: '12' });
      const last = controller.getSnapshot();
      controller.destroy();
      controller.input('123');
      controller.setValue('9');
      controller.clear();
      controller.setSelection(caret(0));
      controller.setFocused(true);
      controller.update({ value: '5' });
      const late = mock();
      controller.subscribe(late)();
      controller.destroy();
      expect(controller.getSnapshot()).toBe(last);
      expect(onChange).not.toHaveBeenCalled();
      expect(listener).not.toHaveBeenCalled();
      expect(late).not.toHaveBeenCalled();
    });

    it('drops callbacks still pending when destroyed from a listener', () => {
      const onChange = mock();
      const controller = createOtpController({ length: 4, onChange });
      controller.subscribe(() => controller.destroy());
      controller.input('1');
      expect(controller.getSnapshot().value).toBe('1');
      expect(onChange).not.toHaveBeenCalled();
    });
  });
});
