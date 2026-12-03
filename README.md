# R5N frontend packages

This repository holds R5N's open-source frontend packages for React Native and the web, grouped by
product. Each product has a headless core with no framework dependency and adapters for React and
React Native, and every package is published to npm on its own. Looking for
`react-native-otp-inputs`? Its README is in
[`packages/otp-react-native`](packages/otp-react-native/README.md).

## Products and packages

| Product                                 | Package                                                          | npm                                                                                                                   | For                                                |
| --------------------------------------- | ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| [OTP inputs](docs/otp-inputs/README.md) | [`react-native-otp-inputs`](packages/otp-react-native/README.md) | [![npm](https://img.shields.io/npm/v/react-native-otp-inputs)](https://www.npmjs.com/package/react-native-otp-inputs) | React Native and Expo                              |
|                                         | [`@r5n/otp-react`](packages/otp-react/README.md)                 | [![npm](https://img.shields.io/npm/v/@r5n/otp-react)](https://www.npmjs.com/package/@r5n/otp-react)                   | React DOM: Vite, Next.js, Remix and React Router   |
|                                         | [`@r5n/otp-core`](packages/otp-core/README.md)                   | [![npm](https://img.shields.io/npm/v/@r5n/otp-core)](https://www.npmjs.com/package/@r5n/otp-core)                     | Any framework, or none: the logic and a DOM binder |

### OTP inputs

One-time code inputs that behave like a single text field: **one real text field with N cells
drawn over it**, so the platform keeps typing, deletion, paste, SMS autofill and accessibility.

- **`react-native-otp-inputs`**: one invisible `TextInput` over the cells. No native code, so Expo
  Go runs it; the v7 API still works, deprecated. Peers: `react-native` >= 0.86, `react` >= 19.2.3.
- **`@r5n/otp-react`**: one invisible `<input>` over styled slots, with no CSS shipped. Server
  rendering, hydration, native forms and `autoSubmit`. Peer: `react` >= 19.
- **`@r5n/otp-core`**: all the behaviour (filtering, finding a code in a pasted SMS, the caret,
  completion, cell state) and a DOM binder for any `<input>`, with recipes for Vue, Svelte,
  Solid, Angular, Lit and plain JavaScript. No dependencies.

```sh
npm install react-native-otp-inputs
```

```tsx
import { OtpInput } from 'react-native-otp-inputs';

export function VerifyScreen({ onCode }: { onCode: (code: string) => void }) {
  return <OtpInput length={6} autoFocus onComplete={onCode} />;
}
```

More in the [OTP inputs documentation](docs/otp-inputs/README.md): features, supported versions
and how they are tested, and a guide per package. Upgrading from v7? Read the
[migration guide](docs/otp-inputs/migration/v7-to-v8.md).

## Status and verification

OTP inputs v8 is a rewrite. It was smoke-tested on the iOS Simulator (iOS 27.1) and on an Android
emulator (API 35, Pixel 7), both in Expo Go (debug builds), and in unit tests. **Not verified:
release builds, physical devices, Samsung Keyboard/SwiftKey, hardware keyboards, TalkBack gestures
and focus order, TalkBack speech inside a secure field (inconclusive), VoiceOver, real SMS
autofill, API levels other than 35, and the Android clipboard read on window focus outside Expo
Go.** The code behind the central claim (one invisible input takes taps anywhere on the row, keeps
the caret at the end, shows Paste on an empty field, applies each paste once) held up on both. On
Android the keyboard also stayed up after focus (#304), paste over a partial code worked (#302), no
keystroke was lost, dark mode and 200% font scale rendered correctly, the code was a single
accessible element, TalkBack spoke its label and value, the v7 wrapper's `secureTextEntry` gave a
secure field with the number pad, and a parent that upper-cases the code got one `onComplete`. The
[React Native platform notes](docs/otp-inputs/platform-notes/react-native.md) list what to check
and the open React Native bugs that may affect you. Please report what you see with the
[bug report form](https://github.com/r5n-labs/react-native-otp-inputs/issues/new/choose).

## Working in the repository

You need [Bun](https://bun.sh) 1.4.5; the repository's tooling runs on Bun alone, so contributors
need no Node.js ([`.nvmrc`](.nvmrc) only feeds the release job that publishes to npm).

```sh
bun install
bun run verify
```

`bun run verify` runs what CI's main jobs run: lint, build, type checks, tests with coverage (the
packages and `tools/`), package lint, tarball and entry-point checks, and size budgets. Packages live in
`packages/<product>-<role>`, for example `packages/otp-react-native`; the folder name is not the
npm name.

- [CONTRIBUTING.md](CONTRIBUTING.md): set-up, scripts, tests, release notes and code style.
- [Monorepo guide](docs/monorepo.md): layout, naming, package metadata, adding a package and the
  conventions every package follows.
- [Release guide](.github/RELEASING.md): how Sisyphus and the release workflows publish.

## Documentation

The [documentation index](docs/README.md) lists every product's guides (getting started, API
references, styling, forms, autofill and clipboard, accessibility, testing, troubleshooting,
architecture and the FAQ) and the pages about the repository.

## Contributing

Bug reports, device test results and pull requests are welcome. Read
[CONTRIBUTING.md](CONTRIBUTING.md) and the [code of conduct](CODE_OF_CONDUCT.md). Security issues:
[SECURITY.md](SECURITY.md).

## Licence

MIT; see [LICENCE](LICENCE). Each package also ships its own `LICENSE` file.

## Credits

OTP inputs was created by Damian Sznajder and Michal Kantor (`kantorm`). v8 builds on reports and
patches from `Fay-Hu`, `xjdqq`, `alikazemkhanloo`, `hirbod`, `crieggalder`, `JohnBerd`,
`ahansson89`, `lovelytingy`, `manish-vasisst103`, `mapirpg`, `ozdemiremrah`, `yogeshmuli` and
[everyone else who contributed](https://github.com/r5n-labs/react-native-otp-inputs/graphs/contributors).
