# DOM binder: `attachOtpInput`

`@r5n/otp-core/dom` connects one native `<input>` to an [`OtpController`](api.md#otpcontroller). It
renders nothing: the input stays the real field (focus, typing, paste menu, SMS autofill, screen
readers) and you draw the cells from the controller's snapshot.

```ts
// illustrative
import { createOtpController } from '@r5n/otp-core';
import { attachOtpInput } from '@r5n/otp-core/dom';

const controller = createOtpController({ length: 6 });
const detach = attachOtpInput(input, controller, { name: 'code' });
// later
detach();
controller.destroy();
```

Signature and options: [API reference](api.md#attachotpinput). Every framework recipe in
[recipes](../recipes/README.md) is built on this function.

## Attributes

Set on attach, set again whenever `snapshot.options` changes (after `controller.update()`), and
restored to their previous values (or removed) by the disposer.

| Attribute        | Value                                                                                                                  |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `autocomplete`   | `options.autoComplete`, default `one-time-code` (SMS code autofill in Safari; a hint for Chrome and password managers) |
| `inputmode`      | `options.inputMode`, default `numeric` for `charset: 'numeric'`, otherwise `text`                                      |
| `pattern`        | `[0-9]{N}`, `[A-Za-z]{N}` or `[0-9A-Za-z]{N}` for the built-in charsets; removed for `any` and a `RegExp`              |
| `maxlength`      | removed (see below)                                                                                                    |
| `spellcheck`     | `false`                                                                                                                |
| `autocorrect`    | `off`                                                                                                                  |
| `autocapitalize` | `characters` with `casing: 'upper'`, otherwise `off`                                                                   |
| `enterkeyhint`   | `done`                                                                                                                 |
| `name`           | `options.name`, only when given; an existing `name` is otherwise left alone                                            |

Not touched: `type` (keep the default `text`), `required`, `id`, `aria-*`, `title`, classes and
styles.

**Why no `maxlength`.** Native truncation happens before any script runs: pasting or autofilling
"Your code is 123456" into a field with `maxlength="6"` arrives as "Your c", and the code is lost.
The controller truncates instead, and characters typed at the end of a full value are ignored. Any
`maxlength` you set is removed while attached and restored on dispose.

**Why `pattern`.** Together with `required` it lets native form validation reject an incomplete
code (`form.requestSubmit()`, the Enter key). Without `required` an empty field is valid. A `title`
is appended to the browser's validation message. See [web forms](../recipes/web-forms.md).

## Events

| Event                                                              | Handling                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `input`                                                            | `controller.input(input.value, selection)`, then mirror. On a [read-only or disabled](#read-only-and-disabled-inputs) input the native text is reverted instead. Skipped while an IME composition is active. When the browser reports bad input (`validity.badInput`, a `type="number"` field after `e`, `-` or `+`), the event is ignored and the code is written back. |
| `change`                                                           | When the native text differs from the snapshot outside a composition (a value injected with only a `change` event, as some autofill extensions and test tools do), handled like `input`. A no-op on an ordinary blur.                                                                                                                                                    |
| `paste`                                                            | Intercepted when the clipboard has `text/plain`, the input has a selection API and accepts edits: `preventDefault()`, the text is spliced in at the selection and passed to `controller.input` with the caret after it. Otherwise left to the browser (it then arrives as `input`, or is ignored by a read-only field).                                                  |
| `compositionstart`, `compositionend`                               | Nothing is applied or written between them; the committed text is applied at `compositionend`, unless the value was changed programmatically during the composition (see [IME composition](#ime-composition)).                                                                                                                                                           |
| `beforeinput`                                                      | Records the caret before the edit. [Cancels](#undo-and-redo) `insertText` and `insertReplacementText` whose text holds no valid character, and native `historyUndo` and `historyRedo`.                                                                                                                                                                                   |
| `select`, `selectionchange` (input and document), `keyup`, `click` | `controller.setSelection(...)`, but only while the native text equals the snapshot value (otherwise an edit is pending).                                                                                                                                                                                                                                                 |
| `pointerdown`                                                      | Marks the next `focus` as a pointer focus.                                                                                                                                                                                                                                                                                                                               |
| `focus`, `blur`                                                    | On a keyboard focus that selects the whole value (Tab), [puts the caret at the end](#focus); then reports the selection and calls `controller.setFocused(true)`. `blur` calls `setFocused(false)`.                                                                                                                                                                       |
| `reset` (document, and the shadow root that holds the input)       | When the reset form is the input's form: [applies the reset value](#form-reset) once the fields are reset.                                                                                                                                                                                                                                                               |

There is no `keydown` listener and nothing calls `preventDefault()` on keys: Enter submits the form,
Escape and shortcuts behave as usual, and keyboards that send no key events (some Android
keyboards) work because only `input` matters. Only the edits listed under `beforeinput` are
cancelled. Selection offsets are converted between the DOM's
UTF-16 units and core's [code points](concepts.md#selections-count-code-points) in both
directions.

## Mirroring value and caret

After every handled event, after a form reset and on every controller notification (`setValue`,
`clear`, `update`):

- `input.value` is set to `snapshot.value` only when they differ, so rejected characters never
  stay in the field and a full-width digit is replaced by its ASCII form.
- The native selection is set from `snapshot.selection` only while the input is focused and only
  when it differs, so the caret never jumps during normal typing.
- Nothing is written during IME composition.

On attach the controller wins: its value replaces whatever the field contained, and if the input
already has focus the controller is marked focused. The one exception is text the user typed or
autofilled before the first attach, such as on a server-rendered page before hydration: when the
field is dirty (its value differs from its `value` attribute) and the controller is empty or holds
the attribute's value, the text is applied with `controller.input`, as the user edit it is. `onChange`
fires, and `onComplete` for a complete code. A read-only or disabled input adopts nothing.

## Focus

Tabbing into a text field selects its whole text, so the next key would replace the code. On a
keyboard focus that selects the whole value, the binder moves the caret to the end instead: Tab
then a digit continues the code, and Backspace deletes the last character. A focus that starts with
the pointer (mouse, touch, pen) is left alone, so a deliberate selection is kept, and select-all
(Ctrl+A or Cmd+A) after focusing still selects everything. To select the code from a script, call
`input.focus()` first and `input.select()` after it: a `select()` that focuses the input itself
looks like a keyboard focus.

## Undo and redo

The binder writes the controller's value back into the field after each edit (a rejected key, a
full-width digit, an extracted code), and those writes are not in the browser's undo history. Native
undo would then replay edits the field no longer holds and could build a code the user never typed.
So:

- an `insertText` or `insertReplacementText` whose text has no valid character is cancelled in
  `beforeinput`, before it reaches the field or the history;
- native undo and redo (`historyUndo`, `historyRedo`: Ctrl+Z, Cmd+Shift+Z, the context menu) are
  cancelled and change nothing.

Delete the characters instead, or call `clear()`. This relies on the browser firing a cancelable
`beforeinput` for these edits, as the Input Events specification describes; it is tested in
happy-dom, not yet in every browser.

Attaching a second binder to the same input disposes the first, so the attributes the first one
saved are restored first and the second one sees the original ones. Disposing either afterwards
leaves the other's setup alone (`maxlength` stays removed while one is attached).

## Read-only and disabled inputs

An input that is `readonly`, `disabled` or inside a disabled `<fieldset>` accepts no edits. The
binder checks this when each event arrives, so toggling the attributes needs no re-attach:

- `paste` is not intercepted and not cancelled. Browsers fire it at a focused read-only field and
  then do nothing, so the clipboard text is never applied.
- Any other change of the native text (`input`, `compositionend`) is reverted to the controller
  value, without calling `controller.input`, so `onChange` and `onComplete` do not fire.
- Selection and focus are still reported, so the cells can show where a read-only code is selected.

Programmatic changes (`setValue`, `clear`, `update`) and form resets still apply: they are not
edits of the field.

```ts
import { attachOtpInput } from '@r5n/otp-core/dom';

const input = document.createElement('input');
input.readOnly = true;
document.body.append(input);
const otp = createOtpController({ length: 6 });
attachOtpInput(input, otp);
input.focus();
const clipboardData = new DataTransfer();
clipboardData.setData('text/plain', '123456');
const pasted = new ClipboardEvent('paste', { clipboardData, cancelable: true, bubbles: true });
input.dispatchEvent(pasted);
pasted.defaultPrevented; // => false
otp.getSnapshot().value; // => ''
```

## Form reset

`form.reset()` and reset buttons restore each field to its `value` attribute without an `input`
event. The binder listens for `reset` and, when the reset form is the input's form (looked up when
the event fires, so an input placed in a form after attaching, or moved, is covered), applies
`input.value` with `controller.setValue` once the browser has reset the fields. The call is not
silent: `onChange` fires when the value changes, and `onComplete` when a complete `value` attribute
is restored. As for `defaultValue`, a value attribute of at most `length` characters is sanitised
(`12a` gives `12`); a longer one follows the [`setValue` rules](api.md#setvalue), so an SMS body
gives its code and text without a code is ignored. The controller value is then written back to the
field.

The reset restores the `value` attribute, not the controller's `defaultValue` option, which the
binder cannot see. Render the default as the attribute (`<input value="12">`,
`input.defaultValue = '12'`) if a reset should restore it.

The reset event fires before the fields are reset, and a microtask would still run before them
when a reset button is clicked, so the value is applied in the next task: read the controller after
an `await` or a timer, not on the line after `form.reset()`.

```ts
// illustrative: the result is read in the next task
import { createOtpController } from '@r5n/otp-core';
import { attachOtpInput } from '@r5n/otp-core/dom';

const form = document.createElement('form');
const input = document.createElement('input');
form.append(input);
document.body.append(form);
const changes: string[] = [];
const otp = createOtpController({ length: 6, onChange: (value) => changes.push(value) });
attachOtpInput(input, otp, { name: 'code' });
input.value = '123';
input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: '3' }));
form.reset();
await new Promise((resolve) => setTimeout(resolve, 0));
input.value; // => ''
otp.getSnapshot().value; // => ''
changes; // => ['123', '']
```

Your own form state (`aria-invalid`, status text) is still yours to reset in a `reset` listener;
see [web forms](../recipes/web-forms.md). A form-associated custom element whose input sits in its
shadow root is not that input's form: implement `formResetCallback`, as the
[Lit recipe](../recipes/lit.md) does.

## IME composition

Text being composed (Japanese, Chinese or Korean input methods, and the word suggestions of many
Android keyboards) is not applied until `compositionend`. This keeps transient text out of the
value and prevents `onComplete` for half-composed input; invalid leftovers are dropped when the
composition ends.

The consequence: on keyboards that compose whole words, the cells update when the word is
committed (space, a suggestion tap, blur), not per key. Gboard does this on `inputmode="text"`
fields, so it affects the non-numeric charsets; numeric keyboards do not compose. The cells show no
preview of the composing text. This has not yet been verified on a device; please report what you
see.

A programmatic change during a composition (`setValue`, `clear`, a controlled `update`, a form
reset) wins: at `compositionend` the binder finds the native text changed since `compositionstart`
and writes the controller value back instead of applying the composed text. The composed text is
lost, which is the price of never undoing a change your code made on purpose.

## Shadow DOM

Focus is detected with `input.getRootNode().activeElement`, so an input inside a shadow root (Lit,
Stencil, any custom element) works, including caret mirroring, and a form inside the same shadow
root is followed on [reset](#form-reset). A form outside the shadow root does not see an input
inside it: see the [Lit recipe](../recipes/lit.md) for a form-associated element.

## Server-side rendering

Importing `@r5n/otp-core/dom` touches no globals; `attachOtpInput` itself needs a real element. Render
the input and cells on the server from the controller's initial snapshot, then attach on the client
in your framework's mount hook. Text the user typed or autofilled before hydration is
[adopted](#mirroring-value-and-caret) as a user edit, so it is not lost; until then it is invisible,
because the input text is transparent and the cells are not yet filled.

## Disposal

The function returns an idempotent disposer that:

- removes every listener, including the document `selectionchange` and `reset` listeners, and
  cancels a form reset that has not been applied yet;
- unsubscribes from the controller;
- restores every attribute it changed (`maxlength` included);
- calls `controller.setFocused(false)` if the snapshot was focused.

It does **not** destroy the controller or clear the field, so the same input and controller can be
attached again. The `selectionchange` and `reset` listeners live on the input's document and
shadow root at attach time: if you move the input to another document (an iframe,
`document.adoptNode`), dispose and attach again. Call the disposer before `controller.destroy()`: a field still attached to a
destroyed controller writes the last value back after every keystroke and looks frozen.

## Styling the cells

The input covers the cells, on top and transparent; the cells show the snapshot through `data-*`
attributes. This stylesheet is the one every recipe uses (`otp.css`):

```css
/* The root is the positioning context and the one touch target. */
.otp {
  position: relative;
  display: inline-block;
}

/* The real input covers every cell, on top, fully transparent but still interactive. */
.otp > input {
  position: absolute;
  inset: 0;
  z-index: 1;
  width: 100%;
  height: 100%;
  box-sizing: border-box;
  margin: 0;
  padding: 0;
  border: 0;
  outline: none;
  background: transparent;
  color: transparent;
  caret-color: transparent;
  font-size: 16px; /* 16px or more stops iOS Safari from zooming on focus */
  forced-color-adjust: none; /* keep the text and caret transparent in forced colours */
}

.otp > input::selection {
  background: transparent;
}

/* Hide the autofill highlight some browsers paint over the field. */
.otp > input:autofill {
  -webkit-text-fill-color: transparent;
  transition: background-color 9999s;
}

.otp-cells {
  display: flex;
  gap: 0.5rem;
}

.otp-cells > div {
  display: grid;
  place-items: center;
  width: 2.5rem;
  height: 3rem;
  border: 1px solid #8a8f98;
  border-radius: 0.375rem;
  font-family: ui-monospace, monospace;
  font-size: 1.5rem;
  line-height: 1;
}

.otp-cells > [data-group-end]:not(:last-child) {
  margin-inline-end: 1rem;
}

.otp-cells > [data-filled] {
  border-color: #3b4250;
}

.otp-cells > [data-active] {
  border-color: #2563eb;
  box-shadow: 0 0 0 2px rgb(37 99 235 / 35%);
}

.otp[data-complete] .otp-cells > div {
  border-color: #15803d;
}

.otp:has(> input[aria-invalid="true"]) .otp-cells > div {
  border-color: #b91c1c;
}

/* Forced colours (Windows High Contrast) drop box shadows and repaint borders: mark the active
   cell with an outline, which is kept in the system highlight colour. */
@media (forced-colors: active) {
  .otp-cells > [data-active] {
    outline: 2px solid Highlight;
    outline-offset: 2px;
  }
}
```

The markup it expects, with boolean attributes present or absent:

```html
<!-- illustrative -->
<div class="otp" data-focused data-complete>
  <input aria-label="Verification code" />
  <div class="otp-cells" aria-hidden="true">
    <div data-filled>1</div>
    <div data-filled data-active>2</div>
  </div>
</div>
```

| Attribute        | Element | Present when                                             |
| ---------------- | ------- | -------------------------------------------------------- |
| `data-focused`   | root    | `snapshot.isFocused`                                     |
| `data-complete`  | root    | `snapshot.isComplete`                                    |
| `data-filled`    | cell    | `slot.isFilled`                                          |
| `data-active`    | cell    | `slot.isActive` (the caret cell, or every selected cell) |
| `data-group-end` | cell    | `slot.isLastInGroup` (the CSS adds a gap between groups) |

Notes:

- Do not hide the input with `display: none`, `visibility: hidden`, zero size or an off-screen
  position: it would lose focus, the paste menu, SMS autofill and its place in the accessibility
  tree. A transparent colour keeps it fully interactive.
- `font-size: 16px` or more on the input stops iOS Safari from zooming in on focus.
- Draw a visible focus indicator yourself (`data-active` here), because the input's outline is
  hidden. Keep it visible in forced colours: `box-shadow` and custom border colours are dropped
  there, an `outline` is kept.
- `forced-color-adjust: none` on the input stops forced colours from painting its text and caret
  over the first cell.
- Frameworks that render `false` as the string `"false"` (Vue, Svelte) need `value || undefined`
  to remove a boolean attribute; the recipes do this.

## Caret placement

A click lands where the transparent text is, not where the cells are, so tapping the fourth cell of
a half-filled code may put the caret at its end or in the middle. Selection-based editing works as
in any text field (overtype a selected cell, delete in the middle). If you prefer the React Native
behaviour, where the caret always stays at the end, pin it (`caret.ts`, tested with the vanilla
recipe):

```ts
/**
 * Keeps the caret at the end of the code, as the React Native adapter does: a tap on any cell
 * continues after the last character. Returns a disposer.
 */
export function pinCaretToEnd(input: HTMLInputElement): () => void {
  const pin = (): void => {
    const end = input.value.length;
    if (input.selectionStart !== end || input.selectionEnd !== end) {
      input.setSelectionRange(end, end);
    }
  };
  input.addEventListener('pointerup', pin);
  input.addEventListener('focus', pin);
  return () => {
    input.removeEventListener('pointerup', pin);
    input.removeEventListener('focus', pin);
  };
}
```

## Accessibility

The binder sets no `aria-*` attribute: only you know the right wording and language.

- The input is the only element assistive technology should see. Give it an accessible name with a
  `<label for>` (preferred) or `aria-label`, for example "Verification code", and describe the
  format ("6 digits") in visible text linked with `aria-describedby`.
- Hide the cells with `aria-hidden="true"`: they repeat the value. Do not give cells `tabindex` or
  roles.
- Report errors with `aria-invalid="true"` on the input and a message referenced by
  `aria-describedby`; announce results ("Verified", "That code did not work") in a
  `role="status"` region. The [web forms recipe](../recipes/web-forms.md) does all of this.
- The binder never blocks paste or autofill, which WCAG 2.2 success criterion 3.3.8 (accessible
  authentication) relies on. Do not add `onpaste` blockers.
- Keep cell borders at a 3:1 contrast ratio against the background (non-text contrast) and make the
  active cell distinguishable by more than colour if you can (the stylesheet adds a ring).
- Masking with `•` in the cells hides the code visually only: screen readers still read the input's
  value.
