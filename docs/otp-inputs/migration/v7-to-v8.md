# Migrating from v7 to v8

> The prop table below was written from the v8 compatibility wrapper's source
> (`packages/otp-react-native/src/legacy.tsx`) and the v7 source at tag 7.4.0. Behaviour is
> covered by the package's `bun test` suite, run against a `react-native` test double with React
> Native 0.86.3 (React 19.2.9) and with 0.88.1 (React 19.3), and by a type check against the real
> React Native types of both. v8 was smoke-tested on the iOS Simulator (iOS 27.1) and on an Android
> emulator (API 35, Pixel 7), both in Expo Go (debug builds), and in unit tests. Release builds,
> physical devices, Samsung Keyboard/SwiftKey, hardware keyboards, TalkBack gestures and focus
> order, TalkBack speech inside a secure field (inconclusive), VoiceOver, real SMS autofill, API
> levels other than 35 and the Android clipboard read on window focus outside Expo Go are not
> verified. See
> [known differences to verify](#known-differences-to-verify-on-a-device). Every v8
> snippet on this page is type-checked against the packed package.

## The package has a new name

v8 is published as **`@r5n/otp-react-native`**. The old name, `react-native-otp-inputs`, stays on
npm at 7.4.0 and gets no further versions: this project cannot publish to it. Upgrading starts
with a change of package:

```sh
npm uninstall react-native-otp-inputs
npm install @r5n/otp-react-native
```

Then change the import path in your code. Nothing else is needed to keep a v7 screen running; see
path A below.

## Why v8

v7 rendered one `TextInput` per digit and moved the focus from box to box as you typed. Most of its
open issues came from that design: focus jumping, keyboards closing between digits, iOS autofill
landing in the first box, paste that worked on one platform only. It also polled the clipboard
every second and needed `@react-native-clipboard/clipboard`.

v8 renders **one** invisible `TextInput` over the visible cells. The native field receives typing,
paste, autofill and screen-reader focus, and the cells only draw its value. The rules for what a
change means (filter characters, find a code in a pasted SMS, decide when the code is complete)
live in a framework-independent package, [`@r5n/otp-core`](../core/overview.md), which also drives
the new React web adapter. v8 has no native code and no native peer dependency, so it runs in
Expo Go.

| Issue | Problem in v7                                     | v8                                                                                                                           |
| ----- | ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| #322  | Caret and focus jump between boxes                | one input, the caret stays at the end                                                                                        |
| #321  | Outdated clipboard library                        | no clipboard dependency; bring your own provider                                                                             |
| #320  | "Cannot update a component while rendering"       | callbacks fire from input events, never during render                                                                        |
| #319  | Cannot style the focused box                      | `focusedCellStyle`, or `renderCell` with `isActive`                                                                          |
| #315  | Cannot use a custom cell component                | `renderCell`, `renderSeparator`, `cellProps`, `useOtpInput`                                                                  |
| #310  | Cannot restrict input to digits                   | `charset` (default `'numeric'`) on every input path                                                                          |
| #306  | Touch area smaller than the boxes                 | the input covers the whole row                                                                                               |
| #305  | Cannot style boxes that hold a value              | `filledCellStyle`, or `renderCell` with `isFilled`                                                                           |
| #304  | Input loses focus right after focusing            | no focus moves while typing; only the deprecated default export dismisses the keyboard, on completion                        |
| #302  | iOS paste breaks the layout                       | one controlled input, no `setNativeProps`                                                                                    |
| #300  | No callback when the code is complete             | `onComplete`                                                                                                                 |
| #297  | Deleting a middle digit shifts the others         | partly: one contiguous value edited at the end, as in a text field; codes with holes are not supported (below)               |
| #293  | Prop types are not exported                       | every public type is exported and checked in CI                                                                              |
| #276  | No way to use the Android SMS User Consent API    | `ref.setValue(smsText)` and a [recipe](../react-native/autofill-and-clipboard.md#android-sms-retriever-and-sms-user-consent) |
| #269  | Crash: `getString` of undefined                   | no clipboard import; provider errors are caught                                                                              |
| #268  | iOS autofill fills only the first box             | one input with the one-time-code hint                                                                                        |
| #265  | Keyboard closes when typing in the second box     | no per-box `maxLength`, no focus moves                                                                                       |
| #260  | Cannot paste on Android                           | one input without native `maxLength`                                                                                         |
| #259  | The previous code is picked up from the clipboard | clipboard reading is opt-in and ignores what was there at the start, with one limit (below)                                  |

#259 is addressed with one limit. Clipboard autofill takes its baseline from the first read, and an
empty answer counts as a baseline. Where the system withholds the clipboard at that moment (Android
10 and later give it only to the app that has focus), a code copied long before can still be filled
in once. This has not been run on an Android 10 device; the workaround is in
[an old code still fills in](../react-native/autofill-and-clipboard.md#an-old-code-still-fills-in).

#297 is addressed in part. It also asked to clear only the focused box and leave a gap (clearing
digit 3 of 6 and keeping digits 4 to 6 in place). v8 keeps one contiguous value, like a text
field, and has no holes; see the [FAQ](../faq.md#can-i-clear-one-box-and-leave-a-gap).

## Choose a path

| Path                                              | Effort                                     | Result                                                    |
| ------------------------------------------------- | ------------------------------------------ | --------------------------------------------------------- |
| [A: change nothing](#path-a-change-nothing)       | upgrade, then read the list of differences | v7 props keep working; deprecated, removed in v9          |
| [B: move to `OtpInput`](#path-b-move-to-otpinput) | rename props, decide on the new defaults   | the supported API with digits-only, `onComplete` and more |

You can do A first and B screen by screen. Both exports live in the same package.

## Path A: change nothing

`import OtpInputs from '@r5n/otp-react-native'` still works and accepts every v7 prop. It is a
thin wrapper around `OtpInput` that keeps v7's defaults: 4 boxes, **any character**, the phone pad,
the `otpInput` test ID base, v7's container style, and `Keyboard.dismiss()` once the code is
complete. Some screens still render differently; see
[things that look different after upgrading](#things-that-look-different-after-upgrading). In
development it prints once:

```text
@r5n/otp-react-native: the default export (the v7 API) is deprecated and will be removed in the next major version. Use `import { OtpInput } from '@r5n/otp-react-native'`; see the migration guide. Clipboard autofill is now off unless you pass a `clipboard` provider.
```

What is different even when you change nothing:

1. **Clipboard autofill is off** unless you pass the new `clipboard` prop. v7 polled the clipboard
   every 1000 ms by default on Android and on iOS before 14. Passing `clipboard` turns it on
   (`autofillFromClipboard={false}` still turns it off); without `autofillListenerIntervalMS` it
   reads on focus and when the app returns to the foreground, not on a timer. If you pass
   `autofillFromClipboard` or `autofillListenerIntervalMS` without `clipboard`, it warns once:

   ```text
   @r5n/otp-react-native: autofillFromClipboard needs a clipboard provider since v8, which has no native dependencies. Pass `clipboard={Clipboard}` (from @react-native-clipboard/clipboard) or `clipboard={{ getString: Clipboard.getStringAsync, hasString: Clipboard.hasStringAsync }}` (expo-clipboard).
   ```

2. **The clipboard is never written.** v7's `reset()` called `Clipboard.setString('')`; v8's
   `reset()` only empties the value, and calls `handleChange('')` as v7 did, also when the value
   was already empty.
3. **`handleChange`** is called once per change, from the input event or an effect, never during
   render (#320), and no longer defaults to `console.log`.
4. **`defaultValue` works as in v7**: it is shown at mount and reported once through
   `handleChange`, and every later non-empty value is applied as if the user had entered it, which
   is how v7 apps filled the code from an SMS listener. A value equal to the last one applied is
   ignored, so passing `handleChange`'s code back as `defaultValue` does not loop, and an empty
   `defaultValue` leaves the field alone (call `ref.current?.reset()` to empty it). Unlike v7, a later
   value that completes the code also dismisses the keyboard, as typing does.
5. **Pasted and autofilled text** is searched for a code: "Your code is 1234" fills `1234`. v7 put
   the first N characters into the boxes. With the wrapper's `charset: 'any'`, letters and symbols
   typed one by one are still accepted; whitespace and control characters are dropped.
6. **The keyboard is dismissed when the code becomes complete**, by typing, paste or autofill. v7
   also dismissed it on any multi-character input, even an incomplete one.
7. **One input instead of N.** Tapping any box focuses the same field with the caret at the end:
   Backspace removes the last character, not the one in the tapped box. `ref.current?.focus()`
   focuses that field.
8. **`focusStyles`** applies to the active box (the next one to fill, or the last one when the code
   is complete) while the field has focus. In v7 it applied to whichever box had focus.
9. **Box look.** As soon as you pass `inputContainerStyles`, `inputStyles` or `focusStyles`, the
   boxes have no look of their own, as in v7: only your styles apply. Without any of them, the
   boxes get v8's default look: a 1 pt grey border with rounded corners, blue on the active box,
   44 pt wide (narrower in a narrow row), at least 52 pt high, and 24 pt text, dark in the light
   colour scheme and white in the dark one.
10. **`isRTL`** sets the row's layout direction instead of reversing the boxes, with the same
    result as v7 in left-to-right and right-to-left apps; see
    [right-to-left](#right-to-left-isrtl). The value is still in reading order.
11. **`secureTextEntry`** masks the boxes with `•` on both platforms. On Android the hidden field
    is also a real secure field, as in v7.4.0, so accessibility services get bullets instead of the
    code (the emulator showed bullets only; what TalkBack speaks was not captured); the default
    `'phone-pad'` keyboard becomes `'number-pad'` there, because Android has no secure phone
    keyboard. On iOS it is mask-only: a secure field is cleared when typing
    resumes after a refocus, which with one input would erase the whole code, and can bring up the
    Strong Password UI. So on iOS the keyboard's typing echo can still speak the characters; see
    [masked codes](../react-native/accessibility.md#masked-codes).
12. **`editable={false}`** and **`readOnly`** disable the field. The boxes fade only with v8's
    default look; under `inputContainerStyles`, `inputStyles` or `focusStyles` they look the same
    as enabled boxes, so add your own disabled style, for example
    `inputContainerStyles={[styles.box, !editable && { opacity: 0.5 }]}`.
13. **Text props.** `placeholderTextColor` colours the placeholder in the boxes,
    `maxFontSizeMultiplier` caps the box text's font scaling, and `allowFontScaling={false}` turns
    that scaling off. Other `TextInput` props, such as `selectionColor` or `onKeyPress`, reached each
    box in v7 and now reach the invisible field, so the visual ones have no visible effect.
14. **Ignored props.** `selectTextOnFocus`, `clearTextOnFocus`, `caretHidden`, `contextMenuHidden`,
    `maxLength`, `value`, `selection`, `pointerEvents` and `inputMode` would break the single field
    and have no effect. Passing any of them warns once, for example:

    ```text
    @r5n/otp-react-native: ignored v7 props (no effect in v8): selectTextOnFocus, maxLength.
    ```

15. **`autoComplete`**: `'off'` turns one-time-code autofill off; any other value turns it on.
16. **Test IDs and accessibility labels** changed; see [below](#test-ids-and-accessibility-labels).
17. **Peer dependencies**: React Native 0.86 or later and React 19.2.3 or later;
    `@react-native-clipboard/clipboard` is no longer required.
18. **`numberOfInputs`** must be a whole number from 1 to 32. Anything else (`0`, `4.5`, `40`)
    throws a `RangeError` that names `numberOfInputs`, when the component renders.
19. **Types.** v7's own example declared `useRef<OtpInputsRef>()`. With `@types/react` 19,
    `useRef` needs an argument: write `useRef<OtpInputsRef>(null)`, and call methods with `?.`
    (`ref.current?.reset()`), which `strict` TypeScript requires for a ref that can be `null`.

Before (v7), and unchanged on v8 with path A, except that the clipboard needs the new prop:

```tsx
import Clipboard from '@react-native-clipboard/clipboard';
import { useRef } from 'react';
import { Button, View } from 'react-native';
import OtpInputs, { type OtpInputsRef } from '@r5n/otp-react-native';

export function LegacyScreen() {
  const ref = useRef<OtpInputsRef>(null);
  return (
    <View>
      <OtpInputs
        ref={ref}
        numberOfInputs={6}
        handleChange={(code) => console.log(code)}
        autofillFromClipboard
        clipboard={Clipboard}
        inputContainerStyles={{ borderBottomWidth: 2 }}
        focusStyles={{ borderColor: 'blue' }}
      />
      <Button title="Reset" onPress={() => ref.current?.reset()} />
    </View>
  );
}
```

## Things that look different after upgrading

The wrapper keeps v7's props, but these changes show on screen without any warning. Most apply to
path A; the import and web items apply to both paths.

| Change                                                                                                                                                                                                                                                          | Remedy                                                                                                                                                                                       |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`style` is merged, not replaced.** v7 used your `style` instead of its container style. v8 merges it over a base row (`flexDirection: 'row'`, `alignItems: 'center'`, `gap: 8`), so the boxes gain 8 pt gaps and stay in a row even if your style omitted it. | Add `gap: 0` to your `style` if your boxes already have margins, and set `alignItems` if you relied on another value.                                                                        |
| **`inputStyles` styles a `Text`.** v7 applied it to each box's `TextInput`, which centres its text vertically. A `width` or `height` set there now sizes a text element whose digit sits at the top.                                                            | Move sizes, borders and backgrounds to `inputContainerStyles`, add `alignItems: 'center'` and `justifyContent: 'center'` there, and keep only font and colour in `inputStyles`.              |
| **A `placeholder` of exactly N characters is split** one character per box (`placeholder="0000"` with 4 boxes shows `0` in each). v7 showed the whole string in every box. Other lengths still show whole in each box.                                          | Usually what you wanted; pass one character (`placeholder="0"`) to repeat it.                                                                                                                |
| **Text scaling is capped at 200%.** Without `maxFontSizeMultiplier`, the box text grows at most to twice its size with the system text size. v7 did not cap it.                                                                                                 | Pass `maxFontSizeMultiplier={0}` for no cap, as in v7, or another cap.                                                                                                                       |
| **The whole container takes taps.** The wrapper keeps v7's `flex: 1` container, and the invisible input fills it, so taps and long-presses anywhere in that area (which can be much taller than the boxes) focus the code field.                                | Pass `style={{ justifyContent: 'space-between' }}`: it replaces the `flex: 1` container and keeps v7's spacing, or give the parent a fixed height.                                           |
| **Passing `clipboard` turns autofill on for iOS 14+ too**, which v7 kept off there. The first read happens when the screen mounts, even unfocused, so the iOS paste prompt can appear on screen entry.                                                          | Keep v7's behaviour with `clipboard={Platform.OS === 'android' ? Clipboard : undefined}`.                                                                                                    |
| **Disabled boxes do not fade under v7 style props**: with `inputContainerStyles`, `inputStyles` or `focusStyles`, only your styles apply.                                                                                                                       | Add a disabled style yourself (item 12 above).                                                                                                                                               |
| **`secureTextEntry` is a secure field on Android only.** iOS shows the mask but keeps an ordinary field (see item 11), so VoiceOver's typing echo can speak the digits; on Android the keyboard is the number pad instead of the phone pad.                     | To protect the digits on iOS too, move to `OtpInput` and pass `textInputProps={{ secureTextEntry: true }}`, with the costs in [masked codes](../react-native/accessibility.md#masked-codes). |
| **Deep imports fail.** v7 shipped its sources, so `react-native-otp-inputs/src/types` and `react-native-otp-inputs/lib/...` resolved. v8's `exports` field rejects every path but the package root.                                                             | Import from `'react-native-otp-inputs'`: every public type is exported there, `OtpInputsRef` and `OtpInputsProps` included.                                                                  |
| **React Native Web is no longer tested.** v7 ran there; v8 is not checked on it.                                                                                                                                                                                | For web screens use [`@r5n/otp-react`](../react/getting-started.md), which is built and tested for React DOM.                                                                                |

### Right-to-left (`isRTL`)

v7 reversed the boxes inside a row, and React Native mirrors rows in right-to-left apps, so the
result depended on both. The wrapper reproduces each case by setting the row's direction to
`'rtl'` when `isRTL` differs from `I18nManager.isRTL`, and `'ltr'` otherwise:

| App direction (`I18nManager.isRTL`) | `isRTL` | First character, v7 and wrapper |
| ----------------------------------- | ------- | ------------------------------- |
| left to right                       | `false` | left                            |
| left to right                       | `true`  | right                           |
| right to left                       | `false` | right                           |
| right to left                       | `true`  | left                            |

So the common v7 pattern `isRTL={I18nManager.isRTL}` keeps the first character on the left in
every app. In path B, `direction` names the result directly: `"ltr"` (the default) puts the first
character on the left in every app, `"rtl"` on the right, and `"auto"` follows the app's direction.

## Path B: move to `OtpInput`

Import the named export, `import { OtpInput } from '@r5n/otp-react-native'`. It has the v8
defaults, which differ from the wrapper's:

| Behaviour       | Wrapper (path A)           | `OtpInput` (path B)                                       |
| --------------- | -------------------------- | --------------------------------------------------------- |
| Characters      | any                        | digits only (`charset="numeric"`)                         |
| Keyboard        | phone pad                  | number pad for digits, default keyboard otherwise         |
| On completion   | `Keyboard.dismiss()`       | nothing; `onComplete(code)` fires, `blurOnComplete` blurs |
| Number of cells | 4 by default               | `length` is required                                      |
| Row style       | `flex: 1`, `space-between` | content width, `gap: 8`                                   |
| Test ID         | `otpInput`                 | none unless you pass `testID`                             |
| Right-to-left   | `isRTL`                    | `direction` (`'ltr'` by default, also in RTL apps)        |

### Prop by prop

| v7 prop                                   | v7 default                               | Path A: default export                                    | Path B: `OtpInput`                                                               |
| ----------------------------------------- | ---------------------------------------- | --------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `numberOfInputs`                          | `4`                                      | same                                                      | `length` (required)                                                              |
| `handleChange`                            | `console.log`                            | same, no default                                          | `onChange`; add `onComplete` for the complete code                               |
| `defaultValue`                            | none                                     | shown at mount; later values applied as entered           | `defaultValue` (read once), controlled `value`, or `ref.setValue()`              |
| `autofillFromClipboard`                   | `true` on Android and iOS < 14           | on only with `clipboard`; `false` turns it off            | `clipboardAutofill={provider}`; omit it to keep it off                           |
| `autofillListenerIntervalMS`              | `1000`                                   | timer interval, only when given                           | `intervalMs` in the provider                                                     |
| `clipboard`                               | not in v7                                | clipboard module to read from                             | `clipboardAutofill`                                                              |
| `keyboardType`                            | `'phone-pad'`                            | same                                                      | `keyboardType`; default from `charset`                                           |
| `style`                                   | row, `flex: 1`, `space-between`, centred | same                                                      | `style` (merged over the default row)                                            |
| `inputContainerStyles`                    | none                                     | applied to each cell; no built-in look                    | `cellStyle`                                                                      |
| `focusStyles`                             | none                                     | applied to the active cell while focused                  | `focusedCellStyle`                                                               |
| `inputStyles`                             | none                                     | applied to each cell's text                               | `cellTextStyle`                                                                  |
| `placeholderTextColor`                    | none                                     | placeholder colour in the cells                           | `placeholderTextColor`                                                           |
| `maxFontSizeMultiplier`                   | none                                     | font scaling cap of the cell text                         | `maxFontSizeMultiplier` (default `2`)                                            |
| `allowFontScaling`                        | `true`                                   | `false` stops the cell text from scaling                  | `maxFontSizeMultiplier={1}`                                                      |
| `isRTL`                                   | `false`                                  | same result as v7 ([right-to-left](#right-to-left-isrtl)) | `direction="ltr"` or `"rtl"`, or `"auto"` to follow the app                      |
| `testIDPrefix`                            | `'otpInput'`                             | test ID of the hidden input; cells get `-cell-N`          | `testID`                                                                         |
| `testID`                                  | none (overrode every box)                | test ID of the hidden input, over `testIDPrefix`          | `testID`                                                                         |
| `autoFocus`                               | none                                     | focuses one frame after mount                             | `autoFocus`                                                                      |
| `placeholder`                             | `''`                                     | shown in empty cells                                      | `placeholder`                                                                    |
| `secureTextEntry`                         | `false`                                  | masks the cells; on Android also a secure field           | `mask` (visual); `textInputProps={{ secureTextEntry: true }}` for a secure field |
| `editable`, `readOnly`                    | none                                     | `false` / `true` disables                                 | `disabled`                                                                       |
| `autoComplete`                            | none                                     | `'off'` disables autofill, else on                        | `autoComplete`: `"auto"` (or `"one-time-code"`) or `"off"`                       |
| `autoCapitalize`                          | `'none'`                                 | passed to the hidden input                                | `casing="upper"` or `"lower"` transforms the value                               |
| `onFocus`, `onBlur`                       | none                                     | same                                                      | `onFocus`, `onBlur`                                                              |
| `accessibilityLabel`, `accessibilityHint` | `otpInput-N` per box                     | label and hint of the hidden input                        | `accessibilityLabel`, `accessibilityHint`                                        |
| `selectTextOnFocus`                       | `true`                                   | ignored, warns                                            | not supported                                                                    |
| `clearTextOnFocus`                        | `false`                                  | ignored, warns                                            | not supported; call `ref.current?.clear()` in `onFocus` if you need it           |
| `caretHidden`, `contextMenuHidden`        | none                                     | ignored, warns                                            | not supported (they break paste)                                                 |
| `maxLength`                               | set per box                              | ignored, warns                                            | not supported; `length` limits the value                                         |
| `value`, `selection`                      | none                                     | ignored, warns                                            | `value` is the controlled value; `selection` is not supported                    |
| `pointerEvents`                           | none                                     | ignored, warns                                            | not supported (the hidden input must receive every touch)                        |
| `inputMode`                               | none                                     | ignored, warns                                            | `keyboardType` (`inputMode` would override it)                                   |
| any other `TextInput` prop                | passed to every box                      | passed to the hidden input                                | `textInputProps`                                                                 |

| v7 ref method | Path A                                                                | Path B                                                                                       |
| ------------- | --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `reset()`     | empties the value, calls `handleChange('')` (also when already empty) | `clear()` (fires `onChange('')` only when the value changes); the clipboard is never touched |
| `focus()`     | focuses the hidden input                                              | `focus()`; also `blur()`, `setValue()`, `getValue()`, `isFocused()`                          |

### Before and after

**1. A basic code screen.**

```tsx
// illustrative: v7
import OtpInputs from 'react-native-otp-inputs';

<OtpInputs numberOfInputs={6} handleChange={(code) => setCode(code)} />;
```

```tsx
import { useState } from 'react';
import { OtpInput } from '@r5n/otp-react-native';
import { verifyCode } from './api';

export function BasicAfter() {
  const [code, setCode] = useState('');
  return (
    <OtpInput length={6} value={code} onChange={setCode} onComplete={verifyCode} blurOnComplete />
  );
}
```

`blurOnComplete` keeps v7's keyboard dismissal; drop it to let users correct a digit. Remove the
code-length check from your `handleChange`: `onComplete` does that. With a controlled `value`,
`onComplete` fires once your state holds the complete code, so keep `setCode` synchronous in
`onChange`. If your v7 `handleChange` transformed the code (upper-casing, removing spaces), keep
doing it there: `onChange={(next) => setCode(next.toUpperCase())}` gets one `onComplete` with the
transformed code. For case alone, `casing="upper"` does it without state. If the code goes through
asynchronous state, leave the input uncontrolled (see
[controlled or imperative](../react-native/forms-and-validation.md#controlled-or-imperative)).

**2. Styled boxes with a reset button.**

```tsx
// illustrative: v7
<OtpInputs
  ref={ref}
  numberOfInputs={4}
  inputContainerStyles={styles.box}
  focusStyles={styles.focused}
  inputStyles={styles.text}
  handleChange={setCode}
/>;
// later: ref.current?.reset();
```

```tsx
import { useRef } from 'react';
import { Button, StyleSheet, View } from 'react-native';
import { OtpInput, type OtpInputRef } from '@r5n/otp-react-native';

export function StyledAfter({ onCode }: { onCode: (code: string) => void }) {
  const ref = useRef<OtpInputRef>(null);
  return (
    <View>
      <OtpInput
        ref={ref}
        length={4}
        cellStyle={styles.box}
        focusedCellStyle={styles.focused}
        filledCellStyle={styles.filled}
        cellTextStyle={styles.text}
        onChange={onCode}
      />
      <Button title="Reset" onPress={() => ref.current?.clear()} />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderWidth: 0, borderBottomWidth: 2, borderRadius: 0, borderColor: '#C7C7CC' },
  focused: { borderColor: '#007AFF' },
  filled: { borderColor: '#1C1C1E' },
  text: { fontSize: 28 },
});
```

`OtpInput`'s default cells have a border and rounded corners, which your `cellStyle` is merged
over. Override them in `cellStyle` if your v7 `inputContainerStyles` relied on having none. (The
wrapper drops that look as soon as you pass a v7 style prop.)

**3. Clipboard autofill (v7's default).**

```tsx
// illustrative: v7, polling every second by default
<OtpInputs numberOfInputs={6} handleChange={setCode} />;
```

```tsx
import Clipboard from '@react-native-clipboard/clipboard';
import { OtpInput } from '@r5n/otp-react-native';
import { verifyCode } from './api';

export function ClipboardAfter() {
  return <OtpInput length={6} clipboardAutofill={Clipboard} onComplete={verifyCode} />;
}
```

Consider leaving clipboard autofill off: iOS 16 and later can ask for paste permission on every
read, and long-press Paste plus one-time-code suggestions cover most users. For Expo, use
`expo-clipboard`. See [clipboard autofill](../react-native/autofill-and-clipboard.md#clipboard-autofill).

## Behaviour changes

| Area                    | v7                                                   | v8                                                                                                                                                           |
| ----------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Native fields           | one `TextInput` per box, focus moves box to box      | one invisible `TextInput` over the row                                                                                                                       |
| Editing                 | tap a box to retype it                               | caret always at the end; Backspace removes the last character; Select All works                                                                              |
| Paste and autofill      | first N characters, iOS `maxLength` on box 0 only    | code extracted from any text; a whole code replaces the value; no native `maxLength`                                                                         |
| Characters              | anything                                             | `charset`, digits by default (`'any'` in the wrapper)                                                                                                        |
| Callbacks               | `handleChange` during render                         | `onChange` once per change, `onComplete` once per different complete code (controlled: once the parent accepts it, as is or normalised), never during render |
| Keyboard                | dismissed on the last digit and on any paste         | stays open unless `blurOnComplete` (the wrapper dismisses on completion)                                                                                     |
| Clipboard               | polled every second by default, cleared by `reset()` | opt-in provider, read on focus and foreground, never written                                                                                                 |
| Right-to-left           | `isRTL` reversed the boxes                           | `direction`, LTR by default                                                                                                                                  |
| Placeholder text colour | `placeholderTextColor` on each box                   | `placeholderTextColor` on the cells, in both exports                                                                                                         |
| Screen readers          | one element per box, labelled with its test ID       | one element with a real label, a progress value (iOS) and announcements                                                                                      |
| React                   | `handleChange` called from a reducer, during render  | StrictMode- and `<Activity>`-safe, `useSyncExternalStore`                                                                                                    |
| Native dependency       | `@react-native-clipboard/clipboard` (peer)           | none; Expo Go works                                                                                                                                          |

## Peer dependencies, versions and Expo

| Requirement                         | v7                           | v8                                                                                            |
| ----------------------------------- | ---------------------------- | --------------------------------------------------------------------------------------------- |
| `react-native`                      | any                          | 0.86 or later                                                                                 |
| `react`                             | any                          | 19.2.3 or later                                                                               |
| `@react-native-clipboard/clipboard` | required peer                | not needed; optional as a clipboard provider                                                  |
| Expo Go                             | no (native clipboard module) | yes                                                                                           |
| New Architecture                    | no statement                 | supported (no native code); the only architecture on every supported version (0.82 and later) |

v8 needs React Native 0.86 or later (the lowest version the React Native team still supported on
2026-12-02; see the [release schedule](https://reactnative.dev/releases/overview)) and the React
version that React Native release itself requires, 19.2.3. An app on an older React Native or React
cannot use v8 and stays on 7.x. On Expo, SDK 57 is the first to ship React Native 0.86 (SDK 56
ships 0.85, SDK 52 ships 0.76), so an app on SDK 56 or earlier stays on 7.x until it upgrades
(checked against [Expo's SDK versions](https://docs.expo.dev/versions/latest/)).

After upgrading, remove `@react-native-clipboard/clipboard` if nothing else uses it, then rebuild
the native app once (`pod install` on iOS) so the unused native module is dropped. In Expo, remove
it from your development build or keep it only if you pass it as a provider.

## Test IDs and accessibility labels

| Element             | v7                                       | v8 wrapper (path A)                                                 | v8 `OtpInput` (path B)                        |
| ------------------- | ---------------------------------------- | ------------------------------------------------------------------- | --------------------------------------------- |
| Inputs              | N inputs: `otpInput-0` to `otpInput-N-1` | one input: `otpInput`                                               | one input: your `testID`, none by default     |
| Boxes               | the inputs themselves                    | `otpInput-cell-0` to `otpInput-cell-N-1`, hidden from accessibility | `${testID}-cell-N`, hidden from accessibility |
| Label               | `otpInput-0` and so on                   | "One-time code, 4 characters"                                       | "One-time code, 6 digits"                     |
| Accessibility value | none                                     | iOS: "1 2, 2 of 4 entered"; Android: none                           | iOS: "1 2, 2 of 6 entered"; Android: none     |

Update end-to-end tests that tapped `otpInput-2` or typed into each box: type the whole code into
`otpInput` (or your `testID`) instead. With Testing Library, cells need
`{ includeHiddenElements: true }`; see [testing](../react-native/testing.md).

## Checklist

- [ ] Replace `react-native-otp-inputs` with `@r5n/otp-react-native` (8.x); React Native is 0.86
      or later, React 19.2.3 or later (otherwise stay on `react-native-otp-inputs` 7.x).
- [ ] Remove `@react-native-clipboard/clipboard` unless you pass it as a provider; rebuild the app.
- [ ] Development console: no deprecation, clipboard or ignored-prop warnings left, or you know why.
- [ ] Clipboard autofill: decide whether you still want it (`clipboard` prop or `clipboardAutofill`).
- [ ] `defaultValue` set later (for example from an SMS listener): still fills the code in path A;
      in path B call `ref.current?.setValue(message)` instead.
- [ ] Code completion: moved to `onComplete` (path B), and you decided on `blurOnComplete`.
- [ ] Controlled `value` (path B): the state is set synchronously in `onChange`, or the input is
      uncontrolled and driven with `ref.setValue()`.
- [ ] Letters: path B accepts digits only by default; set `charset` for alphanumeric codes.
- [ ] Styles: `inputContainerStyles` → `cellStyle`, `focusStyles` → `focusedCellStyle`,
      `inputStyles` → `cellTextStyle`; check the new default border.
- [ ] Right-to-left: path A keeps v7's result; in path B pick `direction` from the
      [table](#right-to-left-isrtl) (`isRTL={I18nManager.isRTL}` becomes the default `"ltr"`).
- [ ] Unit and end-to-end tests: new test IDs, one input and the new default label.

## Known differences to verify on a device

> v8 was smoke-tested on the iOS Simulator (iOS 27.1) and on an Android emulator (API 35, Pixel
> 7), both in Expo Go (debug builds), and in unit tests. Not verified: release builds, physical
> devices, Samsung Keyboard/SwiftKey, hardware keyboards, TalkBack gestures and focus order,
> TalkBack speech inside a secure field (inconclusive; the field text shows only bullets),
> VoiceOver, real SMS autofill, API levels other than 35, and the clipboard read on the `AppState`
> `focus` event outside Expo Go (see
> [clipboard autofill](../react-native/autofill-and-clipboard.md#clipboard-autofill)).
>
> The code behind the central claim (one invisible input takes taps anywhere on the row, keeps the
> caret at the end, shows Paste on an empty field, applies each paste once) held up on both. On
> Android the keyboard also stayed up after focus (#304), paste over a partial code worked (#302),
> no keystroke was lost, dark mode and 200% font scale rendered correctly, the code was a single
> accessible element, and TalkBack spoke its label and value. The wrapper's `secureTextEntry` gave
> a secure field with the number pad, and a parent that upper-cases the code got one `onComplete`.
>
> Please check the rest in your app before shipping, and report what you find in a
> [bug report](https://github.com/r5n-labs/react-native-otp-inputs/issues/new/choose):
>
> - The keyboard stays up after focus and between digits on a physical device (#304, #265; it did
>   on the Android emulator).
> - Typing six digits quickly in a release build keeps every digit (React Native bug
>   [#58904](https://github.com/react/react-native/issues/58904) on iOS can drop one; the debug
>   builds lost none).
> - The iOS "From Messages" suggestion and Android autofill or keyboard suggestions fill the code
>   in one step.
> - Samsung Keyboard and SwiftKey do not duplicate characters (Gboard did not on the emulator).
> - VoiceOver stops once on the field and reads its label and progress; TalkBack's swipe
>   navigation and focus order around the field.
> - With clipboard autofill, the iOS paste prompt and the Android toast appear at most once per
>   read, and the old code is never filled in. On the iOS Simulator, a code copied in another app
>   could not be read without a paste gesture; see
>   [clipboard autofill](../react-native/autofill-and-clipboard.md#clipboard-autofill).
> - Right-to-left layouts look right, with `isRTL` (path A) or `direction` (path B).
> - Landscape on iOS, and iPad and tablet layouts (landscape held on the Android emulator).
>
> One difference is by design and needs no device check: a tapped box cannot be cleared on its
> own. The value stays contiguous (one input, the caret at the end, Backspace removes the last
> character), so there are no gaps; edit from the end, or call `ref.current?.reset()` (path A) or
> `ref.current?.clear()` (path B) and retype (#297).

## Credits

v8 builds on the work of the original authors, Damian Sznajder and Michal Kantor (`kantorm`), and
on reports and patches from the community, including `Fay-Hu` (#316), `xjdqq` (#302),
`alikazemkhanloo` (#313), `hirbod` and `crieggalder` (#274), `JohnBerd` (#292, #293),
`ahansson89` (#315), `lovelytingy` (#306), `manish-vasisst103` (#310), `mapirpg` (#321),
`ozdemiremrah` (#319) and `yogeshmuli` (#320).
