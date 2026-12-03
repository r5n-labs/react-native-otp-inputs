# R5N frontend packages

[![CI](https://github.com/r5n-labs/react-native-otp-inputs/actions/workflows/ci.yml/badge.svg?branch=develop)](https://github.com/r5n-labs/react-native-otp-inputs/actions/workflows/ci.yml)
[![MIT licence](https://img.shields.io/badge/licence-MIT-blue.svg)](LICENCE)

Open-source frontend packages for React Native and the web, grouped by product. Each product has a
headless core with no framework dependency and adapters for React and React Native; every package
is published to npm on its own.

Looking for `react-native-otp-inputs`? Its successor is `@r5n/otp-react-native`, the React Native
package of the first product, [OTP inputs](#otp-inputs); its README is in
[`packages/otp-react-native`](packages/otp-react-native/README.md). Version 7 stays on npm under
the old name.

## OTP inputs

One-time code inputs that behave like a single text field: **one real text field with N cells
drawn over it**, so the platform keeps typing, deletion, paste, SMS autofill and accessibility.

<p align="center">
  <img src="docs/assets/rn-basic.gif" alt="Six cells fill one by one as digits are typed, then Verified appears" width="32%" />
  <img src="docs/assets/rn-error.gif" alt="A wrong code turns the cells red, the field clears itself and the right code is accepted" width="32%" />
  <img src="docs/assets/rn-grouped.gif" alt="A masked six digit PIN in two groups of three" width="32%" />
</p>

<p align="center"><sub>React Native in Expo Go on the iOS Simulator. The code for every recording is in the <a href="docs/otp-inputs/examples.md">examples</a>.</sub></p>

- **Autofill and paste that work.** iOS one-time-code suggestions, Android SMS autofill and
  `autocomplete="one-time-code"` on the web. A pasted "Your code is 123-456." becomes `123456`.
- **Accessible by construction.** One labelled field; the cells are decoration.
- **Yours to style.** Per-state styles, `renderCell`, groups and separators, masking, right to
  left. The web package ships no CSS.
- **No native code.** Expo Go runs the React Native package. The web package renders on the
  server and hydrates cleanly.
- **Small.** 9.0 kB for React Native and 7.6 kB for the web package, each with `@r5n/otp-core`,
  minified and gzipped (`bun run size`).

| Package                                                        | npm                                                                                                               | For                                                |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| [`@r5n/otp-react-native`](packages/otp-react-native/README.md) | [![npm](https://img.shields.io/npm/v/@r5n/otp-react-native)](https://www.npmjs.com/package/@r5n/otp-react-native) | React Native and Expo                              |
| [`@r5n/otp-react`](packages/otp-react/README.md)               | [![npm](https://img.shields.io/npm/v/@r5n/otp-react)](https://www.npmjs.com/package/@r5n/otp-react)               | React DOM: Vite, Next.js, Remix and React Router   |
| [`@r5n/otp-core`](packages/otp-core/README.md)                 | [![npm](https://img.shields.io/npm/v/@r5n/otp-core)](https://www.npmjs.com/package/@r5n/otp-core)                 | Any framework, or none: the logic and a DOM binder |

`@r5n/otp-core` holds all the behaviour (filtering, finding a code in a pasted SMS, the caret,
completion, the state of every cell) and a DOM binder for any `<input>`, with recipes for Vue,
Svelte, Solid, Angular, Lit and plain JavaScript. The two adapters are thin layers over it.

### Quick start

**React Native and Expo.** Peers: `react-native` >= 0.86 and `react` >= 19.2.3.

```sh
npm install @r5n/otp-react-native
```

```tsx
import { OtpInput } from '@r5n/otp-react-native';

export function VerifyScreen({ onCode }: { onCode: (code: string) => void }) {
  return <OtpInput length={6} autoFocus onComplete={onCode} />;
}
```

**React on the web.** Peer: `react` >= 19.

<p align="center">
  <img src="docs/assets/react-web.gif" alt="Six slots in two groups of three fill one by one in a browser, then Verified appears" width="48%" />
</p>

```sh
npm install @r5n/otp-react
```

```tsx
import { OtpInput } from '@r5n/otp-react';

export function VerifyForm() {
  return (
    <form method="post" action="/verify">
      <label htmlFor="code">Verification code</label>
      <OtpInput id="code" name="code" length={6} groups={[3, 3]} autoSubmit />
      <button type="submit">Verify</button>
    </form>
  );
}
```

The slots carry `data-*` attributes and no styles: the
[web example](docs/otp-inputs/examples.md#verify-an-email) has the stylesheet behind the
recording. Any other framework, or none:
[`@r5n/otp-core`](packages/otp-core/README.md#quick-start).

Upgrading from `react-native-otp-inputs` v7? The package has a new name. Read the
[migration guide](docs/otp-inputs/migration/v7-to-v8.md); the v7 component still works from the new
package, deprecated.

## Status and verification

OTP inputs v8 is a rewrite. It was smoke-tested on the iOS Simulator (iOS 27.1) and on an Android
emulator (API 35, Pixel 7), both in Expo Go (debug builds), and in unit tests.

**Not verified:** release builds, physical devices, Samsung Keyboard and SwiftKey, hardware
keyboards, TalkBack gestures and focus order, TalkBack speech inside a secure field (inconclusive),
VoiceOver, real SMS autofill, API levels other than 35, and the Android clipboard read on window
focus outside Expo Go.

The central claim, that one invisible input takes taps anywhere on the row, keeps the caret at the
end, shows Paste on an empty field and applies each paste once, held up on both. The
[React Native platform notes](docs/otp-inputs/platform-notes/react-native.md) list every check, the
results, what to test on your own devices and the open React Native bugs that may affect you.
Please report what you see with the
[bug report form](https://github.com/r5n-labs/react-native-otp-inputs/issues/new/choose).

## Documentation

- [OTP inputs documentation](docs/otp-inputs/README.md): features, supported versions and how they
  are tested, and a guide per package.
- [Examples](docs/otp-inputs/examples.md): the recordings above, with their code.
- The [documentation index](docs/README.md) lists every guide (getting started, API references,
  styling, forms, autofill and clipboard, accessibility, testing, troubleshooting, architecture and
  the FAQ) and the pages about the repository.

## Working in the repository

You need [Bun](https://bun.sh) 1.4.5; the repository's tooling runs on Bun alone, so contributors
need no Node.js ([`.nvmrc`](.nvmrc) only feeds the release job that publishes to npm).

```sh
bun install
bun run verify
```

`bun run verify` runs what CI's main jobs run: lint, build, type checks, tests with coverage (the
packages and `tools/`), package lint, tarball and entry-point checks, and size budgets. Packages
live in `packages/<product>-<role>`, for example `packages/otp-react-native`; the folder name is
not the npm name. The default branch is `develop`.

- [CONTRIBUTING.md](CONTRIBUTING.md): set-up, scripts, tests, release notes and code style.
- [Monorepo guide](docs/monorepo.md): layout, naming, package metadata, adding a package and the
  conventions every package follows.
- [Release guide](.github/RELEASING.md): how Sisyphus and the release workflows publish.

## Contributing

Bug reports, device test results and pull requests are welcome. Read
[CONTRIBUTING.md](CONTRIBUTING.md). Security issues:
[SECURITY.md](SECURITY.md).

## Licence

MIT; see [LICENCE](LICENCE). Each package also ships its own `LICENSE` file.

## Credits

OTP inputs was created by Damian Sznajder and Michal Kantor (`kantorm`). v8 builds on reports and
patches from `Fay-Hu`, `xjdqq`, `alikazemkhanloo`, `hirbod`, `crieggalder`, `JohnBerd`,
`ahansson89`, `lovelytingy`, `manish-vasisst103`, `mapirpg`, `ozdemiremrah`, `yogeshmuli` and
[everyone else who contributed](https://github.com/r5n-labs/react-native-otp-inputs/graphs/contributors).
