// Core-level guards for reported problems that are fixed in the controller: each test names the
// behaviour it protects, so a later change cannot bring the problem back unnoticed.
import { describe, expect, it, mock } from 'bun:test';
import { createOtpController, type OtpControllerOptions } from './index';

const caret = (offset: number) => ({ start: offset, end: offset });

const controlled = (initial: string, options: Partial<OtpControllerOptions> = {}) => {
  let parent = initial;
  const onComplete = mock<(value: string) => void>();
  const onChange = mock<(value: string) => void>((value) => {
    parent = value;
  });
  const controller = createOtpController({
    length: 6,
    value: initial,
    onChange,
    onComplete,
    ...options,
  });
  /** What an adapter does after every render: report the parent's value. */
  const render = () => controller.update({ value: parent });
  const setParent = (value: string) => {
    parent = value;
    render();
  };
  return { controller, onChange, onComplete, render, setParent };
};

describe('issue regressions (core)', () => {
  it('#297: deleting a middle digit shifts the tail and a controlled echo causes no loop', () => {
    const { controller, onChange, render } = controlled('123456');
    controller.setSelection(caret(3));
    controller.input('12456', caret(2));
    render();
    render();
    expect(controller.getSnapshot().value).toBe('12456');
    expect(onChange).toHaveBeenCalledOnce();
  });

  it('#302 #255: a whole code pasted from a middle cell replaces the value from index 0', () => {
    const { controller, onComplete, render } = controlled('12');
    controller.setSelection(caret(1));
    controller.input('16543212', caret(7));
    render();
    expect(controller.getSnapshot().value).toBe('654321');
    expect(onComplete).toHaveBeenCalledWith('654321');
  });

  it('#310: the charset applies on every path (typing, paste, setValue, controlled value)', () => {
    const { controller, setParent } = controlled('');
    controller.input('a', caret(1));
    controller.input('1b2', caret(3));
    expect(controller.getSnapshot().value).toBe('12');
    controller.setValue('x9y');
    expect(controller.getSnapshot().value).toBe('12');
    controller.setValue('9');
    expect(controller.getSnapshot().value).toBe('9');
    setParent('ab34');
    expect(controller.getSnapshot().value).toBe('34');
  });

  it('#300 #320: onComplete fires once with a controlled parent echoing the value', () => {
    const { controller, onComplete, render } = controlled('12345');
    controller.input('123456', caret(6));
    render();
    render();
    expect(onComplete).toHaveBeenCalledOnce();
  });

  it('scenario 14: a controlled reset is silent and the next complete code fires onComplete', () => {
    const { controller, onChange, onComplete, render, setParent } = controlled('');
    controller.input('123456');
    render();
    setParent('');
    expect(controller.getSnapshot().value).toBe('');
    expect(onChange).toHaveBeenCalledOnce();
    controller.input('123456');
    render();
    expect(onComplete).toHaveBeenCalledTimes(2);
  });

  it('#276 G4: setValue with an SMS body fires onChange and onComplete', () => {
    const { controller, onChange, onComplete, render } = controlled('');
    controller.setValue('<#> Your code is 482193\nFA+9qCX9VSu');
    render();
    expect(controller.getSnapshot().value).toBe('482193');
    expect(onChange).toHaveBeenCalledWith('482193');
    expect(onComplete).toHaveBeenCalledWith('482193');
  });

  it('#268 G1: an autofilled code arriving as one change fills every cell once', () => {
    const { controller, onChange, onComplete, render } = controlled('');
    controller.input('123456');
    render();
    expect(controller.getSnapshot().slots.every((slot) => slot.isFilled)).toBe(true);
    expect(onChange).toHaveBeenCalledOnce();
    expect(onComplete).toHaveBeenCalledOnce();
  });

  it('#265: typing into the second position is a normal keystroke', () => {
    const { controller } = controlled('1');
    controller.input('12', caret(2));
    expect(controller.getSnapshot().value).toBe('12');
    expect(controller.getSnapshot().selection).toEqual(caret(2));
  });

  it('scenario 30 #162: changing length truncates silently; two controllers stay independent', () => {
    const four = controlled('1234', { length: 4 });
    const six = controlled('123456');
    six.controller.update({ length: 4 });
    expect(six.controller.getSnapshot().value).toBe('1234');
    expect(six.onComplete).not.toHaveBeenCalled();
    four.controller.input('123', caret(3));
    expect(six.controller.getSnapshot().value).toBe('1234');
    expect(() => six.controller.update({ length: 40 })).toThrow(RangeError);
  });

  it('README: the controller example behaves as documented', () => {
    const onComplete = mock();
    const otp = createOtpController({ length: 6, groups: [3, 3], onComplete });
    otp.input('Your code is 123-456.');
    expect(otp.getSnapshot().value).toBe('123456');
    expect(otp.getSnapshot().slots[3]?.groupIndex).toBe(1);
    expect(onComplete).toHaveBeenCalledWith('123456');
    otp.setValue('<#> 654321 FA+9qCX9VSu');
    expect(otp.getSnapshot().value).toBe('654321');
  });
});
