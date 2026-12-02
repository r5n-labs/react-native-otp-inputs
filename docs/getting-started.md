# Getting started

Pick the package for your platform. All three share the same behaviour, because the adapters are
thin layers over [`@r5n/otp-core`](core/overview.md).

| You build with                                       | Install                            | Start here                                                             |
| ---------------------------------------------------- | ---------------------------------- | ---------------------------------------------------------------------- |
| React Native or Expo (iOS, Android)                  | `react-native-otp-inputs`          | [React Native](react-native/getting-started.md)                        |
| React DOM: Vite, Next.js, Remix, React Router, Astro | `@r5n/otp-react`                   | [React (web)](react/getting-started.md)                                |
| Vue, Svelte, Solid, Angular, Lit or no framework     | `@r5n/otp-core`                    | [Core overview](core/overview.md) and the [recipes](recipes/README.md) |
| React Native Web                                     | `@r5n/otp-react` for the web build | [Platform notes](platform-notes/react-native.md#react-native-web)      |
| Upgrading from `react-native-otp-inputs` v7          | `react-native-otp-inputs`          | [Migration guide](migration/v7-to-v8.md)                               |

## How it works, in one paragraph

Every adapter renders **one real text field** (`TextInput` or `<input>`) on top of the visual
cells, invisible but interactive. The platform handles typing, Backspace, the paste menu, SMS
autofill and screen readers, exactly as for any text field. Each native change goes to the core
controller, which filters characters, finds a code in pasted text, decides whether the code is
complete and calls `onChange` and `onComplete`. The cells draw the controller's state. Details and
the reasons are in the [architecture](architecture.md) page.

## The same field on each platform

React Native:

```tsx
import { OtpInput } from 'react-native-otp-inputs';
import { verifyCode } from './api';

export function NativeCode() {
  return <OtpInput length={6} onComplete={verifyCode} />;
}
```

React on the web:

```tsx
import { OtpInput } from '@r5n/otp-react';
import { verifyCode } from './api';

export function WebCode() {
  return <OtpInput length={6} onComplete={verifyCode} />;
}
```

Plain TypeScript with the DOM binder: see the [vanilla recipe](recipes/vanilla.md).

The props have the same names where the concepts match (`length`, `charset`, `casing`, `groups`,
`value`, `defaultValue`, `onChange`, `onComplete`, `mask`, `placeholder`, `error`, `direction`),
and the default accessible name is the same. The differences are listed in the
[React API reference](react/api.md#differences-from-the-react-native-package).
