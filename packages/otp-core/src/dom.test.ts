import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';
import { attachOtpInput } from './dom';
import { createOtpController, type OtpControllerOptions } from './index';

const disposers: (() => void)[] = [];

afterEach(() => {
  for (const dispose of disposers.splice(0)) dispose();
  document.body.replaceChildren();
});

const setup = (
  options: Partial<OtpControllerOptions> = {},
  attach: Parameters<typeof attachOtpInput>[2] = {},
) => {
  const onChange = mock<(value: string) => void>();
  const onComplete = mock<(value: string) => void>();
  const controller = createOtpController({ length: 6, onChange, onComplete, ...options });
  const input = document.createElement('input');
  document.body.append(input);
  const dispose = attachOtpInput(input, controller, attach);
  disposers.push(dispose);
  return { controller, input, dispose, onChange, onComplete };
};

/** What a browser does for a keystroke: beforeinput, edit the text at the selection, input. */
const type = (input: HTMLInputElement, text: string): void => {
  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? start;
  input.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data: text }));
  input.value = input.value.slice(0, start) + text + input.value.slice(end);
  input.setSelectionRange(start + text.length, start + text.length);
  input.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: text }));
};

const backspace = (input: HTMLInputElement): void => {
  const start = input.selectionStart ?? 0;
  const end = input.selectionEnd ?? start;
  const from = start === end ? Math.max(start - 1, 0) : start;
  input.value = input.value.slice(0, from) + input.value.slice(end);
  input.setSelectionRange(from, from);
  input.dispatchEvent(new InputEvent('input', { inputType: 'deleteContentBackward' }));
};

const paste = (input: HTMLInputElement, text: string): ClipboardEvent => {
  const clipboardData = new DataTransfer();
  clipboardData.setData('text/plain', text);
  const event = new ClipboardEvent('paste', { clipboardData, cancelable: true, bubbles: true });
  input.dispatchEvent(event);
  return event;
};

/** Browser autofill: the whole text is replaced without a keystroke. */
const autofill = (input: HTMLInputElement, text: string): void => {
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
};

const selection = (input: HTMLInputElement) => [input.selectionStart, input.selectionEnd];

/** Waits for the task in which the binder applies a form reset. */
const nextTask = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** An input inside a `<form>`, as in markup: `defaultValue` is its `value` attribute. */
const setupInForm = (defaultValue = '') => {
  const onChange = mock<(value: string) => void>();
  const onComplete = mock<(value: string) => void>();
  const controller = createOtpController({ length: 6, onChange, onComplete });
  const form = document.createElement('form');
  const input = document.createElement('input');
  input.defaultValue = defaultValue;
  form.append(input);
  document.body.append(form);
  const dispose = attachOtpInput(input, controller);
  disposers.push(dispose);
  return { controller, input, form, dispose, onChange, onComplete };
};

describe('attachOtpInput', () => {
  describe('attributes', () => {
    it('sets one-time-code attributes and removes maxlength (G1)', () => {
      const input = document.createElement('input');
      input.maxLength = 6;
      document.body.append(input);
      const dispose = attachOtpInput(input, createOtpController({ length: 6 }), { name: 'code' });
      expect(input.getAttribute('autocomplete')).toBe('one-time-code');
      expect(input.getAttribute('inputmode')).toBe('numeric');
      expect(input.getAttribute('pattern')).toBe('[0-9]{6}');
      expect(input.hasAttribute('maxlength')).toBe(false);
      expect(input.getAttribute('spellcheck')).toBe('false');
      expect(input.getAttribute('autocorrect')).toBe('off');
      expect(input.getAttribute('autocapitalize')).toBe('off');
      expect(input.getAttribute('enterkeyhint')).toBe('done');
      expect(input.getAttribute('name')).toBe('code');
      dispose();
      expect(input.getAttribute('maxlength')).toBe('6');
      expect(input.hasAttribute('autocomplete')).toBe(false);
      expect(input.hasAttribute('name')).toBe(false);
    });

    it('derives inputmode, pattern and autocapitalize from the options', () => {
      const { input } = setup({ charset: 'alphanumeric', casing: 'upper', length: 4 });
      expect(input.getAttribute('inputmode')).toBe('text');
      expect(input.getAttribute('pattern')).toBe('[0-9A-Za-z]{4}');
      expect(input.getAttribute('autocapitalize')).toBe('characters');
      const any = setup({ charset: 'any' }).input;
      expect(any.hasAttribute('pattern')).toBe(false);
      const custom = setup({ charset: /[a-f]/ }).input;
      expect(custom.hasAttribute('pattern')).toBe(false);
      expect(setup({ charset: 'alphabetic' }).input.getAttribute('pattern')).toBe('[A-Za-z]{6}');
    });

    it('honours explicit inputMode and autoComplete', () => {
      const { input } = setup({}, { inputMode: 'none', autoComplete: 'off' });
      expect(input.getAttribute('inputmode')).toBe('none');
      expect(input.getAttribute('autocomplete')).toBe('off');
      expect(input.hasAttribute('name')).toBe(false);
    });

    it('follows option changes made through update()', () => {
      const { controller, input } = setup();
      controller.update({ length: 4, charset: 'alphabetic' });
      expect(input.getAttribute('pattern')).toBe('[A-Za-z]{4}');
      expect(input.getAttribute('inputmode')).toBe('text');
    });
  });

  describe('value mirroring', () => {
    it('writes the controller value into the field on attach', () => {
      const input = document.createElement('input');
      input.value = 'stale';
      document.body.append(input);
      disposers.push(attachOtpInput(input, createOtpController({ length: 6, defaultValue: '12' })));
      expect(input.value).toBe('12');
    });

    it('mirrors programmatic and controlled changes', () => {
      const { controller, input } = setup({ value: '' });
      controller.update({ value: '123' });
      expect(input.value).toBe('123');
      controller.setValue('Your code is 654321');
      expect(input.value).toBe('654321');
    });

    it('moves the caret only while focused', () => {
      const { controller, input } = setup();
      input.setSelectionRange(0, 0);
      controller.setValue('12', { silent: true });
      controller.setSelection({ start: 1, end: 1 });
      expect(input.value).toBe('12');
      input.focus();
      controller.setSelection({ start: 1, end: 1 });
      controller.setValue('123', { silent: true });
      expect(selection(input)).toEqual([3, 3]);
    });
  });

  describe('typing and deleting', () => {
    it('types a code and fires the callbacks', () => {
      const { controller, input, onChange, onComplete } = setup();
      input.focus();
      for (const digit of '123456') type(input, digit);
      expect(input.value).toBe('123456');
      expect(controller.getSnapshot().value).toBe('123456');
      expect(onChange).toHaveBeenCalledTimes(6);
      expect(onComplete).toHaveBeenCalledWith('123456');
      expect(controller.getSnapshot().slots[5]?.isActive).toBe(true);
    });

    it('reverts rejected characters in the native field (G7)', () => {
      const { controller, input, onChange } = setup();
      input.focus();
      type(input, '1');
      type(input, '2');
      type(input, '*');
      expect(input.value).toBe('12');
      expect(selection(input)).toEqual([2, 2]);
      expect(controller.getSnapshot().value).toBe('12');
      expect(onChange).toHaveBeenCalledTimes(2);
    });

    it('keeps the caret in place when a rejected character is typed in the middle', () => {
      const { input } = setup({ defaultValue: '1234' });
      input.focus();
      input.setSelectionRange(2, 2);
      input.dispatchEvent(new Event('select'));
      type(input, 'x');
      expect(input.value).toBe('1234');
      expect(selection(input)).toEqual([2, 2]);
    });

    it('ignores characters typed at the end of a full value', () => {
      const { input, onChange } = setup({ defaultValue: '123456' });
      input.focus();
      type(input, '7');
      expect(input.value).toBe('123456');
      expect(onChange).not.toHaveBeenCalled();
    });

    it('overwrites the character after the caret in a full value', () => {
      const { input, onChange, onComplete } = setup({ defaultValue: '123456' });
      input.focus();
      input.setSelectionRange(2, 2);
      type(input, '9');
      expect(input.value).toBe('129456');
      expect(selection(input)).toEqual([3, 3]);
      expect(onChange).toHaveBeenCalledWith('129456');
      expect(onComplete).toHaveBeenCalledWith('129456');
    });

    it('deletes backwards at the end and in the middle', () => {
      const { controller, input } = setup({ defaultValue: '123456' });
      input.focus();
      backspace(input);
      expect(controller.getSnapshot().value).toBe('12345');
      input.setSelectionRange(2, 2);
      backspace(input);
      expect(input.value).toBe('1345');
      expect(selection(input)).toEqual([1, 1]);
    });

    it('normalises full-width digits in the native field', () => {
      const { input } = setup();
      input.focus();
      type(input, '１');
      expect(input.value).toBe('1');
      expect(selection(input)).toEqual([1, 1]);
    });
  });

  describe('paste and autofill', () => {
    it('intercepts paste and routes the clipboard text through the controller (G1)', () => {
      const { controller, input, onChange, onComplete } = setup();
      input.focus();
      const event = paste(input, 'Your code is 123 456.');
      expect(event.defaultPrevented).toBe(true);
      expect(input.value).toBe('123456');
      expect(controller.getSnapshot().value).toBe('123456');
      expect(onChange).toHaveBeenCalledOnce();
      expect(onComplete).toHaveBeenCalledOnce();
      expect(selection(input)).toEqual([6, 6]);
    });

    it('replaces a partial value with a pasted whole code (G2)', () => {
      const { input } = setup({ defaultValue: '1' });
      input.focus();
      input.setSelectionRange(1, 1);
      paste(input, '123456');
      expect(input.value).toBe('123456');
    });

    it('replaces a complete value and a selected range with a pasted code', () => {
      const { input } = setup({ defaultValue: '123456' });
      input.focus();
      paste(input, '654321');
      expect(input.value).toBe('654321');
      input.setSelectionRange(1, 3);
      paste(input, '111111');
      expect(input.value).toBe('111111');
    });

    it('inserts a partial paste at the caret', () => {
      const { input } = setup({ defaultValue: '12' });
      input.focus();
      input.setSelectionRange(2, 2);
      paste(input, '3-4');
      expect(input.value).toBe('1234');
      expect(selection(input)).toEqual([4, 4]);
    });

    it('puts the caret after the pasted text, also between repeated characters', () => {
      const { input, controller } = setup({ defaultValue: '11' });
      input.focus();
      input.setSelectionRange(1, 1);
      paste(input, '1');
      expect(input.value).toBe('111');
      expect(selection(input)).toEqual([2, 2]);
      expect(controller.getSnapshot().selection).toEqual({ start: 2, end: 2 });
    });

    it('leaves an empty clipboard to the browser', () => {
      const { input } = setup();
      expect(paste(input, '').defaultPrevented).toBe(false);
    });

    it('accepts an autofilled code delivered as one input event', () => {
      const { controller, input, onComplete } = setup();
      autofill(input, '123456');
      expect(controller.getSnapshot().value).toBe('123456');
      expect(onComplete).toHaveBeenCalledWith('123456');
    });

    it('resolves autofill inserted after existing digits', () => {
      const { input } = setup({ defaultValue: '12' });
      autofill(input, '12123456');
      expect(input.value).toBe('123456');
    });
  });

  describe('selection and focus', () => {
    it('tracks focus and reads the native caret on focus', () => {
      const { controller, input } = setup({ defaultValue: '1234' });
      input.setSelectionRange(1, 1);
      input.focus();
      expect(controller.getSnapshot().isFocused).toBe(true);
      expect(controller.getSnapshot().selection).toEqual({ start: 1, end: 1 });
      input.blur();
      expect(controller.getSnapshot().isFocused).toBe(false);
    });

    it('reports caret moves from select, keyup, click and selectionchange events', () => {
      const { controller, input } = setup({ defaultValue: '123456' });
      input.focus();
      const moves: [string, Event, number][] = [
        ['select', new Event('select'), 1],
        ['keyup', new KeyboardEvent('keyup', { key: 'ArrowLeft' }), 2],
        ['click', new MouseEvent('click'), 3],
        ['selectionchange', new Event('selectionchange'), 4],
      ];
      for (const [, event, offset] of moves) {
        input.setSelectionRange(offset, offset);
        input.dispatchEvent(event);
        expect(controller.getSnapshot().selection).toEqual({ start: offset, end: offset });
      }
      input.setSelectionRange(2, 5);
      document.dispatchEvent(new Event('selectionchange'));
      expect(controller.getSnapshot().selection).toEqual({ start: 2, end: 5 });
    });

    it('ignores document selection changes while another element is focused', () => {
      const { controller } = setup({ defaultValue: '123456' });
      const setSelection = spyOn(controller, 'setSelection');
      document.dispatchEvent(new Event('selectionchange'));
      expect(setSelection).not.toHaveBeenCalled();
    });

    it('does not report a selection for native text the controller has not seen yet', () => {
      const { controller, input } = setup({ defaultValue: '12' });
      input.focus();
      input.value = '123';
      input.dispatchEvent(new Event('selectionchange'));
      expect(controller.getSnapshot().value).toBe('12');
      expect(input.value).toBe('123');
      input.dispatchEvent(new Event('input'));
      expect(controller.getSnapshot().value).toBe('123');
    });

    it('marks the controller focused when attached to a focused input', () => {
      const input = document.createElement('input');
      document.body.append(input);
      input.focus();
      const controller = createOtpController({ length: 4 });
      disposers.push(attachOtpInput(input, controller));
      expect(controller.getSnapshot().isFocused).toBe(true);
    });

    it('detects focus inside a shadow root', () => {
      const host = document.createElement('div');
      document.body.append(host);
      const input = document.createElement('input');
      host.attachShadow({ mode: 'open' }).append(input);
      const controller = createOtpController({ length: 4, defaultValue: '12' });
      disposers.push(attachOtpInput(input, controller));
      input.focus();
      type(input, '3');
      expect(controller.getSnapshot().value).toBe('123');
      expect(selection(input)).toEqual([3, 3]);
    });
  });

  describe('IME composition', () => {
    it('applies text only when the composition ends and never writes during it', () => {
      const { controller, input, onChange } = setup({ defaultValue: '12' });
      input.focus();
      input.dispatchEvent(new CompositionEvent('compositionstart'));
      input.value = '12３';
      input.setSelectionRange(3, 3);
      input.dispatchEvent(new InputEvent('input', { isComposing: true, data: '３' }));
      controller.setSelection({ start: 0, end: 0 });
      input.dispatchEvent(new Event('select'));
      expect(input.value).toBe('12３');
      expect(controller.getSnapshot().value).toBe('12');
      input.dispatchEvent(new CompositionEvent('compositionend', { data: '３' }));
      expect(input.value).toBe('123');
      expect(controller.getSnapshot().value).toBe('123');
      input.dispatchEvent(new InputEvent('input', { data: '３' }));
      expect(onChange).toHaveBeenCalledOnce();
    });

    it('drops invalid composition leftovers', () => {
      const { input, onChange } = setup({ defaultValue: '12' });
      input.focus();
      input.dispatchEvent(new CompositionEvent('compositionstart'));
      input.value = '12かな';
      input.dispatchEvent(new InputEvent('input', { isComposing: true }));
      input.dispatchEvent(new CompositionEvent('compositionend'));
      expect(input.value).toBe('12');
      expect(onChange).not.toHaveBeenCalled();
    });

    it('skips input events flagged as composing even without compositionstart', () => {
      const { controller, input } = setup();
      input.value = '1';
      input.dispatchEvent(new InputEvent('input', { isComposing: true }));
      expect(controller.getSnapshot().value).toBe('');
    });
  });

  describe('code points at the DOM boundary', () => {
    it('converts UTF-16 offsets for astral characters under charset any', () => {
      const { controller, input } = setup({ length: 4, charset: 'any', defaultValue: '😀a' });
      input.focus();
      input.setSelectionRange(2, 2);
      input.dispatchEvent(new Event('select'));
      expect(controller.getSnapshot().selection).toEqual({ start: 1, end: 1 });
      type(input, '🎉');
      expect(controller.getSnapshot().value).toBe('😀🎉a');
      expect(controller.getSnapshot().selection).toEqual({ start: 2, end: 2 });
      expect(selection(input)).toEqual([4, 4]);
      paste(input, '🙂');
      expect(input.value).toBe('😀🎉🙂a');
      expect(selection(input)).toEqual([6, 6]);
    });
  });

  describe('inputs without a selection API', () => {
    it('works with type="number" fields, which report no selection', () => {
      const input = document.createElement('input');
      input.type = 'number';
      document.body.append(input);
      const controller = createOtpController({ length: 4 });
      disposers.push(attachOtpInput(input, controller));
      input.focus();
      autofill(input, '1234');
      expect(controller.getSnapshot().value).toBe('1234');
      input.dispatchEvent(new Event('select'));
      expect(paste(input, '5678').defaultPrevented).toBe(false);
    });
  });

  describe('form reset (D1)', () => {
    it('applies the reset to the controller and fires onChange', async () => {
      const { controller, input, form, onChange } = setupInForm();
      type(input, '1');
      type(input, '2');
      type(input, '3');
      form.reset();
      form.reset();
      await nextTask();
      expect(input.value).toBe('');
      expect(controller.getSnapshot().value).toBe('');
      expect(onChange).toHaveBeenLastCalledWith('');
      expect(onChange).toHaveBeenCalledTimes(4);
      type(input, '9');
      expect(controller.getSnapshot().value).toBe('9');
    });

    it('applies the value attribute, firing onComplete for a complete default', async () => {
      const { controller, input, form, onChange, onComplete } = setupInForm('123456');
      expect(input.value).toBe('');
      type(input, '9');
      form.reset();
      await nextTask();
      expect(controller.getSnapshot().value).toBe('123456');
      expect(input.value).toBe('123456');
      expect(onChange).toHaveBeenLastCalledWith('123456');
      expect(onComplete).toHaveBeenCalledWith('123456');
    });

    it('extracts and sanitises the reset value and writes it back', async () => {
      const sms = setupInForm('Your code is 654321');
      sms.form.reset();
      await nextTask();
      expect(sms.input.value).toBe('654321');
      const partial = setupInForm('12a');
      type(partial.input, '1');
      type(partial.input, '2');
      partial.form.reset();
      await nextTask();
      expect(partial.input.value).toBe('12');
      expect(partial.onChange).toHaveBeenCalledTimes(2);
      const noise = setupInForm('Call 0800 123 456');
      type(noise.input, '1');
      noise.form.reset();
      await nextTask();
      expect(noise.input.value).toBe('1');
      expect(noise.onComplete).not.toHaveBeenCalled();
    });

    it('works without a form and ignores other forms', async () => {
      const { controller, input, dispose } = setup({ defaultValue: '12' });
      const other = document.createElement('form');
      other.append(document.createElement('input'));
      document.body.append(other);
      other.reset();
      await nextTask();
      expect(input.form).toBeNull();
      expect(controller.getSnapshot().value).toBe('12');
      dispose();
    });

    it('leaves text the controller has not seen alone when another form is reset', async () => {
      const { controller, input } = setup();
      input.value = '12';
      const other = document.createElement('form');
      other.append(document.createElement('input'));
      document.body.append(other);
      other.reset();
      await nextTask();
      expect(controller.getSnapshot().value).toBe('');
    });

    it('follows the form the input is in at reset time, also inside a shadow root', async () => {
      const { controller, input } = setup({ defaultValue: '12' });
      const form = document.createElement('form');
      document.body.append(form);
      form.append(input);
      form.reset();
      await nextTask();
      expect(controller.getSnapshot().value).toBe('');

      const host = document.createElement('div');
      document.body.append(host);
      const shadowForm = document.createElement('form');
      const shadowInput = document.createElement('input');
      shadowInput.defaultValue = '4321';
      shadowForm.append(shadowInput);
      host.attachShadow({ mode: 'open' }).append(shadowForm);
      const shadowController = createOtpController({ length: 4 });
      disposers.push(attachOtpInput(shadowInput, shadowController));
      shadowForm.reset();
      await nextTask();
      expect(shadowController.getSnapshot().value).toBe('4321');
    });

    it('stops following resets after dispose, including one still pending', async () => {
      const { controller, input, form, dispose, onChange } = setupInForm();
      type(input, '1');
      form.reset();
      dispose();
      await nextTask();
      form.reset();
      await nextTask();
      expect(controller.getSnapshot().value).toBe('1');
      expect(onChange).toHaveBeenCalledOnce();
    });
  });

  describe('read-only and disabled inputs (R1)', () => {
    it('leaves paste into a read-only input to the browser', () => {
      const { controller, input, onChange } = setup();
      input.readOnly = true;
      input.focus();
      expect(paste(input, '123456').defaultPrevented).toBe(false);
      expect(controller.getSnapshot().value).toBe('');
      expect(onChange).not.toHaveBeenCalled();
    });

    it('reverts native edits of read-only and disabled inputs to the controller value', () => {
      const { controller, input, onChange } = setup({ defaultValue: '12' });
      input.readOnly = true;
      autofill(input, '123456');
      expect(input.value).toBe('12');
      input.readOnly = false;
      input.disabled = true;
      autofill(input, '99');
      expect(paste(input, '123456').defaultPrevented).toBe(false);
      input.dispatchEvent(new CompositionEvent('compositionstart'));
      input.value = '129';
      input.dispatchEvent(new CompositionEvent('compositionend', { data: '9' }));
      expect(input.value).toBe('12');
      expect(controller.getSnapshot().value).toBe('12');
      expect(onChange).not.toHaveBeenCalled();
    });

    it('checks at event time, so the input becomes editable again', () => {
      const { controller, input } = setup();
      input.disabled = true;
      input.disabled = false;
      input.focus();
      expect(paste(input, '123456').defaultPrevented).toBe(true);
      expect(controller.getSnapshot().value).toBe('123456');
    });

    it('still follows a form reset, which also resets read-only fields natively', async () => {
      const { controller, input, form } = setupInForm('1234');
      input.readOnly = true;
      form.reset();
      await nextTask();
      expect(controller.getSnapshot().value).toBe('1234');
    });
  });

  describe('review fixes', () => {
    it('W:#2: keyboard focus that selects the whole value puts the caret at the end', () => {
      const { controller, input } = setup({ defaultValue: '123' });
      input.setSelectionRange(0, 3);
      input.focus();
      expect(selection(input)).toEqual([3, 3]);
      expect(controller.getSnapshot().selection).toEqual({ start: 3, end: 3 });
      type(input, '4');
      expect(controller.getSnapshot().value).toBe('1234');
    });

    it('W:#2: leaves pointer selections, partial selections and empty values alone', () => {
      const { controller, input } = setup({ defaultValue: '123' });
      input.dispatchEvent(new Event('pointerdown'));
      input.setSelectionRange(0, 3);
      input.focus();
      expect(selection(input)).toEqual([0, 3]);
      input.dispatchEvent(new Event('pointerdown'));
      input.blur();
      input.setSelectionRange(0, 2);
      input.focus();
      expect(controller.getSnapshot().selection).toEqual({ start: 0, end: 2 });
      const empty = setup().input;
      empty.focus();
      expect(selection(empty)).toEqual([0, 0]);
    });

    it('W:#4: applies text typed or autofilled before attaching as user input', () => {
      const onChange = mock<(value: string) => void>();
      const controller = createOtpController({ length: 6, onChange });
      const input = document.createElement('input');
      document.body.append(input);
      input.value = '12';
      disposers.push(attachOtpInput(input, controller));
      expect(controller.getSnapshot().value).toBe('12');
      expect(input.value).toBe('12');
      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onChange).toHaveBeenCalledWith('12');
    });

    it('W:#4: adopts edits of a server-rendered value but never overrides other values', () => {
      const rendered = createOtpController({ length: 6, defaultValue: '12' });
      const hydrated = document.createElement('input');
      hydrated.defaultValue = '12';
      hydrated.value = '1234';
      document.body.append(hydrated);
      disposers.push(attachOtpInput(hydrated, rendered));
      expect(rendered.getSnapshot().value).toBe('1234');

      const other = createOtpController({ length: 6, defaultValue: '99' });
      const typed = document.createElement('input');
      typed.value = '12';
      document.body.append(typed);
      disposers.push(attachOtpInput(typed, other));
      expect(typed.value).toBe('99');

      const blank = createOtpController({ length: 6 });
      const readOnly = document.createElement('input');
      readOnly.readOnly = true;
      readOnly.value = '12';
      document.body.append(readOnly);
      disposers.push(attachOtpInput(readOnly, blank));
      expect(blank.getSnapshot().value).toBe('');
      expect(readOnly.value).toBe('');

      const reused = createOtpController({ length: 6 });
      const field = document.createElement('input');
      document.body.append(field);
      attachOtpInput(field, reused)();
      field.value = '12';
      disposers.push(attachOtpInput(field, reused));
      expect(reused.getSnapshot().value).toBe('');
      expect(field.value).toBe('');
    });

    it('W:#7: cancels keys the charset rejects and native undo and redo', () => {
      const { controller, input } = setup({ defaultValue: '12' });
      const before = (inputType: string, data: string | null) => {
        const event = new InputEvent('beforeinput', { inputType, data, cancelable: true });
        input.dispatchEvent(event);
        return event.defaultPrevented;
      };
      expect(before('insertText', 'x')).toBe(true);
      expect(before('insertReplacementText', 'ab')).toBe(true);
      expect(before('historyUndo', null)).toBe(true);
      expect(before('historyRedo', null)).toBe(true);
      expect(before('insertText', '5')).toBe(false);
      expect(before('insertText', '\uFF13')).toBe(false);
      expect(before('insertReplacementText', null)).toBe(false);
      expect(before('deleteContentBackward', null)).toBe(false);
      expect(controller.getSnapshot().value).toBe('12');
    });

    it('W:#12: applies a value injected with only a change event', () => {
      const { controller, input, onChange } = setup();
      input.value = '123456';
      input.dispatchEvent(new Event('change'));
      expect(controller.getSnapshot().value).toBe('123456');
      input.dispatchEvent(new Event('change'));
      input.dispatchEvent(new CompositionEvent('compositionstart'));
      input.value = '12345678';
      input.dispatchEvent(new Event('change'));
      expect(onChange).toHaveBeenCalledOnce();
    });

    it('W:#13: keeps the code when a number field reports bad input', () => {
      const { controller, input, onChange } = setup({ defaultValue: '123' });
      Object.defineProperty(input, 'validity', { value: { badInput: true } });
      input.value = '';
      input.dispatchEvent(new Event('input'));
      expect(controller.getSnapshot().value).toBe('123');
      expect(input.value).toBe('123');
      expect(onChange).not.toHaveBeenCalled();
    });

    it('W:#14: a programmatic change during composition wins over the composed text', () => {
      const { controller, input, onChange } = setup({ defaultValue: '12' });
      input.dispatchEvent(new CompositionEvent('compositionstart'));
      controller.setValue('', { silent: true });
      input.value = '123';
      input.dispatchEvent(new CompositionEvent('compositionend', { data: '3' }));
      expect(controller.getSnapshot().value).toBe('');
      expect(input.value).toBe('');
      expect(onChange).not.toHaveBeenCalled();
    });

    it('W:#23: form.reset() restores the value attribute, not an empty value', async () => {
      const { controller, input, form } = setupInForm('12');
      type(input, '3');
      form.reset();
      await nextTask();
      expect(input.value).toBe('12');
      expect(controller.getSnapshot().value).toBe('12');
    });

    it('W:#26: a second binder on the same input replaces the first', () => {
      const input = document.createElement('input');
      input.maxLength = 6;
      document.body.append(input);
      const first = createOtpController({ length: 6 });
      const second = createOtpController({ length: 6 });
      const disposeFirst = attachOtpInput(input, first);
      const disposeSecond = attachOtpInput(input, second);
      disposeFirst();
      expect(input.hasAttribute('maxlength')).toBe(false);
      type(input, '1');
      expect(second.getSnapshot().value).toBe('1');
      expect(first.getSnapshot().value).toBe('');
      disposeSecond();
      expect(input.maxLength).toBe(6);
      disposers.push(attachOtpInput(input, first));
    });
  });

  describe('dispose', () => {
    it('removes every listener, restores attributes and is idempotent', () => {
      const { controller, input, dispose, onChange } = setup();
      input.focus();
      expect(controller.getSnapshot().isFocused).toBe(true);
      dispose();
      dispose();
      expect(controller.getSnapshot().isFocused).toBe(false);
      type(input, '1');
      expect(paste(input, '123456').defaultPrevented).toBe(false);
      input.blur();
      input.focus();
      input.setSelectionRange(0, 0);
      document.dispatchEvent(new Event('selectionchange'));
      controller.setValue('99');
      expect(input.value).toBe('1');
      expect(onChange).toHaveBeenCalledOnce();
      expect(controller.getSnapshot().isFocused).toBe(false);
      expect(input.hasAttribute('autocomplete')).toBe(false);
    });

    it('can re-attach the same input and controller', () => {
      const { controller, input, dispose } = setup({ defaultValue: '12' });
      dispose();
      disposers.push(attachOtpInput(input, controller));
      type(input, '3');
      expect(controller.getSnapshot().value).toBe('123');
    });
  });
});
