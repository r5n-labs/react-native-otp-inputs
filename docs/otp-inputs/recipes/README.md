# Recipes

Copy-paste integrations of [`@r5n/otp-core`](../core/overview.md) and its
[DOM binder](../core/dom-binder.md). They are code to adapt, not packages: no extra dependency to
install or keep up to date. Each page starts with the exact versions it was verified with and how.

| Recipe                                         | Shows                                                                                                  | Framework version       | Verification                                                          |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ----------------------- | --------------------------------------------------------------------- |
| [Vanilla](vanilla.md)                          | `mountOtpField()`, a verify form, use without a build step                                             | none (TypeScript 7.0.2) | executed in happy-dom (10 tests), type-checked                        |
| [Vue](vue.md)                                  | `useOtp` composable, `OtpInput.vue` with `v-model`                                                     | Vue 3.5.46              | executed in happy-dom (12 tests), `vue-tsc`                           |
| [Svelte](svelte.md)                            | attachment and `use:` action, runes component with `bind:value`                                        | Svelte 5.59.2           | executed in happy-dom (12 tests), `svelte-check`                      |
| [Solid](solid.md)                              | `OtpInput` component, Solid 1.9 variant                                                                | Solid 2.0.4 and 1.9.20  | executed in happy-dom (12 and 11 tests), `tsc`                        |
| [Angular](angular.md)                          | standalone directive and component, signals, two-way binding, Signal Forms                             | Angular 22.3.2          | executed with `ng test` in happy-dom (12 tests), strict templates     |
| [Lit](lit.md)                                  | reactive controller, custom element with shadow DOM, form association                                  | Lit 3.3.3               | executed in happy-dom (10 tests); form association only with a stub   |
| [Native forms](web-forms.md)                   | `name`, `FormData`, validation, `requestSubmit`, wrong-code reset, resend countdown, password managers | any                     | executed in happy-dom (8 tests)                                       |
| [SMS, autofill and paste](sms-and-autofill.md) | message format, WebOTP, Safari and Android behaviour, a paste button                                   | any                     | executed against stubbed browser APIs (5 tests); devices not verified |

All recipes were verified on 2026-12-03 with Vitest 5.1.2, happy-dom 21.0.4 and `@r5n/otp-core`
0.0.0 packed from this branch at 92e7860, each in a throwaway project outside the repository. The
code on the pages is copied byte for byte from the tested files, and a script checks that it still
is; code that was not executed starts with an `illustrative` comment. Nothing here was run in a real
browser or on a device, and server-side rendering was not executed.

## What every recipe shares

- **Markup**: `<div class="otp">` holds the real `<input>` and an `aria-hidden` row
  `<div class="otp-cells">` of cells. State is exposed as boolean `data-*` attributes:
  `data-focused` and `data-complete` on the root, `data-filled`, `data-active` and `data-group-end`
  on cells.
- **Styling**: one stylesheet, in [styling the cells](../core/dom-binder.md#styling-the-cells).
- **Accessibility**: the input carries the accessible name; see
  [accessibility](../core/dom-binder.md#accessibility).
- **Lifecycle**: one controller per component; `attachOtpInput` on mount (client only); option
  changes through `controller.update()` after render; on unmount the binder's disposer, then
  `controller.destroy()`.
- **Controlled values**: the parent's value is reported with `update({ value })`, which never
  fires `onChange`; edits are optimistic and reverted if the parent keeps its value, and
  `onComplete` waits until that report confirms the complete code, so it fires from the
  framework's reconcile step (effect, watcher, `willUpdate`), after the render
  ([rules](../core/concepts.md#controlled-and-uncontrolled-values)).

React and React Native have their own packages: `@r5n/otp-react` and `react-native-otp-inputs`.
