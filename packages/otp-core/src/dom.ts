/**
 * `@r5n/otp-core/dom`: binds any `<input>` to an `OtpController`, without a framework. Importing
 * this module touches no globals, so it is safe in server-side rendering; call `attachOtpInput`
 * on the client.
 *
 * @packageDocumentation
 */

import { codePointLength, sanitize } from './chars';
import type { OtpController, OtpSelection, ResolvedOtpOptions } from './index';

/** Options of {@link attachOtpInput}. */
export interface AttachOptions {
  /** Virtual keyboard hint. Default: `'numeric'` for the numeric charset, otherwise `'text'`. */
  inputMode?: 'numeric' | 'text' | 'none' | undefined;
  /** Default `'one-time-code'`, which enables SMS code autofill (iOS Safari, Chrome Android). */
  autoComplete?: 'one-time-code' | 'off' | undefined;
  /** Form field name, so the code is submitted with the form. */
  name?: string | undefined;
}

const PATTERNS: Partial<Record<string, string>> = {
  numeric: '[0-9]',
  alphabetic: '[A-Za-z]',
  alphanumeric: '[0-9A-Za-z]',
};

/** UTF-16 offset of the code point offset `points` in `text`. */
const toUnits = (text: string, points: number): number => {
  let units = 0;
  let index = 0;
  for (const char of text) {
    if (index++ >= points) break;
    units += char.length;
  }
  return units;
};

/** Code point offset of the UTF-16 offset `units` in `text`. */
const toPoints = (text: string, units: number): number => Array.from(text.slice(0, units)).length;

const isComposing = (event: Event): boolean => 'isComposing' in event && event.isComposing === true;

/**
 * The disposer of the binder attached to each input, so a second attach replaces the first. A
 * disposed binder leaves `detached`, so only the first attach adopts native text.
 */
const attached = new WeakMap<HTMLInputElement, () => void>();
const detached = (): void => {};

/**
 * Wires a native text input to a controller and returns an idempotent disposer that removes every
 * listener and restores every attribute it changed.
 *
 * - Attributes: `autocomplete="one-time-code"`, `inputmode`, `pattern` (built-in charsets, so
 *   native form validation rejects incomplete codes), `spellcheck="false"`, `autocorrect="off"`,
 *   `autocapitalize` (`"characters"` for upper casing, else `"off"`), `enterkeyhint="done"`,
 *   `name`. They follow option changes made through `controller.update()`.
 * - `maxlength` is removed while attached: native truncation would cut pasted text and autofill
 *   ("Your code is 123456" would arrive as "Your c") before the controller could find the code.
 *   The controller truncates instead, and characters typed past the end are ignored.
 * - Events: `input` and `change` (typing, deletion, autofill, scripted values), `paste` (handled
 *   whenever the clipboard has text: it is routed through `controller.input`), `beforeinput`
 *   (records the caret; cancels keys the charset rejects and native undo/redo, which would replay
 *   text the controller never held), `select`/`selectionchange`/`keyup`/`click` (caret),
 *   `focus`/`blur`, and `compositionstart`/`compositionend` (IME text is applied only when the
 *   composition ends, and dropped if the value was changed programmatically meanwhile). Enter,
 *   Escape and other keys are never intercepted. An `input` event flagged `validity.badInput`
 *   (`type="number"` with `e`, `-`, `+`) keeps the controller value.
 * - Keyboard focus (Tab) that selects the whole value collapses the selection to the end, so the
 *   next key does not replace the code; a pointer selection is left alone.
 * - Read-only and disabled inputs (`readonly`, `disabled`, or inside a disabled `<fieldset>`)
 *   accept no edits: paste is left to the browser, which ignores it, and any other native change
 *   is reverted to the controller value. Both are checked at event time.
 * - Form reset: when the input's form is reset, the reset value (the `value` attribute) is applied
 *   with `controller.setValue` once the reset has run, so `onChange` fires (and `onComplete` for
 *   a complete default). Like `defaultValue`, it is sanitised; text longer than `length` follows
 *   the `setValue` rules. The form is looked up at reset time.
 * - Mirroring: after every event the sanitised value is written back only when it differs from
 *   the native text, so rejected characters never stay in the field, and the caret is restored
 *   only when it differs, so it never jumps. Nothing is written during IME composition, and the
 *   selection is touched only while the input is focused.
 * - The controller is the source of truth: on attach its value replaces the native text, except
 *   that on the first attach to an input, text typed or autofilled before (the field's value
 *   differs from its `value` attribute, as on a server-rendered page before hydration) is applied
 *   as user input when the controller is empty or holds the attribute's value. Attaching a second
 *   binder to the same input disposes the first.
 *
 * @example
 * ```ts
 * import { createOtpController } from '@r5n/otp-core';
 * import { attachOtpInput } from '@r5n/otp-core/dom';
 *
 * const otp = createOtpController({ length: 6, onComplete: (code) => form.requestSubmit() });
 * const detach = attachOtpInput(document.querySelector('input')!, otp, { name: 'code' });
 * ```
 */
export function attachOtpInput(
  input: HTMLInputElement,
  controller: OtpController,
  options: AttachOptions = {},
): () => void {
  const previous = attached.get(input);
  previous?.();
  const saved = new Map<string, string | null>();
  const removers: (() => void)[] = [];
  let applied: ResolvedOtpOptions | undefined;
  let composing = false;
  /** The controller value when the composition started. */
  let composedFrom = '';
  /** A pointer is pressed on the input, so the next focus selection is deliberate. */
  let pointing = false;
  let disposed = false;
  let resetTimer: ReturnType<typeof setTimeout> | undefined;

  const isFocused = (): boolean => {
    const root = input.getRootNode();
    return 'activeElement' in root && root.activeElement === input;
  };

  const setAttribute = (name: string, value: string | null): void => {
    if (!saved.has(name)) saved.set(name, input.getAttribute(name));
    if (value === null) input.removeAttribute(name);
    else input.setAttribute(name, value);
  };

  const applyAttributes = ({ charset, length, casing }: ResolvedOtpOptions): void => {
    const pattern = typeof charset === 'string' ? PATTERNS[charset] : undefined;
    setAttribute('autocomplete', options.autoComplete ?? 'one-time-code');
    setAttribute('inputmode', options.inputMode ?? (charset === 'numeric' ? 'numeric' : 'text'));
    setAttribute('pattern', pattern === undefined ? null : `${pattern}{${length}}`);
    setAttribute('maxlength', null);
    setAttribute('spellcheck', 'false');
    setAttribute('autocorrect', 'off');
    setAttribute('autocapitalize', casing === 'upper' ? 'characters' : 'off');
    setAttribute('enterkeyhint', 'done');
    if (options.name !== undefined) setAttribute('name', options.name);
  };

  const readSelection = (): OtpSelection | undefined => {
    const { value, selectionStart, selectionEnd } = input;
    return selectionStart === null || selectionEnd === null
      ? undefined
      : { start: toPoints(value, selectionStart), end: toPoints(value, selectionEnd) };
  };

  const sync = (): void => {
    const snapshot = controller.getSnapshot();
    if (snapshot.options !== applied) {
      applied = snapshot.options;
      applyAttributes(applied);
    }
    if (composing) return;
    if (input.value !== snapshot.value) input.value = snapshot.value;
    if (!isFocused() || input.selectionStart === null) return;
    const start = toUnits(snapshot.value, snapshot.selection.start);
    const end = toUnits(snapshot.value, snapshot.selection.end);
    if (input.selectionStart !== start || input.selectionEnd !== end) {
      input.setSelectionRange(start, end);
    }
  };

  const isEditable = (): boolean => !input.readOnly && !input.matches(':disabled');

  /**
   * Applies the native text, or reverts it when the input does not accept edits or the browser
   * reports text it cannot represent (`type="number"` returns `''` for "12e").
   */
  const applyNative = (): void => {
    if (isEditable() && !input.validity.badInput) controller.input(input.value, readSelection());
    sync();
  };

  /**
   * Reports the native selection. Skipped while the native text differs from the snapshot: an
   * edit is pending (its `input` event follows) and the offsets refer to text the controller has
   * not seen yet.
   */
  const onSelect = (): void => {
    if (composing || input.value !== controller.getSnapshot().value) return;
    const selection = readSelection();
    if (selection) controller.setSelection(selection);
  };

  const onPaste = (event: ClipboardEvent): void => {
    const text = event.clipboardData?.getData('text/plain');
    const { value, selectionStart, selectionEnd } = input;
    if (!text || selectionStart === null || selectionEnd === null || !isEditable()) return;
    event.preventDefault();
    const raw = value.slice(0, selectionStart) + text + value.slice(selectionEnd);
    const caret = toPoints(raw, selectionStart + text.length);
    controller.input(raw, { start: caret, end: caret });
    sync();
  };

  const listen = <K extends keyof HTMLElementEventMap>(
    type: K,
    listener: (event: HTMLElementEventMap[K]) => void,
  ): void => {
    input.addEventListener(type, listener);
    removers.push(() => input.removeEventListener(type, listener));
  };

  listen('input', (event) => {
    if (!composing && !isComposing(event)) applyNative();
  });
  listen('change', () => {
    if (!composing && input.value !== controller.getSnapshot().value) applyNative();
  });
  listen('paste', onPaste);
  listen('compositionstart', () => {
    composing = true;
    composedFrom = controller.getSnapshot().value;
  });
  listen('compositionend', () => {
    composing = false;
    if (controller.getSnapshot().value === composedFrom) applyNative();
    else sync();
  });
  listen('beforeinput', (event) => {
    const { inputType, data } = event;
    const rejected =
      (inputType === 'insertText' || inputType === 'insertReplacementText') &&
      !!data &&
      sanitize(data, controller.getSnapshot().options) === '';
    if (rejected || inputType === 'historyUndo' || inputType === 'historyRedo') {
      event.preventDefault();
    } else onSelect();
  });
  listen('select', onSelect);
  listen('selectionchange', onSelect);
  listen('keyup', onSelect);
  listen('click', onSelect);
  listen('pointerdown', () => {
    pointing = true;
  });
  listen('focus', () => {
    const { value, selectionStart, selectionEnd } = input;
    if (!pointing && value !== '' && selectionStart === 0 && selectionEnd === value.length) {
      input.setSelectionRange(value.length, value.length);
    }
    pointing = false;
    onSelect();
    controller.setFocused(true);
  });
  listen('blur', () => {
    pointing = false;
    controller.setFocused(false);
  });

  const onDocumentSelectionChange = (): void => {
    if (isFocused()) onSelect();
  };
  const { ownerDocument } = input;
  ownerDocument.addEventListener('selectionchange', onDocumentSelectionChange);
  removers.push(() =>
    ownerDocument.removeEventListener('selectionchange', onDocumentSelectionChange),
  );
  removers.push(controller.subscribe(sync));

  /**
   * `reset` fires before the form restores its fields (happy-dom fires it after), and a microtask
   * would run between the listener and the restore when a reset button is clicked, so the reset
   * value is read in a task. Like `defaultValue`, a short reset value is sanitised ('12a' gives
   * '12'); a longer one goes through `setValue`, which finds a code or ignores the text. `sync`
   * writes the controller value back also when `setValue` changes nothing and notifies nobody.
   */
  const onReset = (event: Event): void => {
    if (event.target !== input.form) return;
    clearTimeout(resetTimer);
    resetTimer = setTimeout(() => {
      const { value } = input;
      const { options } = controller.getSnapshot();
      controller.setValue(
        codePointLength(value) > options.length ? value : sanitize(value, options),
      );
      sync();
    }, 0);
  };
  // The form owner is read at reset time, so an input attached before it is placed in a form,
  // moved, or without a form is handled. `reset` does not leave a shadow root, hence the root.
  for (const scope of new Set([ownerDocument, input.getRootNode()])) {
    scope.addEventListener('reset', onReset, true);
    removers.push(() => scope.removeEventListener('reset', onReset, true));
  }
  removers.push(() => clearTimeout(resetTimer));

  // Text the user typed or autofilled before the first attach (the field is dirty: its value
  // differs from the `value` attribute) is user input, when the controller still holds nothing or
  // the value the server rendered. Later attaches find the text a previous binder wrote.
  const { value, defaultValue } = input;
  const current = controller.getSnapshot().value;
  const fresh = previous === undefined && value !== defaultValue;
  if (fresh && (current === '' || current === defaultValue) && isEditable()) {
    controller.input(value);
  }
  sync();
  if (isFocused()) controller.setFocused(true);

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    attached.set(input, detached);
    for (const remove of removers) remove();
    for (const [name, value] of saved) {
      if (value === null) input.removeAttribute(name);
      else input.setAttribute(name, value);
    }
    if (controller.getSnapshot().isFocused) controller.setFocused(false);
  };
  attached.set(input, dispose);
  return dispose;
}
