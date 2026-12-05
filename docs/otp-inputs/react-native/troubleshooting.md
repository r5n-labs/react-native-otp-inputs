# Troubleshooting (React Native)

Each entry gives the symptom, the cause and the fix. This release was smoke-tested on the iOS
Simulator (iOS 27.1) and on an Android emulator (API 35, Pixel 7), both in Expo Go (debug builds),
and in unit tests. Release builds, physical devices, Samsung Keyboard/SwiftKey, hardware keyboards,
TalkBack gestures and focus order, TalkBack speech inside a secure field (inconclusive), VoiceOver,
real SMS autofill, API levels other than 35 and the Android clipboard read on window focus outside
Expo Go are not verified (see
[platform notes](../platform-notes/react-native.md#what-the-ios-simulator-showed)).
If a fix here does not work on your device, please open a
[bug report](https://github.com/r5n-labs/react-native-otp-inputs/issues/new/choose) with the
device, OS version and keyboard app.

## The keyboard does not close after the last digit

**Cause.** v8 never dismisses the keyboard by itself, because users often correct a digit after the
code is complete. v7 called `Keyboard.dismiss()` on the last digit; the deprecated default export
still does.

**Fix.** Pass `blurOnComplete`, or blur in your handler:

```tsx
import { useRef } from 'react';
import { OtpInput, type OtpInputRef } from '@r5n/otp-react-native';
import { verifyCode } from './api';

export function CloseKeyboardOnComplete() {
  const ref = useRef<OtpInputRef>(null);
  return (
    <OtpInput
      ref={ref}
      length={6}
      onComplete={async (code) => {
        ref.current?.blur();
        await verifyCode(code);
      }}
    />
  );
}
```

`blur()` affects only this field and fires `onBlur`, unlike `Keyboard.dismiss()`.

## The keyboard does not open with `autoFocus`

**Cause.** Focusing while a screen transition is running often opens no keyboard. The component
already defers `autoFocus` by one animation frame; long or custom transitions can need more.

**Fix.** Focus when the transition ends, for example with React Navigation's
`transitionEnd` event or `useFocusEffect`, by calling `ref.current?.focus()`. `focus()` does nothing
while `disabled` is set.

## Taps on the cells do nothing, or the paste menu does not appear

**Cause.** Something covers the hidden input, or its style was overridden. The input lies on top of
the cells with `opacity: 0.02`; iOS ignores touches on views below `0.01`, and Android starts no
autofill session for an invisible view.

**Fix.**

- Do not render anything over the row (an absolutely positioned overlay, a sibling with a higher
  `zIndex`).
- With `renderCell` or `useOtpInput`, keep the cells under the input: `OtpInput` renders the input
  last; in a headless layout render `<TextInput {...inputProps} />` last.
- Do not pass `display`, `width`, `height` or `transform` through `textInputProps.style`. The
  component's own style overrides only position, insets, opacity, colours and font size; other
  style properties still apply.
- A parent `View` with `opacity: 0` or `pointerEvents="none"` also hides the input.
- `pointerEvents`, `contextMenuHidden` and `caretHidden` in `textInputProps` are dropped with a
  development warning, because they block touches or remove Paste from the long-press menu.

## Typing fast on iOS loses a digit

**Cause.** An open React Native bug on the New Architecture:
[react/react-native#58904](https://github.com/react/react-native/issues/58904). When JavaScript
writes to a focused field, UIKit can drop the key typed right after it. It is triggered by text
attribute differences (line height, letter spacing, Dynamic Type) and by `onChangeText` handlers
that change the text, for example by removing a rejected letter. Fixes are proposed in
[#59197](https://github.com/react/react-native/pull/59197) and
[#59198](https://github.com/react/react-native/pull/59198), not merged at the time of writing.

**What the component does.** The hidden input sets no font family, line height or letter spacing,
disables font scaling, and only writes back when a character was rejected, so valid typing causes
no corrective write.

**What is known.** In a debug build (Expo Go, React Native 0.88.1) on the iOS 27.1 Simulator,
bursts of six keys about 33 ms apart lost no key, also with a controlled parent that removed
characters and with `casing="upper"`. Bursts about 17 ms apart on an Android emulator (API 35) lost
none either. The bug is reported mostly for release builds on devices,
which were not tested, and it is still open in React Native 0.88. So a clean debug run does not
prove that release builds are safe.

**Fix.** Test fast typing in a release build on a device. Do not add text styles to the hidden
input through `textInputProps.style`. If you still lose keys, please report it with your React
Native version and whether the build was a release build.

## Gboard shows word suggestions on an alphanumeric code

**Cause.** The hidden input sets `autoCorrect={false}` and `spellCheck={false}`, which mark the
field as "no suggestions". With a letter keyboard, Gboard may still show its prediction bar (seen on
the Android emulator). Tapping a suggestion did not corrupt the value: the text went through the
same filtering as typing. Numeric codes use the number pad, which has no prediction bar.

**Fix.** Usually none. To hide the bar, pass
`textInputProps={Platform.OS === 'android' ? { keyboardType: 'visible-password' } : {}}`: that
keyboard type has no suggestions, but it is a password-style variation, so keyboards may change
their layout and its effect on autofill suggestions is unverified. See the example in the next
entry.

## Android: letters are duplicated or the text jumps while typing

**Cause.** An open React Native bug:
[react/react-native#23578](https://github.com/react/react-native/issues/23578). On Android,
changing the text in the change callback while the keyboard is composing a word (suggestions on)
can duplicate text. Filtering by `charset` and `casing: 'upper'` are such changes.

**What the component does.** It keeps composition off: `autoCorrect={false}` and
`spellCheck={false}`, the number pad for numeric codes, and `autoCapitalize="characters"` with
`casing: 'upper'`, so the keyboard already sends capitals and nothing has to change.

**Fix.** For alphanumeric codes on keyboards that still compose (some Samsung Keyboard and Gboard
settings), pass `textInputProps={{ keyboardType: 'visible-password' }}` on Android. That keyboard
type turns composition off; its effect on autofill suggestions has not been verified.

```tsx
import { Platform } from 'react-native';
import { OtpInput } from '@r5n/otp-react-native';

export function AlphanumericCode() {
  return (
    <OtpInput
      length={8}
      charset="alphanumeric"
      casing="upper"
      textInputProps={Platform.OS === 'android' ? { keyboardType: 'visible-password' } : {}}
    />
  );
}
```

## Double-tap or Select All selects the whole code, and the next key replaces it

**Cause.** The cells draw one text field, and a double-tap or the menu's Select All selects its
text; the cells show the selection. Typing then replaces the selection, as in any text field. Seen
on the iOS Simulator (double-tap and Select All) and the Android emulator (Select All; Android
shows no selection handles).

**Fix.** None in the component. Tap once to put the caret at the end, then correct the code with
Backspace. To clear the field from your own button, call `ref.current?.clear()`.

## Faint grey dots at the left edge of the first cell

**Cause.** After a double-tap or Select All, iOS draws its selection handles for the hidden text,
which sits at the left end of the row. The selection colour is transparent, but the system still
draws the handles' faint light-grey outline (seen on the iOS 27.1 Simulator). They belong to the
system: hiding them would mean hiding the edit menu too, and `contextMenuHidden` is not allowed
because it removes Paste and AutoFill.

**Fix.** None; they disappear when the selection collapses (a tap, or typing).

## A Done button floats above the number pad

**Cause.** The hidden input sets `enterKeyHint: 'done'`. The iOS number pad has no return key, so
iOS shows a floating Done button above it; tapping it closes the keyboard (the field fires
`onBlur`). Without it, a number pad cannot be dismissed from the keyboard.

**Fix.** Keep it, or pass another hint through `textInputProps`, for example
`textInputProps={{ enterKeyHint: 'next' }}`; your value replaces the default.

## The digits are invisible on a dark background

**Cause.** The built-in text colour follows the system colour scheme: dark text in light mode,
white in dark mode. An app with a dark theme on a phone set to light mode (or the reverse) gets
text in the wrong colour. With the deprecated default export, v7 style props turn the built-in
look off, so the text has React Native's default colour, black.

**Fix.** Set the colours that match your theme with `cellTextStyle` (and `cellStyle`,
`placeholderTextColor`), or `inputStyles` with the default export. See
[theming and dark mode](styling.md#theming-and-dark-mode).

## The SMS code is not suggested

| Platform | Check                                                                                                                                                                     |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| iOS      | A device, not the Simulator. `autoComplete` is not `'off'`. If the SMS ends with `@domain #code`, the domain must be one of the app's associated domains.                 |
| Android  | An autofill service is enabled in system settings (Google or a password manager), and the keyboard supports inline suggestions. The input is visible (nothing covers it). |
| Both     | The code input has focus when the message arrives: suggestions are offered above the keyboard of the focused field only.                                                  |

For Android, the SMS Retriever and User Consent APIs deliver the code without any keyboard; see
[autofill and clipboard](autofill-and-clipboard.md#android-sms-retriever-and-sms-user-consent).

## The code is inserted twice, or after the digits already typed

**Cause.** iOS and some keyboards insert the suggested code at the caret, so `12` plus `123456`
arrives as `12123456`, and some reports show the code inserted twice (`123456123456`).

**Fix.** None needed: a whole code in one change replaces the value, and the result is `123456` in
both cases, with one `onComplete`. If you see another result, please report it.

## iOS shows "Allow Paste" or "pasted from" banners

**Cause.** Clipboard autofill reads the clipboard from code. iOS 14 and 15 show a banner, iOS 16
and later ask for permission, Android 12 and later show a toast. The first read happens as soon
as autofill starts, to record the baseline.

**Fix.** Clipboard autofill is off unless you pass `clipboardAutofill`. Remove it, add a
`hasString` check, drop `intervalMs`, enable it on Android only, or use a paste button. Details:
[prompts and notices](autofill-and-clipboard.md#prompts-and-notices). With the deprecated default
export, the same applies to its `clipboard` prop.

## Clipboard autofill fills nothing on iOS

**Cause.** On the iOS Simulator, a code copied in another app could not be read from code: the
read returned an empty string, with no "Allow Paste" prompt, while long-press Paste of the same
text worked. Text copied inside the app was read. Whether devices behave the same is not yet
known.

**Fix.** On iOS, rely on long-press Paste and the keyboard's one-time-code suggestion, which need
no clipboard access; consider enabling clipboard autofill on Android only. See
[clipboard autofill](autofill-and-clipboard.md#clipboard-autofill).

## A code copied from the Android notification is not filled in

**Cause.** On Android the library also reads the clipboard when the app window regains focus (React
Native's `AppState` `focus` event), for example when the notification shade closes. This is
implemented and unit-tested but not yet verified on a device: Expo Go does not deliver that event.

**Fix.** If a code copied from the notification does not appear, set `intervalMs` (for example
1000) as the fallback, or tap the field again; please report results from a development build. See
[clipboard autofill](autofill-and-clipboard.md#clipboard-autofill).

## The previous code is filled in from the clipboard

**Cause.** v7 read the clipboard every second and applied whatever was there.

**Fix.** Upgrade to v8. Clipboard autofill takes a baseline when it starts and never applies it,
and applies each clipboard text at most once. If an old code still fills in on v8 (Android 10 and
later, when the first read came back empty), switch autofill on from the first focus: see
[an old code still fills in](autofill-and-clipboard.md#an-old-code-still-fills-in).

## `onComplete` does not fire for a controlled input

**Cause.** With `value`, `onComplete` waits until the next render answers the edit, so that a parent
is never asked to verify a code it did not accept. It fires for the same complete code or for a
normalised one (upper-cased, spaces removed), with the parent's value. If the parent keeps its old
value, filters the code below its length, or sets its state later (in a transition, a timer, after
an `await` or in an asynchronous store), the completion is dropped and the edit is reverted on
screen first.

One narrow case remains for a parent that normalises (upper-cases, strips spaces). If a complete
code that your state rejected is followed by another complete code, only a report equal to the
typed code fires `onComplete`, until your state reports a value other than the one it held before:
your normalised value could be the answer to the first code, so it is not taken for the answer to
the second. The field still shows your value. Edits that leave the code incomplete
never cause this, so keys typed in a burst, or a paste after a rejected key, do fire. Use the
`casing` option instead of transforming in `onChange`, or read the code from your state when it
becomes complete.

**Fix.** Set the state synchronously inside `onChange`: `onChange={setCode}`, or
`onChange={(next) => setCode(next.toUpperCase())}`; for case alone, use `casing` instead. When the
value comes from asynchronous work, leave the input uncontrolled and call `ref.setValue()` or
`ref.clear()` when the work is done. See [controlled or imperative](forms-and-validation.md#controlled-or-imperative).

## `ref.setValue()` does nothing

**Cause.** `setValue` accepts only `''`, text that holds a code (an SMS body), or a bare code or
partial code (`'12'`, `'123 456'`). Anything else, such as an SMS listener's `'Timeout Error.'`, is
ignored on purpose, so it cannot wipe what the user typed.

**Fix.** Pass the whole message or the code. To empty the field, call `ref.clear()` or
`setValue('')`.

## Expo Go

The package has no native code, so it runs in Expo Go on any SDK with React Native 0.86 or later
(SDK 57 and later).
The optional helpers have their own requirements:

| Library                                         | Expo Go                             |
| ----------------------------------------------- | ----------------------------------- |
| `expo-clipboard`                                | yes                                 |
| `@react-native-clipboard/clipboard`             | no: needs a development build       |
| `react-native-otp-verify`                       | no: development build, Android only |
| `@eabdullazyanov/react-native-sms-user-consent` | no: development build, Android only |

## New Architecture and the legacy architecture

The component is plain JavaScript over `TextInput` and `View`, so it does not depend on the
architecture. React Native 0.82 and later run only the New Architecture, which includes every
version the package supports (0.86 and later). The automated tests run on a `react-native` test
double, with types checked against React Native 0.86 and 0.88, and exercise no native renderer;
the iOS bug above affects the New Architecture, so every supported version.

## The cells are mirrored in a right-to-left app, or are not

**Cause.** `direction` defaults to `'ltr'`, so codes read left to right even when
`I18nManager.isRTL` is true. The deprecated default export keeps v7's result for `isRTL` in both
left-to-right and right-to-left apps; see the
[migration guide](../migration/v7-to-v8.md#right-to-left-isrtl).

**Fix.** Pass `direction="rtl"` to put the first character on the right, or `direction="auto"` to
follow the app. The value is always in reading order. See
[direction](styling.md#direction-and-right-to-left-apps).

## `RangeError` or `TypeError` from `createOtpController`

**Cause.** An invalid option: `length` outside 1 to 32, `groups` that do not add up to `length`, or
a `RegExp` charset with the `g` or `y` flag. The message names the option and the received value,
for example `createOtpController: "groups" must contain positive integers that add up to "length"
(6), received [3, 2]`. After mount the prefix is `update:`.

With the deprecated default export, a `numberOfInputs` that is not a whole number from 1 to 32
throws a `RangeError` whose message names `numberOfInputs`.

**Fix.** Correct the option. When `length` and `groups` change together, change them in the same
render.

## The cells overflow the row, or the text does not fit

**Cause.** Default cells prefer a width of 44 pt and shrink when the row is narrower, so 8 cells fit
a 375 pt screen. At the largest text sizes (the cell text scales up to 200% by default), 7 or more
cells on a narrow screen get too narrow for the text, which then shrinks to fit its cell and ends
up smaller than the user's text size.

**Fix.** Lower `maxFontSizeMultiplier`, or size the cells yourself with `cellStyle`
(`{ flex: 1 }` fills the row). See [size and layout](styling.md#size-and-layout).

## A v7 style looks different

**Cause.** With the deprecated default export, the cells have no built-in look (size, border, focus
and error colours, disabled fading, text style) as soon as you pass `inputContainerStyles`,
`inputStyles` or `focusStyles`, as in v7. Without any of them they get the v8 look. `placeholderTextColor`,
`maxFontSizeMultiplier` and `allowFontScaling={false}` apply to the cell text.

**Fix.** Pass the v7 style props you relied on, or move to `OtpInput` and its style props. The
migration guide lists the other visible changes (`style` merging, `inputStyles` on a `Text`, the
container that takes taps) with remedies:
[things that look different](../migration/v7-to-v8.md#things-that-look-different-after-upgrading).

## Warnings in development

| Warning starts with                                                                  | Meaning                                                                                                       |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| `` @r5n/otp-react-native: `value` was passed without `onChange` ``                   | Every edit is reverted. Pass `onChange`, use `defaultValue`, or set `disabled`.                               |
| `@r5n/otp-react-native: an input switched from controlled to uncontrolled` (or back) | `value` changed between a string and `undefined`. Keep it always defined or always `undefined`.               |
| `@r5n/otp-react-native: textInputProps.<name> ignored`                               | A managed prop such as `maxLength` or `editable` in `textInputProps`; it was dropped. Use the component prop. |
| `@r5n/otp-react-native: cellProps.<name> ignored`                                    | A prop that would expose the cells to touches or screen readers; it was dropped.                              |
| `@r5n/otp-react-native: a clipboardAutofill read did not settle within`              | Your provider's read hung for 5 seconds (or `intervalMs`, if longer); the next read starts a new one.         |
| `@r5n/otp-react-native: clipboardAutofill could not read the clipboard`              | Your provider threw or rejected; that read is skipped.                                                        |
| `@r5n/otp-react-native: the default export (the v7 API) is deprecated`               | You use `import OtpInputs from ...`. Move to `OtpInput`.                                                      |
| `@r5n/otp-react-native: autofillFromClipboard needs a clipboard provider`            | v7 clipboard props without the new `clipboard` prop.                                                          |
| `@r5n/otp-react-native: ignored v7 props (no effect in v8)`                          | Props such as `selectTextOnFocus` or `maxLength` that v8 ignores.                                             |

Each warning is printed once per app session (the "ignored" ones once per distinct list of props),
except the two clipboard warnings: at most one of them each time clipboard autofill is switched on.
None is printed in production builds.
