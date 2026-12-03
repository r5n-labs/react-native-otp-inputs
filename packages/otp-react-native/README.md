# @r5n/otp-react-native

One-time code input for React Native. One invisible `TextInput` lies over the cells, so typing,
deletion, the long-press Paste menu, iOS and Android one-time-code autofill and screen readers all
work as on a normal text field; the cells only draw its value. Behaviour comes from
[`@r5n/otp-core`](https://www.npmjs.com/package/@r5n/otp-core).

- Digits only by default; letters, alphanumeric codes or your own `RegExp` on request.
- "Your code is 123-456" pasted or autofilled becomes `123456`.
- `onComplete` once per completed code; the keyboard stays open unless you ask.
- Style props for every state, `renderCell` for your own cells, `useOtpInput` for your own layout.
- No native code: Expo Go works, and the package does not depend on the architecture.

<p align="center">
  <img src="https://raw.githubusercontent.com/r5n-labs/react-native-otp-inputs/develop/docs/assets/rn-basic.gif" alt="Six cells fill one by one as digits are typed, then Verified appears" width="32%" />
  <img src="https://raw.githubusercontent.com/r5n-labs/react-native-otp-inputs/develop/docs/assets/rn-error.gif" alt="A wrong code turns the cells red, the field clears itself and the right code is accepted" width="32%" />
  <img src="https://raw.githubusercontent.com/r5n-labs/react-native-otp-inputs/develop/docs/assets/rn-grouped.gif" alt="A masked six digit PIN in two groups of three" width="32%" />
</p>

<p align="center"><sub>Expo Go on the iOS Simulator. The code for each recording is in the <a href="https://github.com/r5n-labs/react-native-otp-inputs/blob/develop/docs/otp-inputs/examples.md">examples</a>.</sub></p>

**Verification.** v8 was smoke-tested on the iOS Simulator (iOS 27.1) and on an Android emulator
(API 35, Pixel 7), both in Expo Go (debug builds), and in unit tests. Not verified: release builds,
physical devices, Samsung Keyboard/SwiftKey, hardware keyboards, TalkBack gestures and focus order,
TalkBack speech inside a secure field (inconclusive; the field text shows only bullets), VoiceOver,
real SMS autofill, API levels other than 35, and the Android clipboard read on window focus
(`AppState` `focus`) outside Expo Go. Details:
[platform notes](https://github.com/r5n-labs/react-native-otp-inputs/blob/develop/docs/otp-inputs/platform-notes/react-native.md).

## Install

```sh
npm install @r5n/otp-react-native
```

Peer dependencies: `react-native` 0.86 or later and `react` 19.2.3 or later. There is nothing else to
install and nothing to rebuild: the package has no native code, so `npx expo install` is optional
and Expo Go runs it. An app on an older React Native or React stays on 7.x; see the
[migration guide](https://github.com/r5n-labs/react-native-otp-inputs/blob/develop/docs/otp-inputs/migration/v7-to-v8.md#peer-dependencies-versions-and-expo).

## Usage

**Basic.**

```tsx
import { OtpInput } from '@r5n/otp-react-native';

export function VerifyScreen({ verify }: { verify: (code: string) => void }) {
  return <OtpInput length={6} autoFocus onComplete={verify} />;
}
```

**Controlled, with an error and a reset.** Set the state synchronously in `onChange`. When the user
completes the code, `onComplete` fires once your state has accepted it, as is or normalised (for
example upper-cased); not if it keeps its previous value. A value you set by yourself never fires
`onChange` or `onComplete`, so clearing it is silent and the keyboard stays open. For
asynchronous state, leave the input uncontrolled and call `ref.setValue()` or `ref.clear()`.

```tsx
import { useState } from 'react';
import { OtpInput } from '@r5n/otp-react-native';

export function ControlledCode({ verify }: { verify: (code: string) => Promise<boolean> }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState(false);
  return (
    <OtpInput
      length={6}
      value={code}
      error={error}
      onChange={(next) => {
        setCode(next);
        setError(false);
      }}
      onComplete={async (complete) => {
        if (await verify(complete)) return;
        setError(true);
        setCode('');
      }}
    />
  );
}
```

**Custom cells.** `renderCell` receives the state of one cell; render `displayChar` to keep `mask`
and `placeholder` working.

```tsx
import { StyleSheet, Text, View } from 'react-native';
import { OtpInput, type OtpInputCellState } from '@r5n/otp-react-native';

function renderCell(cell: OtpInputCellState) {
  return (
    <View style={[styles.cell, cell.isActive && styles.active, cell.isError && styles.error]}>
      <Text style={styles.text}>{cell.displayChar}</Text>
    </View>
  );
}

export function CustomCells() {
  return <OtpInput length={4} renderCell={renderCell} />;
}

const styles = StyleSheet.create({
  cell: {
    width: 48,
    height: 56,
    borderRadius: 12,
    backgroundColor: '#F2F2F7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  active: { backgroundColor: '#E5F0FF' },
  error: { backgroundColor: '#FFE5E3' },
  text: { fontSize: 26, fontWeight: '600' },
});
```

**Groups with a separator.**

```tsx
import { Text } from 'react-native';
import { OtpInput } from '@r5n/otp-react-native';

export function GroupedCode() {
  return <OtpInput length={6} groups={[3, 3]} renderSeparator={() => <Text>-</Text>} />;
}
```

**Clipboard and SMS.** Clipboard autofill is off unless you pass a provider. Codes from an SMS API
go through the ref: `setValue` finds the code in the message and fires the callbacks, and ignores
text without a code, such as the listener's `'Timeout Error.'`.

```tsx
import Clipboard from '@react-native-clipboard/clipboard';
import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { OtpInput, type OtpInputRef } from '@r5n/otp-react-native';
import { removeListener, startOtpListener } from 'react-native-otp-verify';

export function AutofilledCode({ verify }: { verify: (code: string) => void }) {
  const ref = useRef<OtpInputRef>(null);
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    startOtpListener((message) => ref.current?.setValue(message));
    return () => removeListener();
  }, []);
  return <OtpInput ref={ref} length={6} clipboardAutofill={Clipboard} onComplete={verify} />;
}
```

`react-native-otp-verify` (Android SMS Retriever) and `@react-native-clipboard/clipboard` are
optional native modules; with Expo, use `expo-clipboard`. See
[autofill and clipboard](https://github.com/r5n-labs/react-native-otp-inputs/blob/develop/docs/otp-inputs/react-native/autofill-and-clipboard.md).

## Props

| Prop                                                                                                                                                              | Default                   | Purpose                                                                                                                    |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `length`                                                                                                                                                          | required                  | Number of cells, 1 to 32.                                                                                                  |
| `charset`                                                                                                                                                         | `'numeric'`               | `'alphanumeric'`, `'alphabetic'`, `'any'` or a one-character `RegExp`.                                                     |
| `casing`                                                                                                                                                          | `'preserve'`              | `'upper'` or `'lower'`.                                                                                                    |
| `groups`                                                                                                                                                          | `[length]`                | Visual groups such as `[3, 3]`.                                                                                            |
| `value`, `defaultValue`, `onChange`, `onComplete`                                                                                                                 |                           | Value and callbacks.                                                                                                       |
| `autoFocus`, `disabled`, `error`, `blurOnComplete`                                                                                                                | `false`                   | Behaviour.                                                                                                                 |
| `mask`, `placeholder`                                                                                                                                             |                           | `true` or a glyph (visual only; `secureTextEntry` also protects it from screen readers); per-cell or repeated placeholder. |
| `direction`                                                                                                                                                       | `'ltr'`                   | `'rtl'`, or `'auto'` to follow `I18nManager`.                                                                              |
| `autoComplete`, `keyboardType`                                                                                                                                    | `'auto'`, from `charset`  | One-time-code autofill (`'one-time-code'` is an alias) and keyboard.                                                       |
| `clipboardAutofill`                                                                                                                                               | `false`                   | Opt-in clipboard provider.                                                                                                 |
| `accessibilityLabel`, `accessibilityHint`, `accessibilityTexts`                                                                                                   | "One-time code, 6 digits" | Label, hint, localised announcements.                                                                                      |
| `style`, `cellStyle`, `filledCellStyle`, `focusedCellStyle`, `errorCellStyle`, `cellTextStyle`, `placeholderTextColor`, `separatorStyle`, `maxFontSizeMultiplier` |                           | Styling; text scales up to 200% by default.                                                                                |
| `renderCell`, `renderSeparator`, `cellProps`                                                                                                                      |                           | Custom content.                                                                                                            |
| `textInputProps`, `testID`, `onFocus`, `onBlur`                                                                                                                   |                           | Hidden input (managed props are dropped with a warning); cells get `${testID}-cell-${index}`.                              |

Ref (`OtpInputRef`): `focus()`, `blur()`, `clear()`, `setValue(text)`, `getValue()`, `isFocused()`,
and `input`, the native `TextInput` (`null` before mount), as in `@r5n/otp-react`.
Headless: `useOtpInput(options)` returns the cell states, the hidden input's props, the
`decorationProps` to spread on your cells and the ref methods. Every prop, default and type:
[API reference](https://github.com/r5n-labs/react-native-otp-inputs/blob/develop/docs/otp-inputs/react-native/api.md).

## Upgrading from v7

The package has a new name: uninstall `react-native-otp-inputs` and install
`@r5n/otp-react-native`. The v7 default export still works and accepts the v7 props, with a
deprecation warning in development; it will be removed in the next major version:

```tsx
// illustrative: deprecated
import OtpInputs from '@r5n/otp-react-native';
```

Clipboard autofill is now off unless you pass a `clipboard` provider, and a few behaviours changed.
Nine v7 props would break the single input and are ignored with a development warning:
`selectTextOnFocus`, `clearTextOnFocus`, `caretHidden`, `contextMenuHidden`, `maxLength`, `value`,
`selection`, `pointerEvents` and `inputMode`. Some screens also render differently without a
warning (`style` is merged over a base row, `inputStyles` styles a `Text`, the container takes
taps). Read the
[migration guide](https://github.com/r5n-labs/react-native-otp-inputs/blob/develop/docs/otp-inputs/migration/v7-to-v8.md),
including
[things that look different](https://github.com/r5n-labs/react-native-otp-inputs/blob/develop/docs/otp-inputs/migration/v7-to-v8.md#things-that-look-different-after-upgrading),
before upgrading.

## Jest

The package ships a CommonJS build for Jest next to the ES modules Metro uses, so no
`transformIgnorePatterns` entry is needed. Use `@react-native/jest-preset` (installed at the
version of `react-native`), or `jest-expo` on Expo. Examples with React Native Testing Library 14:
[testing](https://github.com/r5n-labs/react-native-otp-inputs/blob/develop/docs/otp-inputs/react-native/testing.md).

## Documentation

- [Getting started](https://github.com/r5n-labs/react-native-otp-inputs/blob/develop/docs/otp-inputs/react-native/getting-started.md)
- [Styling](https://github.com/r5n-labs/react-native-otp-inputs/blob/develop/docs/otp-inputs/react-native/styling.md)
- [Forms and validation](https://github.com/r5n-labs/react-native-otp-inputs/blob/develop/docs/otp-inputs/react-native/forms-and-validation.md)
- [Headless hook](https://github.com/r5n-labs/react-native-otp-inputs/blob/develop/docs/otp-inputs/react-native/headless-hook.md)
- [Accessibility](https://github.com/r5n-labs/react-native-otp-inputs/blob/develop/docs/otp-inputs/react-native/accessibility.md)
- [Troubleshooting](https://github.com/r5n-labs/react-native-otp-inputs/blob/develop/docs/otp-inputs/react-native/troubleshooting.md)
- [Platform notes](https://github.com/r5n-labs/react-native-otp-inputs/blob/develop/docs/otp-inputs/platform-notes/react-native.md):
  what has and has not been verified on devices
- [All documentation](https://github.com/r5n-labs/react-native-otp-inputs/blob/develop/docs/otp-inputs/README.md)

For the web, use [`@r5n/otp-react`](https://www.npmjs.com/package/@r5n/otp-react).

## Licence

[MIT](https://github.com/r5n-labs/react-native-otp-inputs/blob/develop/packages/otp-react-native/LICENSE).
Created by Damian Sznajder and Michal Kantor; see the
[contributors](https://github.com/r5n-labs/react-native-otp-inputs/graphs/contributors).
