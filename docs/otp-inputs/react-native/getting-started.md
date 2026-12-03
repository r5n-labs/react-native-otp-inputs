# Getting started with React Native

`@r5n/otp-react-native` draws a row of cells over one invisible `TextInput`. Typing, deletion,
the long-press Paste menu, iOS and Android one-time-code autofill and screen-reader focus all
belong to that one native field; the component only renders its value. Behaviour comes from
[`@r5n/otp-core`](../core/overview.md), which the package depends on.

## Requirements

| Requirement    | Version                                                                         |
| -------------- | ------------------------------------------------------------------------------- |
| `react-native` | 0.86 or later (peer dependency); these versions run the New Architecture        |
| `react`        | 19.2.3 or later (peer dependency)                                               |
| Expo           | any SDK that ships React Native 0.86 or later (SDK 57 and later); Expo Go works |
| Native code    | none: no pods, no Gradle changes, no rebuild after installing                   |

Older apps stay on v7: see [Upgrading from v7](../migration/v7-to-v8.md#peer-dependencies-versions-and-expo).

What the test suite actually runs is listed under
[supported versions](../README.md#supported-versions).

## Install

```sh
npm install @r5n/otp-react-native
```

With another package manager, use `yarn add`, `pnpm add` or `bun add` instead. In an Expo project
you can also run `npx expo install @r5n/otp-react-native`; it hands the
package to your package manager. The package contains no native code, so Expo Go runs it without
a development build. There is no peer dependency to add: v7's `@react-native-clipboard/clipboard`
is no longer needed.

## A first screen

```tsx
import { useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { OtpInput } from '@r5n/otp-react-native';
import { verifyCode } from './api';

export function VerifyScreen() {
  const [status, setStatus] = useState<'idle' | 'checking' | 'wrong'>('idle');

  return (
    <View style={{ padding: 24, gap: 16 }}>
      <Text>Enter the code we sent you</Text>
      <OtpInput
        length={6}
        autoFocus
        error={status === 'wrong'}
        onChange={() => setStatus('idle')}
        onComplete={async (code) => {
          setStatus('checking');
          setStatus((await verifyCode(code)) ? 'idle' : 'wrong');
        }}
      />
      {status === 'checking' ? <ActivityIndicator /> : null}
      {status === 'wrong' ? <Text>That code is not right. Try again.</Text> : null}
    </View>
  );
}
```

What this gives you without more code:

- digits only (`charset: 'numeric'` is the default), with the number pad;
- iOS QuickType "From Messages" suggestions (`textContentType="oneTimeCode"`) and the Android
  `sms-otp` autofill hint;
- "Your code is 123-456" pasted or autofilled as `123456`, even after digits were already typed;
- one `onComplete` per completed code, also when the user corrects a complete code;
- the whole row as one touch target, a long-press Paste menu anywhere on it, and one screen-reader
  element labelled "One-time code, 6 digits";
- the keyboard stays open after the last digit. Set `blurOnComplete` to close it.

## Controlled or uncontrolled

Pass `value` and `onChange` to keep the code in state, or `defaultValue` (or nothing) to let the
component keep it. When controlled:

- set the state synchronously inside `onChange`, as below. When the user completes the code,
  `onComplete` fires once your state has accepted it: with the same value, or with your normalised
  value (for example upper-cased). It does not fire if your state keeps its previous value;
- a value you set by yourself never fires `onChange` or `onComplete`, so clearing the code after a
  wrong attempt is silent.

```tsx
import { useState } from 'react';
import { OtpInput } from '@r5n/otp-react-native';
import { verifyCode } from './api';

export function ControlledCode() {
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
        if (await verifyCode(complete)) return;
        setError(true);
        setCode('');
      }}
    />
  );
}
```

If the code reaches your state asynchronously (a transition, a timer, a store that updates later),
leave the input uncontrolled and call `ref.setValue()` or `ref.clear()` instead. More patterns
(resend, react-hook-form, Formik) are in [forms and validation](forms-and-validation.md).

## TypeScript

Every public type is exported:

```ts
import type {
  OtpClipboardProvider,
  OtpInputCellState,
  OtpInputProps,
  OtpInputRef,
  UseOtpInputOptions,
  UseOtpInputResult,
} from '@r5n/otp-react-native';

export type Props = Pick<OtpInputProps, 'length' | 'onComplete'>;
export type Ref = OtpInputRef;
export type Cell = OtpInputCellState;
export type Clipboard = OtpClipboardProvider;
export type Options = UseOtpInputOptions;
export type Result = UseOtpInputResult;
```

The package is written in TypeScript and checked with `strict`, `exactOptionalPropertyTypes` and
`noUncheckedIndexedAccess`.

## Jest

Jest loads the package's CommonJS build, so no `transformIgnorePatterns` entry is needed. Keep the
preset your project has: `@react-native/jest-preset` (which every supported React Native version
uses) or `jest-expo`. See [testing](testing.md).

## Upgrading from v7

The package has a new name: install `@r5n/otp-react-native` in place of `react-native-otp-inputs`.
`import OtpInputs from '@r5n/otp-react-native'` still works and accepts the v7 props, with a
deprecation warning in development. Some screens render differently without a warning; read the
[migration guide](../migration/v7-to-v8.md), starting with
[things that look different](../migration/v7-to-v8.md#things-that-look-different-after-upgrading).

## Next

- [API reference](api.md): every prop, ref method and type.
- [Styling](styling.md): cells, states, custom cells, groups, RTL, dark mode.
- [Autofill and clipboard](autofill-and-clipboard.md): iOS, Android SMS APIs, clipboard providers.
- [Headless hook](headless-hook.md): your own layout with `useOtpInput`.
- [Accessibility](accessibility.md), [testing](testing.md), [troubleshooting](troubleshooting.md).
