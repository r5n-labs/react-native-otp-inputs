# react-native-otp-inputs

One-time code inputs that behave like a single text field. Each input is **one real text field
with N cells drawn over it**: the platform keeps typing, deletion, paste, SMS autofill and
accessibility, and the cells only show the value. The behaviour lives in a headless,
framework-independent core, with adapters for React Native and React on the web.

| Package                                                          | npm                                                                                                                   | For                                                |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| [`react-native-otp-inputs`](packages/otp-react-native/README.md) | [![npm](https://img.shields.io/npm/v/react-native-otp-inputs)](https://www.npmjs.com/package/react-native-otp-inputs) | React Native and Expo                              |
| [`@r5n/otp-react`](packages/otp-react/README.md)                 | [![npm](https://img.shields.io/npm/v/@r5n/otp-react)](https://www.npmjs.com/package/@r5n/otp-react)                   | React DOM: Vite, Next.js, Remix and React Router   |
| [`@r5n/otp-core`](packages/otp-core/README.md)                   | [![npm](https://img.shields.io/npm/v/@r5n/otp-core)](https://www.npmjs.com/package/@r5n/otp-core)                     | Any framework, or none: the logic and a DOM binder |

## React Native quick start

```sh
npm install react-native-otp-inputs
```

```tsx
import { useState } from 'react';
import { OtpInput } from 'react-native-otp-inputs';

export function VerifyScreen({ verify }: { verify: (code: string) => Promise<boolean> }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState(false);
  return (
    <OtpInput
      length={6}
      autoFocus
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

No native code: nothing to link or rebuild, and Expo Go runs it. More in the
[React Native guide](docs/react-native/getting-started.md).

## React (web) quick start

```sh
npm install @r5n/otp-react
```

```tsx
import { OtpInput } from '@r5n/otp-react';

export function VerifyForm() {
  return (
    <form method="post" action="/verify">
      <OtpInput length={6} groups={[3, 3]} renderSeparator={() => '-'} name="code" autoSubmit />
      <button type="submit">Verify</button>
    </form>
  );
}
```

The component ships no CSS; style its data attributes. More in the
[React guide](docs/react/getting-started.md).

## Any other framework

`@r5n/otp-core` holds all the behaviour: character filtering, finding a code in a pasted SMS,
mapping edits and the caret, completion and the state of every cell. `@r5n/otp-core/dom` binds it
to any `<input>`. There are tested recipes for [vanilla JavaScript](docs/recipes/vanilla.md),
[Vue](docs/recipes/vue.md), [Svelte](docs/recipes/svelte.md), [Solid](docs/recipes/solid.md),
[Angular](docs/recipes/angular.md) and [Lit](docs/recipes/lit.md), plus
[web forms](docs/recipes/web-forms.md) and [SMS autofill](docs/recipes/sms-and-autofill.md).

## Features

- **Autofill**: iOS one-time-code suggestions, Android `sms-otp` autofill, and
  `autocomplete="one-time-code"` on the web, with no `maxLength` to truncate them.
- **Paste with SMS text**: "Your code is 123-456." becomes `123456`; a whole code replaces what
  was typed.
- **Character sets**: digits by default; letters, alphanumeric, any character or your own
  `RegExp`, applied to typing, paste, autofill and programmatic values. Full-width and
  Arabic-Indic digits are converted.
- **Groups**: `groups={[3, 3]}` with your own separator.
- **Masking**: `mask` hides characters in the cells, on screen only; the typing echo and screen
  readers can still speak them unless you opt in to `secureTextEntry` (React Native) or
  `type="password"` (web).
- **Direction**: left to right by default, also in right-to-left apps and pages; `direction="rtl"`
  on request.
- **Controlled or uncontrolled**: `value` + `onChange`, or `defaultValue`; `onComplete` fires once
  per completed code (when controlled, once your state accepts it, as is or normalised).
- **Accessibility**: one labelled field, with the cells hidden from screen readers. React Native
  announces completion and errors and reports progress on iOS; the web links an `errorMessage` to
  the input and announces it.
- **React Native**: zero native dependencies, Expo Go, New Architecture and the legacy
  architecture, opt-in clipboard autofill, Android SMS API recipes.
- **Web**: server rendering and hydration, React Server Components (`'use client'`), native form
  validation and `autoSubmit`.

## Supported versions

| Package                   | Declared peer range                     | Tested                                                                                                                                                                                                                                  |
| ------------------------- | --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `react-native-otp-inputs` | `react-native` >= 0.76, `react` >= 18.3 | Jest suite against the newest React Native 0.76.x with React 18.3.x (the floor: 0.76.9 with React 18.3.1 on 2026-12-02) and against the latest React Native (0.88.1 with React 19.3.0 on 2026-12-02); a smoke test on the iOS Simulator |
| `@r5n/otp-react`          | `react` >= 18.2                         | Vitest suite (client, server rendering, hydration) in happy-dom on React 19.3.0, and in CI against the floor (React 18.2.0) and the latest React                                                                                        |
| `@r5n/otp-core`           | none                                    | Vitest suite on Node.js 24, in Node and happy-dom; the build targets ES2020                                                                                                                                                             |

The floor and latest runs are separate CI jobs (`React Native floor`, `React Native latest`,
`React floor`, `React latest`). The workspace suites of all three packages passed locally on
2026-12-02. All automated tests run in JavaScript test environments; the only device-like run is
the iOS Simulator smoke test described below.

## Status and verification

v8 is a rewrite. It was smoke-tested on the iOS Simulator (iOS 27.1) and on an Android emulator
(API 35, Pixel 7), both in Expo Go (debug builds), and in unit tests. **Not verified: release
builds, physical devices, Samsung Keyboard/SwiftKey, hardware keyboards, TalkBack gestures and
focus order, TalkBack speech inside a secure field (inconclusive), VoiceOver, real SMS autofill,
API levels other than 35, and the Android clipboard read on window focus outside Expo Go.** The
code behind the central claim (one invisible input takes taps anywhere on the row, keeps the caret
at the end, shows Paste on an empty field, applies each paste once) held up on both. On Android the
keyboard also stayed up after focus (#304), paste over a partial code worked (#302), no keystroke
was lost, dark mode and 200% font scale rendered correctly, the code was a single accessible
element, TalkBack spoke its label and value, the v7 wrapper's `secureTextEntry` gave a secure field
with the number pad, and a parent that upper-cases the code got one `onComplete`. The
[React Native platform notes](docs/platform-notes/react-native.md) list what to check and the open
React Native bugs that may affect you. Please report what you see
with the [bug report form](https://github.com/r5n-labs/react-native-otp-inputs/issues/new/choose).

Upgrading from v7? The v7 API still works, deprecated; read the
[migration guide](docs/migration/v7-to-v8.md).

## Documentation

The [documentation index](docs/README.md) lists every guide: getting started, API references,
styling, forms, autofill and clipboard, accessibility, testing, troubleshooting, architecture and
the FAQ.

## Contributing

Bug reports, device test results and pull requests are welcome. Read
[CONTRIBUTING.md](CONTRIBUTING.md) and the [code of conduct](CODE_OF_CONDUCT.md). Security issues:
[SECURITY.md](SECURITY.md).

## Licence

MIT; see [LICENCE](LICENCE). Each package also ships its own `LICENSE` file.

## Credits

Created by Damian Sznajder and Michal Kantor (`kantorm`). v8 builds on reports and patches from
`Fay-Hu`, `xjdqq`, `alikazemkhanloo`, `hirbod`, `crieggalder`, `JohnBerd`, `ahansson89`,
`lovelytingy`, `manish-vasisst103`, `mapirpg`, `ozdemiremrah`, `yogeshmuli` and
[everyone else who contributed](https://github.com/r5n-labs/react-native-otp-inputs/graphs/contributors).
