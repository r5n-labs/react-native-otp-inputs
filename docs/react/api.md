# React API reference

Everything `@r5n/otp-react` exports, with defaults. Every name below was cross-checked against the
package's built declarations (`dist/index.d.ts`), and every example is type-checked against the
packed package. The entry point starts with `'use client'`.

| Export                                                                               | Kind                                   | Section                             |
| ------------------------------------------------------------------------------------ | -------------------------------------- | ----------------------------------- |
| `OtpInput`                                                                           | component                              | [`OtpInput`](#otpinput)             |
| `OtpInputProps`, `OtpNativeInputProps`                                               | types                                  | [Props](#props)                     |
| `OtpInputRef`                                                                        | type                                   | [Ref](#ref-otpinputref)             |
| `OtpSlotState`                                                                       | type                                   | [Rendering](#rendering)             |
| `useOtp`, `UseOtpOptions`, `UseOtpResult`                                            | hook and types                         | [`useOtp`](#useotp)                 |
| `OtpRootProps`, `OtpInputElementProps`, `OtpInputElementRef`                         | types                                  | [`useOtp`](#useotp)                 |
| `OtpAutoComplete`, `OtpInputMode`, `OtpInputDirection`                               | types                                  | [Input behaviour](#input-behaviour) |
| `OtpCasing`, `OtpCharset`, `OtpController`, `OtpSelection`, `OtpSlot`, `OtpSnapshot` | types re-exported from `@r5n/otp-core` | [Core types](#core-types)           |

## `OtpInput`

```tsx
import { OtpInput } from '@r5n/otp-react';
import { verifyCode } from './api';

export function Verify() {
  return (
    <OtpInput length={6} groups={[3, 3]} renderSeparator={() => '-'} onComplete={verifyCode} />
  );
}
```

Renders:

```html
<div data-otp-root dir="ltr" data-complete data-disabled data-error style="position: relative">
  <div data-otp-slot data-index="0" data-active data-filled data-caret data-placeholder
       data-first-in-group data-last-in-group aria-hidden="true">1</div>
  <!-- more slots -->
  <div data-otp-separator aria-hidden="true">-</div>
  <!-- more slots -->
  <input data-otp-input type="text" autocomplete="one-time-code" inputmode="numeric"
         aria-label="One-time code, 6 digits" />
</div>
<!-- only with errorMessage: -->
<div id="..." data-otp-error-message role="alert"></div>
```

The input is rendered last and covers the root, so every press reaches it. The root has no role:
screen readers see one text field. It is a `forwardRef` component: `ref` works on React 18 and 19,
including callback refs.

## Props

`OtpInputProps` extends [`UseOtpOptions`](#useotp). `length` is the only required prop.

### Value and callbacks

| Prop           | Type                      | Default | Notes                                                                                                                                                                                                                                                                    |
| -------------- | ------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `length`       | `number`                  | none    | Integer from 1 to 32; anything else throws a `RangeError` (`createOtpController: "length" must be an integer from 1 to 32, received <value>`, or `update:` after mount). Shrinking it truncates the value silently.                                                      |
| `value`        | `string \| undefined`     | none    | Controlled value, sanitised. A value the parent sets by itself never fires `onChange` or `onComplete`. An edit the parent does not accept is reverted. See [controlled values](#controlled-values).                                                                      |
| `defaultValue` | `string \| undefined`     | none    | Initial uncontrolled value, read once, sanitised, no callbacks. The first render's value is also the input's `value` attribute, which a form reset restores.                                                                                                             |
| `onChange`     | `(value: string) => void` | none    | Once per visible change, from the input event (never during render), so it may set state.                                                                                                                                                                                |
| `onComplete`   | `(value: string) => void` | none    | After `onChange` whenever an edit, paste, autofill or `ref.setValue()` produces a **different** complete value. When controlled, once the parent has accepted it, as is or normalised (it then receives the parent's value); not if the parent keeps its previous value. |

The latest callbacks are always used; new function identities cost nothing. Rules:
[callbacks](../core/concepts.md#callbacks-onchange-and-oncomplete).

### Controlled values

With `value`, a user edit fires `onChange` at once, and the component shows the edit until the next
render, whose `value` is the parent's answer:

| The parent's next `value`                                                     | Result                                                                                       |
| ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| the edited value                                                              | the edit stands; for a complete code, `onComplete(code)` fires once and `autoSubmit` submits |
| a normalised complete code (upper-cased, spaces removed, `O` → `0`)           | the input shows it; `onComplete` fires once with it, and `autoSubmit` submits                |
| the value before the edit (the parent kept its state), or an incomplete value | the edit is reverted; no `onComplete`                                                        |

If the user edits again before the parent answers, the pending completion is dropped. So
`onComplete` fires only for codes the parent accepted. To normalise case, the `casing` option does
it without a controlled parent.

Set `value` synchronously inside `onChange`, as in the examples (`onChange={setCode}`, or
`onChange={(next) => setCode(next.toUpperCase())}`). A parent that updates later (in a
timer, after an `await`, in a transition or through an asynchronous store) sees each edit reverted
before its own update arrives: fast typing loses characters and `onComplete` does not fire. For
those flows, leave the input uncontrolled and write to it with `ref.setValue()` or `ref.clear()`.
The rules are the core controller's:
[controlled and uncontrolled values](../core/concepts.md#controlled-and-uncontrolled-values).

### Characters

| Prop      | Type                                                             | Default      | Notes                                                                                                             |
| --------- | ---------------------------------------------------------------- | ------------ | ----------------------------------------------------------------------------------------------------------------- |
| `charset` | `'numeric' \| 'alphanumeric' \| 'alphabetic' \| 'any' \| RegExp` | `'numeric'`  | Applied to every input path. A `RegExp` tests one code point and must not have the `g` or `y` flag (`TypeError`). |
| `casing`  | `'preserve' \| 'upper' \| 'lower'`                               | `'preserve'` | `'upper'` also sets `autocapitalize="characters"`.                                                                |
| `groups`  | `readonly number[]`                                              | `[length]`   | Visual groups such as `[3, 3]`; must add up to `length` (`RangeError`). Separators need `renderSeparator`.        |

### Input behaviour

| Prop                | Type                                            | Default                                    | Notes                                                                                                                                                                                                                                                                                                                                                |
| ------------------- | ----------------------------------------------- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `autoComplete`      | `OtpAutoComplete`: `'one-time-code' \| 'off'`   | `'one-time-code'`                          | Lets iOS Safari and Chrome on Android offer codes from SMS.                                                                                                                                                                                                                                                                                          |
| `inputMode`         | `OtpInputMode`: `'numeric' \| 'text' \| 'none'` | `'numeric'` for `'numeric'`, else `'text'` | Virtual keyboard. `'none'` hides it (for an on-screen keypad of your own).                                                                                                                                                                                                                                                                           |
| `autoSubmit`        | `boolean`                                       | `false`                                    | After `onComplete`, submits the input's form (`input.form`, which honours `form`) with `requestSubmit()`, or by clicking a temporary hidden submit button where `requestSubmit` is missing (Safari before 16). Native validation and `submit` handlers run. Enter does not submit the same code a second time; it does again once the value changes. |
| `direction`         | `OtpInputDirection`: `'ltr' \| 'rtl' \| 'auto'` | `'ltr'`                                    | Order of the slots. `'ltr'` renders `dir="ltr"` on the root, so codes read left to right on right-to-left pages too; `'rtl'` puts the first character in the right-most slot; `'auto'` renders no `dir`, so the page's direction applies. The value is always in logical order.                                                                      |
| `autoFocus`         | `boolean`                                       | `false`                                    | Focuses the input on mount.                                                                                                                                                                                                                                                                                                                          |
| `disabled`          | `boolean`                                       | `false`                                    | Disables the input; sets `data-disabled` on the root.                                                                                                                                                                                                                                                                                                |
| `readOnly`          | `boolean`                                       | `false`                                    | The value can be focused and selected but not edited, pasted into or autofilled. No caret is shown.                                                                                                                                                                                                                                                  |
| `onFocus`, `onBlur` | `FocusEventHandler<HTMLInputElement>`           | none                                       | Native focus events of the input. The component never blurs by itself.                                                                                                                                                                                                                                                                               |

### Forms

| Prop       | Type      | Default | Notes                                                                                                         |
| ---------- | --------- | ------- | ------------------------------------------------------------------------------------------------------------- |
| `name`     | `string`  | none    | The code is submitted under this name.                                                                        |
| `form`     | `string`  | none    | `id` of the form, when the input is not inside it.                                                            |
| `required` | `boolean` | `false` | With the built-in charsets, the `pattern` attribute (for example `[0-9]{6}`) also rejects an incomplete code. |

A form reset (`form.reset()`, a reset button, React 19 after an action) restores the first render's
`defaultValue`, or an empty value without one, through `setValue`, so `onChange` fires when the
value changes. See [forms](forms.md).

### Display

| Prop           | Type                   | Default  | Notes                                                                                                                                                                                                                                           |
| -------------- | ---------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mask`         | `boolean \| string`    | `false`  | `true` shows `•` in filled slots, a non-empty string shows that string, `''` means not masked. Visual only: the input stays `type="text"`, so screen readers still read the value. See [masking](#masking).                                     |
| `type`         | `'text' \| 'password'` | `'text'` | Type of the native input. `'password'` also hides the value from assistive technology, at the cost described in [masking](#masking).                                                                                                            |
| `placeholder`  | `string`               | none     | Shown in empty slots. Exactly `length` characters are spread over the slots (`'000000'`); any other string is shown in every empty slot.                                                                                                        |
| `error`        | `boolean`              | `false`  | Sets `aria-invalid="true"` on the input and `data-error` on the root.                                                                                                                                                                           |
| `errorMessage` | `ReactNode`            | none     | Renders `<div data-otp-error-message role="alert">` right after the root (outside it, so the input does not cover it). While `error` is set it holds this content, which is announced, and its `id` is added to the input's `aria-describedby`. |

Clear `error` when the user edits the code: the message is announced when its text appears, so a
second wrong code is announced only if `error` was off in between. There is no built-in completion
announcement: the input's value is already read, and completion usually leads to a result your app
announces. To announce it anyway, drive a live region of your own from `onComplete`:

```tsx
import { OtpInput } from '@r5n/otp-react';
import { useState } from 'react';

export function AnnouncedCode() {
  const [status, setStatus] = useState('');
  return (
    <>
      <OtpInput
        length={6}
        onChange={() => setStatus('')}
        onComplete={() => setStatus('Code entered. Checking it now.')}
      />
      <p role="status">{status}</p>
    </>
  );
}
```

### Masking

`mask` changes only what the slots show. Whether the input also becomes `type="password"` is a
separate choice, because browsers treat password fields differently. Observed in Chrome 158 with a
form, a `<label>` and `autocomplete="one-time-code"`, after typing `123456` and pressing Enter:

| Input                                          | Password manager                                      | Accessible value | Autofill type |
| ---------------------------------------------- | ----------------------------------------------------- | ---------------- | ------------- |
| `type="text"` (default)                        | not a password form; nothing offered                  | `123456`         | one-time code |
| `type="text"` with CSS `-webkit-text-security` | as `type="text"`                                      | `123456`         | one-time code |
| `type="password"`                              | a password form: Chrome offers to save the code       | `••••••`         | one-time code |
| `type="password"` with `autoComplete="off"`    | still a password form; Chrome asks whether to save it | `••••••`         | unknown       |

Safari and iOS, Firefox and Edge were not checked. Edge (reveal button) and Safari (AutoFill key)
also draw buttons inside password fields, which land over the last slot. With `type="password"`,
hide them in your stylesheet, since inline styles cannot reach these pseudo-elements:

```css
[data-otp-input]::-ms-reveal {
  display: none;
}

[data-otp-input]::-webkit-credentials-auto-fill-button {
  visibility: hidden;
  pointer-events: none;
}
```

React Native's `mask` makes the same trade-off: the characters are hidden on screen only, and
`secureTextEntry` there plays the role of `type="password"`.

### Accessibility

| Prop               | Type                             | Default                                                                       | Notes                                                                                                                                                          |
| ------------------ | -------------------------------- | ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `aria-label`       | `string`                         | `'One-time code, 6 digits'` (`letters` for `'alphabetic'`, else `characters`) | The default is left out when `aria-labelledby` is set or a `<label>` names the input (`htmlFor={id}` or wrapping it). An explicit `aria-label` always applies. |
| `aria-labelledby`  | `string`                         | none                                                                          | Names the input from other elements.                                                                                                                           |
| `aria-describedby` | `string`                         | none                                                                          | For instructions. The `errorMessage` element is added while `error` is set.                                                                                    |
| `aria-invalid`     | `AriaAttributes['aria-invalid']` | from `error`                                                                  | Overrides the value derived from `error`; a truthy value also sets `data-error`.                                                                               |
| `id`               | `string`                         | none                                                                          | `id` of the input, for `<label htmlFor>`.                                                                                                                      |

Prefer a visible `<label htmlFor>` with `id`. The component finds the label after mount, so server
markup carries the default `aria-label` until hydration. The slots and separators are
`aria-hidden`, and the root has no role, so screen readers see one text field.

### Styling

| Prop            | Type            | Default | Notes                                                |
| --------------- | --------------- | ------- | ---------------------------------------------------- |
| `className`     | `string`        | none    | Class of the root.                                   |
| `style`         | `CSSProperties` | none    | Style of the root, merged over `position: relative`. |
| `slotClassName` | `string`        | none    | Class of every slot.                                 |

The component ships no CSS. Style the [data attributes](styling.md#data-attributes).

### Rendering

| Prop              | Type                                                | Default         | Notes                                                                                                                        |
| ----------------- | --------------------------------------------------- | --------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `render`          | `(slot: OtpSlot, state: OtpSlotState) => ReactNode` | `state.display` | Content of each slot. The slot element and its data attributes stay.                                                         |
| `renderSeparator` | `(groupIndex: number) => ReactNode`                 | none            | Rendered between groups, inside `<div data-otp-separator aria-hidden="true">`. Without it, no separator element is rendered. |
| `renderCaret`     | `() => ReactNode`                                   | none            | Rendered inside the slot that holds the caret (`state.hasCaret`), after its content.                                         |

`OtpSlot` (from core): `index`, `char`, `isFilled`, `isActive` (the caret or selection covers the
slot while the input is focused), `groupIndex`, `isFirstInGroup`, `isLastInGroup`.

`OtpSlotState`:

| Field           | Type      | Notes                                                                                    |
| --------------- | --------- | ---------------------------------------------------------------------------------------- |
| `display`       | `string`  | What the slot shows by default: the character, the mask, the placeholder or `''`.        |
| `isPlaceholder` | `boolean` | The slot is empty and shows the placeholder.                                             |
| `hasCaret`      | `boolean` | The slot is active and empty, the selection is collapsed and the input is not read-only. |
| `isFocused`     | `boolean` | The input has focus.                                                                     |
| `isComplete`    | `boolean` | The code has `length` characters.                                                        |
| `isDisabled`    | `boolean` | `disabled` is set.                                                                       |
| `isError`       | `boolean` | `error` is set, or `aria-invalid` is truthy.                                             |

### Escape hatches

| Prop               | Type                  | Default   | Notes                                                                                                                                                                                                                           |
| ------------------ | --------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `passwordManagers` | `'allow' \| 'ignore'` | `'allow'` | `'ignore'` adds `data-1p-ignore`, `data-lpignore`, `data-bwignore` and `data-form-type="other"`, which 1Password, LastPass, Bitwarden and Dashlane read to skip the field. Keep `'allow'` for TOTP codes from an authenticator. |
| `inputProps`       | `OtpNativeInputProps` | none      | Attributes and handlers for the `<input>`. They win over the props above (an `aria-label` here replaces the prop); `style` is merged over the functional style.                                                                 |

`OtpNativeInputProps` is `InputHTMLAttributes<HTMLInputElement>` without the attributes the
component or the DOM binder owns, which TypeScript rejects there:

- `value` and `defaultValue` (the controller owns the value), `type` (use the prop), `maxLength`
  (it would cut pastes and autofill before the code is extracted);
- `autoComplete` and `inputMode` (use the props of the same name), `pattern`, `spellCheck`,
  `autoCorrect`, `autoCapitalize` and `enterKeyHint`, which the binder writes after every option
  change;
- `children` and `dangerouslySetInnerHTML`.

Overriding `style` properties such as `position`, `opacity` or `color` can make the input visible
or unreachable.

The functional style of the input: `position: absolute`, `inset: 0`, `width` and `height: 100%`,
no margin, padding, border, outline or shadow, transparent background, `opacity: 1`, transparent
`color`, `-webkit-text-fill-color` and `caret-color`, `forced-color-adjust: none` (forced colours
would paint the text and caret over the first slot), `font-size: 16px` (iOS Safari zooms into
smaller fields), monospace, `text-align: start` and `letter-spacing: -0.5em` (presses land after
the text, so the caret goes to the end in both directions), and `cursor: text` (`default` while
disabled). Slots and separators have `pointer-events: none`. Under a strict Content Security
Policy the component re-applies these styles after hydration; see
[CSP](ssr-and-frameworks.md#content-security-policy).

The DOM binder also sets `pattern` (built-in charsets), `spellcheck="false"`, `autocorrect="off"`,
`autocapitalize`, `enterkeyhint="done"` and removes `maxlength`; see
[attributes](../core/dom-binder.md#attributes).

## Ref: `OtpInputRef`

| Method           | Notes                                                                                                                                                                                                                         |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `focus()`        | Focuses the input with the caret after the last character.                                                                                                                                                                    |
| `blur()`         | Blurs the input.                                                                                                                                                                                                              |
| `clear()`        | Empties the value and fires `onChange('')` (nothing when already empty). Focus is kept.                                                                                                                                       |
| `setValue(text)` | Like a user edit: sanitised, fires `onChange` and, for a different complete code, `onComplete` (when controlled, once the parent accepts it, as is or normalised). Text longer than `length` is searched for a code first.    |
| `getValue()`     | The current value.                                                                                                                                                                                                            |
| `select()`       | Focuses the input and selects the whole value, so the next key replaces it.                                                                                                                                                   |
| `input`          | Read-only property: the native `<input>`, for `setCustomValidity`, `reportValidity`, `scrollIntoView` or measuring. `null` before mount and after unmount. Its value and the attributes above are managed: do not write them. |

There is no `isFocused()`: use `document.activeElement` or `onFocus` and `onBlur`. Calls through a
ref kept after unmount do nothing.

`setValue` accepts `''` (clears), a whole code found in the text (`'Your code is 123-456'` sets
`123456`), or a bare partial code (`'34'`, `'12-3'`). Anything else is ignored, with no change and
no callback: `'Order 12345 shipped'`, `'Error: 15'` or a status string from an SMS library leave
the value as it was. You can pass a raw message without filtering it first.

## `useOtp`

```ts
// illustrative: signature
function useOtp(options: UseOtpOptions): UseOtpResult;
```

The headless hook behind `OtpInput`. It owns a controller and binds it to your `<input>` with the
core [DOM binder](../core/dom-binder.md). `UseOtpOptions` holds `length`, `charset`, `casing`,
`groups`, `value`, `defaultValue`, `onChange`, `onComplete`, `autoComplete`, `inputMode`,
`autoSubmit` and `direction`; everything else (`disabled`, `mask`, labels, the error message) is up
to your markup.

| Field        | Type                   | Notes                                                                                                                                                                                                               |
| ------------ | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rootProps`  | `OtpRootProps`         | Spread on the container: `data-otp-root`, `dir` (from `direction`; absent for `'auto'`), `data-complete`, `style` (`position: relative`), `onMouseDown` (a press outside the input focuses it at the end). No role. |
| `inputProps` | `OtpInputElementProps` | Spread on the `<input>`: `ref`, `type="text"`, `autoComplete`, `inputMode`, `data-otp-input` and the functional `style`. React never renders the value; the binder writes it.                                       |
| `slots`      | `readonly OtpSlot[]`   | `snapshot.slots`: one entry per slot.                                                                                                                                                                               |
| `snapshot`   | `OtpSnapshot`          | `value`, `selection`, `isFocused`, `isComplete`, `slots`, `options`.                                                                                                                                                |
| `inputRef`   | `OtpInputElementRef`   | `{ current: HTMLInputElement \| null }`, the ref in `inputProps`.                                                                                                                                                   |
| `controller` | `OtpController`        | The core controller: `setValue`, `clear`, `getSnapshot`. Its identity changes only when React re-runs the effects of a kept component (StrictMode, `<Activity>`).                                                   |

The `<input>` must be rendered whenever the component that calls `useOtp` is mounted. A complete
example:

```tsx
import { useOtp } from '@r5n/otp-react';
import { verifyCode } from './api';

export function HeadlessCode() {
  const otp = useOtp({ length: 6, onComplete: verifyCode });
  return (
    <div {...otp.rootProps} className="code">
      {otp.slots.map((slot) => (
        <div
          key={slot.index}
          className="slot"
          data-active={slot.isActive || undefined}
          aria-hidden="true"
        >
          {slot.char}
        </div>
      ))}
      <input {...otp.inputProps} aria-label="Verification code" />
    </div>
  );
}
```

Give the slots `aria-hidden="true"` and `pointer-events: none` (or render the input after them, as
here, so it lies on top). `useOtp` reads only its own options; `disabled`, `readOnly`, `required`
and labels go straight on your `<input>`, and the binder checks `readOnly` and `disabled` at event
time.

## Core types

`OtpCasing`, `OtpCharset`, `OtpController`, `OtpSelection`, `OtpSlot` and `OtpSnapshot` are
re-exported from [`@r5n/otp-core`](../core/api.md#state-types).

## Differences from the React Native package

| Topic               | `@r5n/otp-react`                                                                               | `react-native-otp-inputs`                                                                      |
| ------------------- | ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Hook                | `useOtp`                                                                                       | `useOtpInput`                                                                                  |
| Per-slot state      | `slots` (core `OtpSlot`), `state.display`                                                      | `cells` (`OtpInputCellState`), `displayChar`                                                   |
| Custom slot content | `render(slot, state)`                                                                          | `renderCell(state)`                                                                            |
| Styles              | data attributes and your CSS; `slotClassName`                                                  | style props (`cellStyle` and others) and default cells                                         |
| Caret               | anywhere: arrows, selection, middle edits                                                      | always at the end                                                                              |
| Ref                 | `select()`; `input` is the native `<input>`; no `isFocused()`                                  | `isFocused()`; `input` is the native `TextInput`; no `select()`                                |
| `autoComplete`      | `'one-time-code'` (default) or `'off'`                                                         | `'auto'` (default), its alias `'one-time-code'`, or `'off'`                                    |
| `direction`         | `'ltr'` (default), `'rtl'`, `'auto'` (the page's)                                              | `'ltr'` (default), `'rtl'`, `'auto'` (`I18nManager`)                                           |
| `mask`              | visual only, `''` means not masked; `type="password"` also hides the value from screen readers | visual only, `''` means not masked; `textInputProps={{ secureTextEntry: true }}` also hides it |
| Error state         | `aria-invalid` and `errorMessage`                                                              | accessibility value text and an announcement                                                   |
| Default label       | "One-time code, 6 digits"                                                                      | "One-time code, 6 digits"                                                                      |
| Text scaling        | the browser's zoom and font size                                                               | `maxFontSizeMultiplier`, default `2`                                                           |
| Clipboard           | the browser's paste; `setValue` for a button                                                   | paste, plus opt-in `clipboardAutofill`                                                         |
| Forms               | `name`, `form`, `required`, `autoSubmit`                                                       | none (React Native has no forms)                                                               |
