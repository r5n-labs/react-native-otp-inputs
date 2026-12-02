# Documentation

One-time code inputs built from one real text field with cells drawn over it, a headless core and
adapters for React Native and React. Start with [getting started](getting-started.md) to pick a
package.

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
| [Testing](react-native/testing.md)                                           | Jest set-up and React Native Testing Library examples                           |
| [Troubleshooting](react-native/troubleshooting.md)                           | symptoms, causes and fixes                                                      |
| [Platform notes](platform-notes/react-native.md)                             | the hidden input, platform facts, open React Native bugs, device checklist      |

## React (web): `@r5n/otp-react`

| Page                                                           | Covers                                                                  |
| -------------------------------------------------------------- | ----------------------------------------------------------------------- |
| [Getting started](react/getting-started.md)                    | install, a first form, controlled values, the ref                       |
| [API reference](react/api.md)                                  | every prop, the ref, `useOtp` and the types                             |
| [Styling](react/styling.md)                                    | data attributes, plain CSS, Tailwind, a fake caret                      |
| [Forms](react/forms.md)                                        | native forms, `autoSubmit`, server actions, react-hook-form, Formik     |
| [Server rendering and frameworks](react/ssr-and-frameworks.md) | Next.js, Remix and React Router, hydration, React 18 and 19, StrictMode |

## Core: `@r5n/otp-core`

| Page                             | Covers                                                              |
| -------------------------------- | ------------------------------------------------------------------- |
| [Overview](core/overview.md)     | the mental model, install, a quick start                            |
| [Concepts](core/concepts.md)     | options, normalisation, extraction, callbacks, controlled values    |
| [API reference](core/api.md)     | every function, the controller and the types                        |
| [DOM binder](core/dom-binder.md) | `attachOtpInput`: attributes, events, styling, caret, accessibility |

## Recipes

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
| [Contributing](../CONTRIBUTING.md)               | set-up, scripts, tests, changesets, code style                    |
| [Code of conduct](../CODE_OF_CONDUCT.md)         | expected behaviour and reporting                                  |
| [Security policy](../SECURITY.md)                | supported versions and private reporting                          |
