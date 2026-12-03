# React Native API reference

Everything `react-native-otp-inputs` exports, with defaults and platform notes. Every name below was
cross-checked against the package's built declarations (`lib/typescript/module/src/index.d.ts`), and
every example on this page is type-checked against the packed package.

| Export                                                                               | Kind                                   | Section                                         |
| ------------------------------------------------------------------------------------ | -------------------------------------- | ----------------------------------------------- |
| `OtpInput`                                                                           | component                              | [`OtpInput`](#otpinput)                         |
| `useOtpInput`                                                                        | hook                                   | [`useOtpInput`](#useotpinput)                   |
| `OtpInputProps`                                                                      | type                                   | [Props](#props)                                 |
| `OtpInputRef`                                                                        | type                                   | [Ref](#ref-otpinputref)                         |
| `UseOtpInputOptions`, `UseOtpInputResult`, `OtpDecorationProps`                      | types                                  | [`useOtpInput`](#useotpinput)                   |
| `OtpInputCellState`                                                                  | type                                   | [`OtpInputCellState`](#otpinputcellstate)       |
| `OtpClipboardProvider`                                                               | type                                   | [`OtpClipboardProvider`](#otpclipboardprovider) |
| `OtpInputAccessibilityTexts`                                                         | type                                   | [Accessibility](#accessibility)                 |
| `OtpInputDirection`, `OtpInputAutoComplete`                                          | types                                  | [Props](#props)                                 |
| `OtpTextInputProps`, `OtpTextInputRef`, `OtpHiddenInputProps`                        | types                                  | [Hidden input](#hidden-input)                   |
| `OtpCellProps`                                                                       | type                                   | [Rendering](#rendering)                         |
| `OtpCasing`, `OtpCharset`, `OtpController`, `OtpSelection`, `OtpSlot`, `OtpSnapshot` | types re-exported from `@r5n/otp-core` | [Core types](#core-types)                       |
| default export, `OtpInputsProps`, `OtpInputsRef`, `OtpLegacyClipboard`               | deprecated v7 wrapper                  | [Deprecated v7 API](#deprecated-v7-api)         |

## `OtpInput`

```tsx
import { useRef } from 'react';
import { OtpInput, type OtpInputRef } from 'react-native-otp-inputs';
import { verifyCode } from './api';

export function VerifyScreen() {
  const ref = useRef<OtpInputRef>(null);
  return (
    <OtpInput
      ref={ref}
      length={6}
      autoFocus
      onComplete={async (code) => {
        if (!(await verifyCode(code))) ref.current?.clear();
      }}
    />
  );
}
```

`OtpInput` renders a row (`View`) of cells and one hidden `TextInput` on top of them. The hidden
input is the only element that receives touches, text and screen-reader focus; the cells only show
its value. It is a `forwardRef` component, so `ref` works with object and callback refs.

## Props

`OtpInputProps` extends [`UseOtpInputOptions`](#useotpinput), so every option below also works with
the hook. `length` is the only required prop.

### Value and callbacks

| Prop           | Type                      | Default | Notes                                                                                                                                                                                                                                                                                                                                                                                                                              |
| -------------- | ------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `length`       | `number`                  | none    | Integer from 1 to 32. Anything else throws a `RangeError` from the component: `createOtpController: "length" must be an integer from 1 to 32, received <value>` on mount, the same with `update:` on a later change.                                                                                                                                                                                                               |
| `value`        | `string \| undefined`     | none    | Controlled value. A value the parent sets by itself is sanitised and never fires `onChange` or `onComplete`. A user edit fires `onChange` at once and is reverted on the next render unless the parent accepted it, as is or normalised (for example upper-cased).                                                                                                                                                                 |
| `defaultValue` | `string \| undefined`     | none    | Initial value when uncontrolled. Read once, sanitised, never fires callbacks.                                                                                                                                                                                                                                                                                                                                                      |
| `onChange`     | `(value: string) => void` | none    | Once per visible change, from the native event (never during render), so it may set state. Not called when the sanitised value is unchanged, for example after a rejected character.                                                                                                                                                                                                                                               |
| `onComplete`   | `(value: string) => void` | none    | Right after `onChange` whenever typing, paste, autofill, clipboard autofill or `ref.setValue()` produces a **different** complete value. When controlled, once the parent has accepted it: with the same value, or with the parent's normalised complete value, which `onComplete` then receives. Not if the parent keeps its previous value, and not for an unchanged value, `defaultValue` or a value the parent sets by itself. |

The latest callbacks are read at event time, so inline arrow functions are fine and never recreate
state. The rules are those of the core controller:
[callbacks](../core/concepts.md#callbacks-onchange-and-oncomplete) and
[controlled values](../core/concepts.md#controlled-and-uncontrolled-values).

**Controlled `onComplete` waits for the parent.** With `value`, a user edit that completes the code
calls `onChange` at once. `onComplete` follows when the next render passes the parent's answer back
as `value`:

| The parent's next `value`                                                          | Result                                                               |
| ---------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| the same complete code                                                             | `onComplete(code)`, once                                             |
| another complete code, normalised from it (upper-cased, spaces removed, `O` → `0`) | `onComplete` once, with the parent's value, which the cells now show |
| the value before the edit (the parent kept its state), an incomplete value         | the cells revert; no `onComplete`                                    |

If the user edits again before the parent answers, the pending completion is dropped. So a parent
is never asked to verify a code it did not accept. Two rules follow:

- Set the state **synchronously** inside `onChange` (`onChange={setCode}`, or
  `onChange={(next) => setCode(next.toUpperCase())}`). A parent that updates later (in a
  transition, a timer or an asynchronous store) sees the edit reverted and then re-applied, and
  the cells flicker. For case alone, the `casing` option does the same without a controlled parent.
- For asynchronous flows, leave the input uncontrolled and call `ref.setValue()` or `ref.clear()`
  when your data is ready. See [forms and validation](forms-and-validation.md#controlled-or-imperative).

### Characters

| Prop      | Type                                                             | Default      | Notes                                                                                                                                                                                                            |
| --------- | ---------------------------------------------------------------- | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `charset` | `'numeric' \| 'alphanumeric' \| 'alphabetic' \| 'any' \| RegExp` | `'numeric'`  | Applied to typing, paste, autofill, clipboard, `setValue`, `defaultValue` and `value`. A `RegExp` is tested against one code point and must not have the `g` or `y` flag (`TypeError`). Built-in sets are ASCII. |
| `casing`  | `'preserve' \| 'upper' \| 'lower'`                               | `'preserve'` | `'upper'` also sets `autoCapitalize="characters"` on the hidden input, so the keyboard already sends capitals.                                                                                                   |
| `groups`  | `readonly number[]`                                              | `[length]`   | Visual groups, for example `[3, 3]`. Positive integers that add up to `length` (`RangeError` otherwise). A separator is rendered between groups. Change `length` and `groups` in the same render.                |

Full-width and Arabic-Indic digits are converted to ASCII digits; whitespace, control and format
characters are dropped. Details: [character normalisation](../core/concepts.md#character-normalisation).

### Behaviour

| Prop             | Type                       | Default | Notes                                                                                                                                                                                                                                                                                                                                                                   |
| ---------------- | -------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `autoFocus`      | `boolean`                  | `false` | Focuses the input one animation frame after mount (deferred, so the keyboard also opens during navigation transitions). Ignored while `disabled`.                                                                                                                                                                                                                       |
| `disabled`       | `boolean`                  | `false` | Sets `editable={false}` and `accessibilityState.disabled`, fades the default cells to `opacity: 0.5`, and makes `ref.focus()` a no-op.                                                                                                                                                                                                                                  |
| `error`          | `boolean`                  | `false` | Applies the error styles to every cell, adds the error text to the accessibility value, and announces it when it turns on (not when it is already on at mount). Turn it off when the user edits, so the next wrong code is announced too.                                                                                                                               |
| `mask`           | `boolean \| string`        | `false` | `true` shows `•` in filled cells, a non-empty string shows that string; `''` means not masked. Visual only: the value is unchanged and the hidden input is not a password field, so the typing echo and screen readers can still speak the characters; `textInputProps={{ secureTextEntry: true }}` protects them (see [accessibility](accessibility.md#masked-codes)). |
| `placeholder`    | `string`                   | none    | Shown in empty cells. A string with exactly `length` characters gives each cell its own character (`'000000'`); any other string is shown whole in every empty cell (`'-'`).                                                                                                                                                                                            |
| `direction`      | `'ltr' \| 'rtl' \| 'auto'` | `'ltr'` | Layout of the row. `'rtl'` puts the first character in the right-most cell; `'auto'` follows `I18nManager.isRTL`. The value is always in reading order.                                                                                                                                                                                                                 |
| `blurOnComplete` | `boolean`                  | `false` | Blurs the input (closing the keyboard) right after `onComplete`. The component never dismisses the keyboard otherwise.                                                                                                                                                                                                                                                  |

### Autofill and keyboard

| Prop                | Type                                 | Default                                          | Notes                                                                                                                                                                                                                                                       |
| ------------------- | ------------------------------------ | ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `autoComplete`      | `'auto' \| 'one-time-code' \| 'off'` | `'auto'`                                         | `'auto'` offers SMS codes: iOS `textContentType="oneTimeCode"`, Android `autoComplete="one-time-code"` (React Native maps it to the `sms-otp` autofill hint). `'one-time-code'` is an alias of `'auto'`, the value `@r5n/otp-react` uses. `'off'` opts out. |
| `keyboardType`      | `TextInputProps['keyboardType']`     | `'number-pad'` for `'numeric'`, else `'default'` | A keyboard is only a hint: pasted and autofilled text is always filtered by `charset`. Set it yourself for a `RegExp` charset.                                                                                                                              |
| `clipboardAutofill` | `false \| OtpClipboardProvider`      | `false`                                          | Opt-in reading of a code copied in another app. The package never reads the clipboard without it and never writes to it. See [`OtpClipboardProvider`](#otpclipboardprovider).                                                                               |

### Accessibility

| Prop                 | Type                         | Default                                                                                                 | Notes                                                                                                                                                                 |
| -------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `accessibilityLabel` | `string`                     | `'One-time code, 6 digits'` (`letters` for `'alphabetic'`, `characters` for the other non-numeric sets) | Label of the hidden input. Falls back to `textInputProps.accessibilityLabel`, then to the default. Never the test ID. The default is the same as in `@r5n/otp-react`. |
| `accessibilityHint`  | `string`                     | none                                                                                                    | Falls back to `textInputProps.accessibilityHint`.                                                                                                                     |
| `accessibilityTexts` | `OtpInputAccessibilityTexts` | English texts below                                                                                     | Announcements and the progress text, for localisation.                                                                                                                |

`OtpInputAccessibilityTexts`:

| Field      | Type                                         | Default                                | Used for                                                                                                    |
| ---------- | -------------------------------------------- | -------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `complete` | `string \| false`                            | `'Code complete'`                      | Announced after every `onComplete`. `false` (or `''`) turns it off.                                         |
| `error`    | `string \| false`                            | `'Incorrect code'`                     | Announced when `error` turns from `false` to `true`, and part of the accessibility value while it stays on. |
| `progress` | `(filled: number, length: number) => string` | `` `${filled} of ${length} entered` `` | Progress part of the accessibility value (iOS).                                                             |

Announcements are queued behind speech in progress on iOS. The accessibility value differs per
platform:

- iOS: VoiceOver reads it instead of the field's text, for example `1 2 3, 3 of 6 entered`; with
  `mask` only `3 of 6 entered`; with `error` `Incorrect code, 1 2 3, 3 of 6 entered`.
- Android: React Native appends it to the field's content description, which TalkBack reads with
  the field's own text, so it holds only the error text while `error` is on, and nothing otherwise.

More in [accessibility](accessibility.md).

### Styling

| Prop                    | Type                   | Default     | Notes                                                                                                    |
| ----------------------- | ---------------------- | ----------- | -------------------------------------------------------------------------------------------------------- |
| `style`                 | `StyleProp<ViewStyle>` | none        | The row. Merged after `{ flexDirection: 'row', alignItems: 'center', gap: 8, direction }`.               |
| `cellStyle`             | `StyleProp<ViewStyle>` | none        | Every cell.                                                                                              |
| `filledCellStyle`       | `StyleProp<ViewStyle>` | none        | Cells that hold a character.                                                                             |
| `focusedCellStyle`      | `StyleProp<ViewStyle>` | none        | The active cell while the input is focused (the last cell once the code is complete).                    |
| `errorCellStyle`        | `StyleProp<ViewStyle>` | none        | Every cell while `error` is set.                                                                         |
| `cellTextStyle`         | `StyleProp<TextStyle>` | none        | The character in a default cell.                                                                         |
| `placeholderTextColor`  | `ColorValue`           | `'#8E8E93'` | Colour of placeholder characters, applied after `cellTextStyle`. `PlatformColor` works.                  |
| `separatorStyle`        | `StyleProp<ViewStyle>` | none        | The spacer between two groups.                                                                           |
| `maxFontSizeMultiplier` | `number`               | `2`         | Largest font scale of the default cell text (Dynamic Type, Android font size): 200%, as WCAG 1.4.4 asks. |

Cell styles are applied in this order, later entries winning: built-in cell, disabled, `cellStyle`,
`filledCellStyle`, built-in focused border plus `focusedCellStyle`, built-in error border plus
`errorCellStyle`. The built-in values:

| Part          | Style                                                                                                                                                 |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cell          | `width: 44`, `flexShrink: 1`, `minHeight: 52`, `paddingHorizontal: 8`, `borderWidth: 1`, `borderRadius: 8`, `borderColor: '#8E8E93'`, centred content |
| Focused cell  | `borderColor: '#007AFF'`                                                                                                                              |
| Error cell    | `borderColor: '#FF3B30'`                                                                                                                              |
| Disabled cell | `opacity: 0.5`                                                                                                                                        |
| Cell text     | `fontSize: 24`, `fontWeight: '600'`, `fontVariant: ['tabular-nums']`; the colour is the platform default                                              |
| Separator     | `minWidth: 8`, centred content                                                                                                                        |

Default cells prefer 44 pt and shrink when the row is narrower, so 8 cells fit a 375 pt screen; a
`width` or `flex` in `cellStyle` wins. At the largest text sizes, 7 or more cells on a narrow screen
can overflow their cells: lower `maxFontSizeMultiplier` or size the cells in `cellStyle`. See
[styling](styling.md) for recipes.

### Rendering

| Prop              | Type                                      | Default | Notes                                                                                                                                                                                                     |
| ----------------- | ----------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `renderCell`      | `(state: OtpInputCellState) => ReactNode` | none    | Replaces the content of every cell. The cell styles, `cellTextStyle`, `placeholderTextColor` and `maxFontSizeMultiplier` are then not applied: style your own content.                                    |
| `renderSeparator` | `(groupIndex: number) => ReactNode`       | none    | Content of the spacer between groups; `groupIndex` is the group before it.                                                                                                                                |
| `cellProps`       | `OtpCellProps`                            | none    | Extra props for the `View` of every cell: `ViewProps` without `children`, `style`, `testID`, `pointerEvents`, `aria-hidden`, `accessible`, `accessibilityElementsHidden` and `importantForAccessibility`. |

Cells and separators are wrapped with `pointerEvents="none"`, `accessibilityElementsHidden` and
`importantForAccessibility="no-hide-descendants"`. `OtpCellProps` leaves out the props that would
expose the cells to touches or screen readers; passed anyway (from JavaScript or through a cast),
they are dropped with a development warning. Cells are
memoised on the fields of their state and on the props above, compared by reference, so typing
re-renders only the cells whose state changed. Keep `renderCell`, `cellProps` and the style props
stable (a module-level function or `useCallback`, `StyleSheet.create`) to benefit from it.

### Hidden input

| Prop             | Type                        | Default | Notes                                                                                                                                |
| ---------------- | --------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `textInputProps` | `OtpTextInputProps`         | none    | Extra props for the hidden `TextInput`: `TextInputProps` without the managed props listed below the table.                           |
| `testID`         | `string`                    | none    | Test ID of the hidden input (falls back to `textInputProps.testID`). Cells get `` `${testID}-cell-${index}` ``; separators get none. |
| `onFocus`        | `TextInputProps['onFocus']` | none    | Called after the component records the focus. `textInputProps.onFocus` is also called.                                               |
| `onBlur`         | `TextInputProps['onBlur']`  | none    | Called after the component records the blur. `textInputProps.onBlur` is also called.                                                 |

`OtpTextInputProps` leaves out the props the component manages or that would break paste, autofill
or screen readers on the hidden input: `value`, `defaultValue`, `maxLength`, `selection`,
`editable`, `readOnly`, `caretHidden`, `contextMenuHidden`, `pointerEvents`, `selectTextOnFocus`,
`clearTextOnFocus` and `inputMode`. TypeScript rejects them; passed anyway (from JavaScript or
through a cast), they are dropped with a development warning.

The other `textInputProps` are merged over the component's own input props and under the props it
must control. `onChangeText` and `onSelectionChange` from `textInputProps` are called after the
component has handled the event. `textInputProps.accessibilityState` is merged with `disabled`, and
`textInputProps.style` is merged **before** the functional style below, which wins for position,
insets, opacity, colours and font size. Other style properties (`display`, `width`, `transform`)
still apply: avoid them.

What the component sets on the hidden input:

| Prop                                 | iOS                                                                                                                                            | Android                                             |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| `value`                              | the sanitised value (controlled)                                                                                                               | same                                                |
| `maxLength`                          | never set: native truncation would cut pasted SMS text                                                                                         | same                                                |
| `autoComplete`                       | `'one-time-code'`, or `'off'`                                                                                                                  | `'one-time-code'` (mapped to `sms-otp`), or `'off'` |
| `textContentType`                    | `'oneTimeCode'`, or `'none'` with `autoComplete="off"`                                                                                         | not set                                             |
| `importantForAutofill`               | not set                                                                                                                                        | `'no'` with `autoComplete="off"`                    |
| `keyboardType`                       | from `keyboardType` or `charset`                                                                                                               | same                                                |
| `autoCorrect`, `spellCheck`          | `false`                                                                                                                                        | `false`                                             |
| `autoCapitalize`                     | `'characters'` for `casing: 'upper'`, else `'none'`                                                                                            | same                                                |
| `allowFontScaling`                   | `false`                                                                                                                                        | `false`                                             |
| `enterKeyHint`                       | `'done'`: a floating Done button over the number pad, the only way to close it; override with `textInputProps={{ enterKeyHint: ... }}`         | `'done'`                                            |
| `selectionColor`                     | `'transparent'`                                                                                                                                | `'transparent'`                                     |
| `smartInsertDelete`                  | `false`                                                                                                                                        | not set                                             |
| `cursorColor`, `disableFullscreenUI` | not set                                                                                                                                        | `'transparent'`, `true`                             |
| `editable`                           | `!disabled`                                                                                                                                    | same                                                |
| `style`                              | `position: 'absolute'`, all insets `0`, `opacity: 0.02`, transparent `color` and `backgroundColor`, `fontSize: 1`, `includeFontPadding: false` | same                                                |

Never set on it: `maxLength`, `inputMode`, `secureTextEntry`, `caretHidden`, `contextMenuHidden`,
`selectTextOnFocus`, a controlled `selection`, `pointerEvents`. Each one breaks paste, autofill or
the long-press menu on at least one platform; the reasons are in the
[platform notes](../platform-notes/react-native.md). Apart from the managed props above, you can
still override the component's choices through `textInputProps` (for example
`keyboardType="visible-password"`), at the cost of those guarantees. (The deprecated default export
sets `secureTextEntry` on Android when you pass its v7 prop.) `secureTextEntry` is allowed as
an explicit opt-in with real costs: see [masked codes](accessibility.md#masked-codes).

## Ref: `OtpInputRef`

| Method           | Notes                                                                                                                                                                                                                                                                                        |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `focus()`        | Focuses the hidden input. No-op while `disabled`.                                                                                                                                                                                                                                            |
| `blur()`         | Blurs it, which closes the keyboard.                                                                                                                                                                                                                                                         |
| `clear()`        | Empties the value and fires `onChange('')` (nothing when it was already empty). Never touches the clipboard. Focus is kept.                                                                                                                                                                  |
| `setValue(text)` | Sets the value as if the user had entered it: fires `onChange` and, for a different complete code, `onComplete` (when controlled, once the parent accepts it, as is or normalised). Accepts `''`, text that holds a code, or a bare partial code; ignores anything else.                     |
| `getValue()`     | The current value.                                                                                                                                                                                                                                                                           |
| `isFocused()`    | Whether the hidden input has focus, as reported by its focus and blur events.                                                                                                                                                                                                                |
| `input`          | Read-only property: the hidden native `TextInput` (`OtpTextInputRef \| null`), for measuring or for native methods the component does not wrap. `null` before mount and after unmount; read it when you use it rather than keeping it. Same name as `OtpInputRef.input` in `@r5n/otp-react`. |

`setValue` is not silent, unlike a controlled `value` (see
[forms and validation](forms-and-validation.md#controlled-or-imperative)). It accepts:

- `''`, which clears;
- text in which `extractCode` finds a code, so an SMS body can be passed as it is
  (`setValue('<#> Your code is 482193 FA+9qCX9VSu')` sets `482193`);
- a bare code or partial code: only valid characters, spaces and separators (`'12'`, `'123 456'`).

Anything else is ignored: the value stays and no callback fires. An SMS listener that reports
`'Timeout Error.'` or `'Error: 15'` therefore cannot wipe or replace what the user typed. The exact
rules are in [core concepts](../core/concepts.md#controlled-and-uncontrolled-values).

The caret always stays at the end of the value: typing appends, Backspace removes the last
character, whichever cell was pressed. A long-press Select All followed by Paste or typing
replaces the selection.

`input` gives the native field itself. The component owns its value, selection and managed props:
change those through the methods above, not on the instance. For example, to tell a
keyboard-avoiding layout where the code field is on screen when it gains focus:

```tsx
import { useRef } from 'react';
import { OtpInput, type OtpInputRef } from 'react-native-otp-inputs';

type Frame = { y: number; height: number };

export function MeasuredCode({ onFrame }: { onFrame: (frame: Frame) => void }) {
  const otp = useRef<OtpInputRef>(null);
  const measure = () => {
    otp.current?.input?.measureInWindow((_x, y, _width, height) => onFrame({ y, height }));
  };
  return <OtpInput ref={otp} length={6} onFocus={measure} />;
}
```

The deprecated default export's `OtpInputsRef` keeps v7's methods only (`reset`, `focus`) and has
no `input`.

## `useOtpInput`

```ts
// illustrative: signature
function useOtpInput(options: UseOtpInputOptions): UseOtpInputResult;
```

The behaviour of `OtpInput` without its layout. `UseOtpInputOptions` holds every prop from
[Value and callbacks](#value-and-callbacks) to [Hidden input](#hidden-input) above, except the
styling and rendering props. `UseOtpInputResult` holds the ref methods plus:

| Field                                                         | Type                                                            | Notes                                                                                                                                                                                                                                                 |
| ------------------------------------------------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `inputProps`                                                  | `OtpHiddenInputProps`                                           | Spread onto a `TextInput` rendered **last** in the row, so it covers the cells. Includes `ref`, `value`, handlers, autofill props and the functional style.                                                                                           |
| `cells`                                                       | `readonly OtpInputCellState[]`                                  | One frozen entry per cell with `mask`, `placeholder`, `error` and `disabled` applied. Entries are new objects after every change: compare fields, not objects.                                                                                        |
| `decorationProps`                                             | `OtpDecorationProps`                                            | Frozen `{ pointerEvents: 'none', accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' }`. Spread it onto every custom cell and separator, so the hidden input stays the only element touches and screen readers reach. |
| `rowStyle`                                                    | `ViewStyle`                                                     | `{ flexDirection: 'row', direction }` for the row.                                                                                                                                                                                                    |
| `pressableProps`                                              | `{ onPress: () => void; disabled: boolean; accessible: false }` | For a `Pressable` around custom cells when the input does not cover them.                                                                                                                                                                             |
| `snapshot`                                                    | `OtpSnapshot`                                                   | The core state: `value`, `selection`, `isFocused`, `isComplete`, `slots`, `options`.                                                                                                                                                                  |
| `controller`                                                  | `OtpController`                                                 | The core controller, for advanced use.                                                                                                                                                                                                                |
| `focus`, `blur`, `clear`, `setValue`, `getValue`, `isFocused` | functions                                                       | As on [`OtpInputRef`](#ref-otpinputref).                                                                                                                                                                                                              |
| `input`                                                       | `OtpTextInputRef \| null`                                       | The hidden native `TextInput` once `inputProps` is rendered, as on [`OtpInputRef`](#ref-otpinputref).                                                                                                                                                 |

A complete example is in [headless hook](headless-hook.md).

## `OtpInputCellState`

What `renderCell` and `useOtpInput().cells` receive. Every field is a primitive.

| Field                             | Type      | Notes                                                                                  |
| --------------------------------- | --------- | -------------------------------------------------------------------------------------- |
| `index`                           | `number`  | Position from 0, in reading order.                                                     |
| `char`                            | `string`  | The character, `''` when empty. **Not masked**: render `displayChar` to honour `mask`. |
| `displayChar`                     | `string`  | What the default cell shows: the character, the mask, the placeholder or `''`.         |
| `isFilled`                        | `boolean` | The cell holds a character.                                                            |
| `isActive`                        | `boolean` | The caret is on this cell while the input is focused.                                  |
| `isPlaceholder`                   | `boolean` | `displayChar` is the placeholder.                                                      |
| `isMasked`                        | `boolean` | `mask` is on.                                                                          |
| `isError`                         | `boolean` | `error` is on.                                                                         |
| `isDisabled`                      | `boolean` | `disabled` is on.                                                                      |
| `groupIndex`                      | `number`  | Index of the group the cell belongs to.                                                |
| `isFirstInGroup`, `isLastInGroup` | `boolean` | Position within its group.                                                             |

## `OtpClipboardProvider`

```ts
// illustrative: declared shape
interface OtpClipboardProvider {
  getString(): Promise<string>;
  hasString?: (() => Promise<boolean>) | undefined;
  intervalMs?: number | undefined;
}
```

| Field        | Notes                                                                                                                                                        |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `getString`  | Reads the clipboard text. The component only reads; nothing is ever written.                                                                                 |
| `hasString`  | Optional check run before each read. Returning `false` skips the read, which avoids the iOS paste prompt when the clipboard has no text.                     |
| `intervalMs` | Also read every `intervalMs` milliseconds while the input is focused and incomplete. Without it, reads happen only on focus and on return to the foreground. |

`@react-native-clipboard/clipboard`'s default export fits as it is; for `expo-clipboard` pass
`{ getString: Clipboard.getStringAsync, hasString: Clipboard.hasStringAsync }`. The exact rules
(baseline at mount, each clipboard text considered once, only while focused and incomplete) are in
[autofill and clipboard](autofill-and-clipboard.md#clipboard-autofill). A new provider object on
every render is fine: only switching it on or off, or changing `intervalMs`, restarts it.

## Core types

`OtpCasing`, `OtpCharset`, `OtpController`, `OtpSelection`, `OtpSlot` and `OtpSnapshot` are
re-exported from [`@r5n/otp-core`](../core/api.md#state-types) so that `useOtpInput` results can be
typed without a second import. `snapshot.options` is the core `ResolvedOtpOptions`.

## Deprecated v7 API

The default export is the v7-compatible wrapper, kept for one major version and warning once in
development. `OtpInputsProps` and `OtpInputsRef` are its props and ref types (`reset()`, `focus()`),
and `OtpLegacyClipboard` is the shape of its new `clipboard` prop (`getString` and optional
`hasString`). It ignores nine v7 props that would break the single input, with one development
warning: `selectTextOnFocus`, `clearTextOnFocus`, `caretHidden`, `contextMenuHidden`, `maxLength`,
`value`, `selection`, `pointerEvents` and `inputMode`. Every v7 prop and how it maps is in the
[migration guide](../migration/v7-to-v8.md#prop-by-prop).

## Development warnings

The component warns in development (`__DEV__`) about a `value` without `onChange`, a switch between
controlled and uncontrolled, managed props passed through `textInputProps` or `cellProps`, clipboard
reads that fail or hang, and the v7 wrapper. Each message and its fix is listed in
[troubleshooting](troubleshooting.md#warnings-in-development).
