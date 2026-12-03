# OTP inputs

One-time code inputs that behave like a single text field. Each input is **one real text field
with N cells drawn over it**: the platform keeps typing, deletion, paste, SMS autofill and
accessibility, and the cells only show the value. The behaviour lives in a headless,
framework-independent core, with adapters for React Native and React on the web. Start with
[getting started](getting-started.md) to pick a package, or see it work in the
[examples](examples.md).

| Package                                                                | Folder                      | For                                                |
| ---------------------------------------------------------------------- | --------------------------- | -------------------------------------------------- |
| [`react-native-otp-inputs`](../../packages/otp-react-native/README.md) | `packages/otp-react-native` | React Native and Expo                              |
| [`@r5n/otp-react`](../../packages/otp-react/README.md)                 | `packages/otp-react`        | React DOM: Vite, Next.js, Remix and React Router   |
| [`@r5n/otp-core`](../../packages/otp-core/README.md)                   | `packages/otp-core`         | Any framework, or none: the logic and a DOM binder |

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
- **React Native**: zero native dependencies, Expo Go, the New Architecture (the only one on the
  supported React Native versions), opt-in clipboard autofill, Android SMS API recipes.
- **Web**: server rendering and hydration, React Server Components (`'use client'`), native form
  validation and `autoSubmit`.
- **Any other framework**: `@r5n/otp-core` holds all the behaviour (character filtering, finding a
  code in a pasted SMS, mapping edits and the caret, completion and the state of every cell), and
  `@r5n/otp-core/dom` binds it to any `<input>`; see the [recipes](#recipes).

## Supported versions

| Package                   | Declared peer range                       | Tested                                                                                                                                                                                                                                                                                                                                                |
| ------------------------- | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `react-native-otp-inputs` | `react-native` >= 0.86, `react` >= 19.2.3 | `bun test` suite on a `react-native` test double, plus a type check against the real React Native types, in CI against the newest React Native 0.86.x with React 19.2.x (the floor: 0.86.3 with React 19.2.9 on 2026-12-02) and against the latest (0.88.1 with React 19.3.0 on 2026-12-02); smoke tests on the iOS Simulator and an Android emulator |
| `@r5n/otp-react`          | `react` >= 19                             | `bun test` suite (client, server rendering, hydration) in happy-dom on React 19.3.0, and in CI against the floor (React 19.0.9 on 2026-12-02) and the latest React (19.3.1)                                                                                                                                                                           |
| `@r5n/otp-core`           | none                                      | `bun test` suite, with happy-dom for the DOM binder; CI also loads the built entries under Node and Bun. The published JavaScript is ES2021                                                                                                                                                                                                           |

The floor and latest runs are separate CI jobs. All automated tests run in JavaScript test
environments, and the React Native suites run on a thin test double of `react-native`, not on the
real native layer; the only device-like runs are the iOS Simulator and Android emulator smoke tests
described in
[status and verification](../../README.md#status-and-verification) and the
[React Native platform notes](platform-notes/react-native.md).

## React Native: `react-native-otp-inputs`

| Page                                                                         | Covers                                                                          |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| [Getting started](react-native/getting-started.md)                           | install (bare React Native and Expo), a first screen, controlled values         |
| [API reference](react-native/api.md)                                         | every prop, ref method, hook field and type, with defaults                      |
| [Styling](react-native/styling.md)                                           | cell states, `renderCell`, mask, groups, right-to-left, font scaling, dark mode |
| [Forms and validation](react-native/forms-and-validation.md)                 | `onComplete`, controlled values, clearing a wrong code, resend, form libraries  |
| [Autofill, paste, SMS and clipboard](react-native/autofill-and-clipboard.md) | iOS and Android autofill, SMS APIs, clipboard providers, prompts                |
| [Headless hook](react-native/headless-hook.md)                               | `useOtpInput` with your own layout                                              |
| [Accessibility](react-native/accessibility.md)                               | screen readers, announcements, localisation, masked codes                       |
| [Testing](react-native/testing.md)                                           | Jest set-up and React Native Testing Library examples (for your own tests)      |
| [Troubleshooting](react-native/troubleshooting.md)                           | symptoms, causes and fixes                                                      |
| [Platform notes](platform-notes/react-native.md)                             | the hidden input, platform facts, open React Native bugs, device checklist      |

## React (web): `@r5n/otp-react`

| Page                                                           | Covers                                                              |
| -------------------------------------------------------------- | ------------------------------------------------------------------- |
| [Getting started](react/getting-started.md)                    | install, a first form, controlled values, the ref                   |
| [API reference](react/api.md)                                  | every prop, the ref, `useOtp` and the types                         |
| [Styling](react/styling.md)                                    | data attributes, plain CSS, Tailwind, a fake caret                  |
| [Forms](react/forms.md)                                        | native forms, `autoSubmit`, server actions, react-hook-form, Formik |
| [Server rendering and frameworks](react/ssr-and-frameworks.md) | Next.js, Remix and React Router, hydration, React 19, StrictMode    |

## Core: `@r5n/otp-core`

| Page                             | Covers                                                              |
| -------------------------------- | ------------------------------------------------------------------- |
| [Overview](core/overview.md)     | the mental model, install, a quick start                            |
| [Concepts](core/concepts.md)     | options, normalisation, extraction, callbacks, controlled values    |
| [API reference](core/api.md)     | every function, the controller and the types                        |
| [DOM binder](core/dom-binder.md) | `attachOtpInput`: attributes, events, styling, caret, accessibility |

## Recipes

Tested recipes for `@r5n/otp-core` and its DOM binder in other frameworks.

| Page                                                   | Covers                                 |
| ------------------------------------------------------ | -------------------------------------- |
| [Recipes index](recipes/README.md)                     | what every recipe shares, verification |
| [Vanilla](recipes/vanilla.md)                          | no framework                           |
| [Vue](recipes/vue.md)                                  | composable and component               |
| [Svelte](recipes/svelte.md)                            | attachment, action and component       |
| [Solid](recipes/solid.md)                              | component                              |
| [Angular](recipes/angular.md)                          | directive, component, Signal Forms     |
| [Lit](recipes/lit.md)                                  | reactive controller and custom element |
| [Native forms](recipes/web-forms.md)                   | `FormData`, validation, reset, resend  |
| [SMS, autofill and paste](recipes/sms-and-autofill.md) | message format, WebOTP, a paste button |

## Everything else

| Page                                             | Covers                                                            |
| ------------------------------------------------ | ----------------------------------------------------------------- |
| [Migrating from v7 to v8](migration/v7-to-v8.md) | why v8, the compatibility path, every v7 prop, behaviour changes  |
| [Architecture](architecture.md)                  | layers, data flow, design decisions, writing an adapter, releases |
| [FAQ](faq.md)                                    | short answers to common questions                                 |

Repository-wide pages (contributing, the monorepo guide, releasing) are listed in the
[documentation index](../README.md).
