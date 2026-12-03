# Architecture

How the packages fit together, what happens on a keystroke and on a paste, and why the design is
what it is. For contributors and for anyone writing an adapter for another framework.

## Layers

```text
                 your app
                    |
   +----------------+-----------------+----------------------+
   |                                  |                      |
@r5n/otp-react-native        @r5n/otp-react          recipes (Vue, Svelte,
  OtpInput, useOtpInput          OtpInput, useOtp        Solid, Angular, Lit,
  default export (v7, deprecated)                        vanilla): your code
   |  TextInput events                |                      |
   |                                  +----------+-----------+
   |                                             |
   |                                   @r5n/otp-core/dom
   |                                   attachOtpInput: <input> events,
   |                                   attributes, mirroring
   |                                             |
   +---------------------+-----------------------+
                         |
                   @r5n/otp-core
   createOtpController: state, callbacks, subscriptions
   pure functions: sanitize, extractCode, applyInput, getSlots, resolveOptions
```

| Package                 | Owns                                                                                                                                    | Depends on                           |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| `@r5n/otp-core`         | what an edit means, the value, the selection, completion, cell state, callbacks                                                         | nothing                              |
| `@r5n/otp-core/dom`     | wiring one `<input>` to a controller: events, attributes, writing value and caret back, form reset                                      | the core, the DOM                    |
| `@r5n/otp-react`        | React lifecycle (StrictMode, `<Activity>`, SSR), slot markup and data attributes, forms, the ref                                        | the core and its DOM binder; `react` |
| `@r5n/otp-react-native` | the hidden `TextInput` and its platform props, default cells, accessibility value and announcements, clipboard autofill, the v7 wrapper | the core; `react`, `react-native`    |

Nothing above the core decides what a character, a paste or a deletion means; nothing in the core
knows about rendering.

## One keystroke

**React Native.** The user types `3` into a field that holds `12`.

1. The native `TextInput` changes its text to `123` and emits `onChangeText('123')`.
2. `useOtpInput` calls `controller.input('123')`. No selection is passed: the caret is kept at the
   end, so the core can tell what changed by comparing with the current value.
3. The core sanitises the inserted text (`charset`, `casing`, normalisation), applies it at the
   caret within `length`, and stores value `123` with the caret at 3.
4. The core notifies its subscribers, then calls `onChange('123')`, and `onComplete` if the value
   just became a different complete code. When the input is controlled, `onComplete` waits for the
   adapter's next `update({ value })`, after the parent re-rendered: it fires with the parent's
   value if that is the same code or a normalised complete one (upper-cased, for example), and not
   if the parent kept its previous value or reported an incomplete one.
5. `useSyncExternalStore` re-renders `OtpInput` with the new snapshot. Only the cells whose state
   changed re-render (cells are memoised on primitives).
6. The `TextInput` is controlled (`value={snapshot.value}`). If the core rejected a character
   (`a` in a numeric code), React Native writes the old text back, so the rejected character
   never stays in the native buffer.
7. `onSelectionChange` reports the caret; if it is not at the end (a tap in the middle), it is
   moved back with `setSelection`.
8. On completion, the component announces "Code complete" and blurs if `blurOnComplete` is set.

**Web (`@r5n/otp-react` or any binder user).** The user types `3` into `12`.

1. The `<input>` fires `input` with `value` `123` and the caret at 3.
2. The DOM binder calls `controller.input('123', { start: 3, end: 3 })`. Selections count code
   points, so the binder converts UTF-16 offsets.
3. The core applies the edit as above and fires `onChange` and, when complete, `onComplete`.
   `@r5n/otp-react` then submits the form if `autoSubmit` is set (`form.requestSubmit()`, or a
   temporary submit button where that is missing).
4. The binder writes the sanitised value and caret back to the input only where they differ, so
   the caret never jumps. During IME composition it writes nothing until the composition ends.
5. `@r5n/otp-react` re-renders the slots with new data attributes. It reads the controller's
   snapshot with `useSyncExternalStore`, so the edit and a controlled parent's state update render
   together.

## One paste or autofill

The user has typed `12` and then pastes "Your code is 123-456." (or iOS inserts `123456` from
Messages).

**React Native.** The native field inserts the text at the caret and emits one `onChangeText`
with `12Your code is 123-456.`. No `maxLength` is set, so nothing is truncated natively. The core
sees an insertion longer than the free room, runs `extractCode` on the inserted text, finds
`123456`, and, because it is a whole code, replaces the value with it. `onChange('123456')` and
`onComplete('123456')` fire once each. The controlled `value` writes `123456` back. Had the text
held no code and been longer than the free room, the core would have rejected the edit: no
callback, and the field keeps `12`.

**Web.** The binder handles the `paste` event itself: it reads the clipboard text, builds the text
the field would contain, calls `controller.input` with it, and prevents the browser's default
insertion. Autofill has no paste event; it arrives as an `input` event with the whole code, which
follows the keystroke path above. Either way the core runs the same rules as on React Native.

**Programmatic.** `ref.setValue(smsBody)` (an SMS API, a paste button, clipboard autofill) calls
`controller.setValue`, which extracts the code from text longer than `length` and fires the same
callbacks. Text that is neither a code nor a bare partial code (an SMS module's
`'Timeout Error.'`) is ignored.

The rules for what a change means are in
[`applyInput`](core/concepts.md#applyinput-what-one-native-edit-means) and
[`extractCode`](core/concepts.md#extractcode-find-a-code-in-free-text).

## Why one hidden input

v7 rendered one `TextInput` per digit and moved focus between them. Almost every long-standing
bug came from that: keyboards closing between digits, focus jumping, iOS autofill putting the whole
code into the first box, paste working on one platform only, screen readers announcing six
fields. One real text field covering the cells gives, for free:

- the platform's own typing, deletion, selection and long-press menu;
- autofill that sees one field with the one-time-code hint and fills it in one change;
- one element for screen readers, with a real label;
- no focus moves, so no keyboard flicker and no lost keystrokes between fields.

The cost is that the input must stay invisible but interactive, which takes platform-specific
care: see the [React Native platform notes](platform-notes/react-native.md#the-hidden-input) and
[React styling](react/styling.md#the-input).

## Why a headless core

The hard part of a code input is deciding what each native edit means: a paste over a selection,
an autofill after two typed digits, a deletion in the middle, Arabic-Indic digits, an emoji. That
logic is the same on every platform. Keeping it in a dependency-free package means:

- one implementation, tested once with fast pure-function tests;
- React Native, React and every recipe behave the same way;
- adapters stay small: they wire events and render state.

## Package boundaries

- The core has no dependencies and no knowledge of React or React Native. Its DOM binder is a
  separate entry point (`@r5n/otp-core/dom`) so React Native bundles never include it.
- Adapters never re-implement filtering or extraction; they call the controller.
- Callbacks fire only from native events and imperative calls, never from render. Adapters push
  props with `controller.update()` after commit; `update` never fires `onChange`, and fires
  `onComplete` only to answer a pending controlled completion (the parent accepted the code, as is
  or normalised).
- Public types are exported from each adapter, including the core types that appear in its API,
  so users need only one import.

## Writing a new adapter

For a framework without a recipe, follow the pattern of the existing ones (the
[vanilla](recipes/vanilla.md), [Vue](recipes/vue.md) and [Lit](recipes/lit.md) recipes are the
shortest to read):

1. Create one controller per component instance with `createOtpController(options)`. Create it
   once, not on every render.
2. Render a positioned root, the cells (decorative, `aria-hidden`), and one real `<input>` on top
   of them, covering the root. Use the [styling](core/dom-binder.md#styling-the-cells) rules: no
   `display: none`, `opacity: 0` or zero size.
3. After the input exists (on mount, client-side only), call `attachOtpInput(input, controller, options)`
   and keep the disposer.
4. Subscribe to the controller (`controller.subscribe`) and read `controller.getSnapshot()`; the
   snapshot changes identity only when something changed, so it fits signals and stores.
5. Render each cell from `snapshot.slots`: `char`, `isFilled`, `isActive`, group flags. Expose them
   as boolean data attributes.
6. Push changed props to the controller with `controller.update(...)` after rendering, never during
   it, including `value` after every render while controlled: that report reverts edits the
   parent did not accept and answers the deferred `onComplete` of one it did (as is or normalised). A present `value`
   means controlled; `value: undefined` means uncontrolled.
7. Wire `onChange` and `onComplete` through the controller options so that they fire from events
   only. Read the latest callbacks at call time.
8. Give the input an accessible name (`aria-label` or `aria-labelledby`) and `aria-invalid` for
   errors. See [accessibility](core/dom-binder.md#accessibility).
9. On unmount, call the binder's disposer, then `controller.destroy()`. If your framework re-runs
   lifecycle hooks for a kept component (as React's StrictMode does), create a new controller
   seeded with the last value instead of reusing a destroyed one.
10. Test the four paths with your framework's testing tools: typing, Backspace in the middle,
    paste of an SMS body, and a controlled value that the parent rejects. The recipes' test files
    are good templates; the [web forms recipe](recipes/web-forms.md) covers forms.

For a native platform without a DOM, skip the binder and call `controller.input(text, selection)`
from your text field's change event, as `useOtpInput` does.

## Testing strategy

| Layer            | Tools                                                                                                            | What is covered                                                                                                                             |
| ---------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Core             | `bun test`; happy-dom for the DOM binder; type tests checked by `tsc`                                            | every pure function, the controller's callback rules, randomised input sequences, regression tests named after old issues, server rendering |
| `@r5n/otp-react` | `bun test`, Testing Library and user-event in happy-dom; a child process for server rendering                    | typing, deletion, paste, autofill, IME composition, controlled values, forms, StrictMode, hydration, `<Activity>`, the ref                  |
| React Native     | `bun test` and React Native Testing Library 14 on a `react-native` test double, with a type-level fidelity check | hidden input props per platform, typing, paste, autofill, clipboard provider, accessibility value and announcements, the v7 wrapper         |
| Compatibility    | `tools/compat-rn.ts` and `tools/compat-react.ts` in CI                                                           | each adapter's suite against the oldest supported versions (React Native 0.86.x with React 19.2.x; React 19.0.x for the web) and the latest |
| Packages         | publint, Are the Types Wrong, tarball checks, entry points loaded under Bun and Node, `tools/size.ts`            | package exports, type resolution, packed files, loading as a consumer does, bundle size budgets                                             |

Each package enforces 100 per cent of lines and functions (Bun reports no branch coverage; the
branch logic was checked with mutation runs instead, see the
[monorepo guide](../monorepo.md#conventions)). The React Native suites run against a thin double of
`react-native`, so real `TextInput` behaviour and event order, the native `AppState` and
`useColorScheme`, platform defaults and Metro are not exercised by them. Tests are
integration-style: real controllers, real DOM events and real component trees, no mocked core. What
no test here covers: real browsers, iOS and Android devices, keyboards and screen readers. See
[platform notes](platform-notes/react-native.md#device-checklist).

## Versioning and releases

The three packages are versioned independently with
[Sisyphus](https://www.npmjs.com/package/@r5n/sisyphus), like every package in the repository:

1. A change that reaches users becomes a stone: a release note with a bump per package. Most are
   read from the conventional-commit title of the merged pull request; a stone written by hand
   (`bun run stone`) carries a longer note.
2. On `develop`, the release workflow keeps a release pull request up to date: it applies the
   pending stones, bumps versions, writes the changelogs and updates internal dependency ranges.
3. Merging that pull request publishes the changed packages to npm with provenance, tags them and
   creates GitHub releases.

`@r5n/otp-react-native` continues the version line of `react-native-otp-inputs` (v7, which stays
on npm), so it starts at v8; the other scoped packages start their own. The maintainer guide is [`.github/RELEASING.md`](../../.github/RELEASING.md); the
[monorepo guide](../monorepo.md) covers the repository as a whole.

## Design decisions

The decisions behind v8, in plain language.

| Decision                                                                  | Why                                                                                                                                                        |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One real text field over the cells, never one field per cell.             | Platform typing, paste, autofill and screen readers work unmodified; no focus hopping.                                                                     |
| No native `maxLength` on the field.                                       | Both platforms truncate pasted and autofilled text before JavaScript sees it, which would cut "Your code is 123456" to "Your c". The core decides instead. |
| A pasted or autofilled whole code replaces the value.                     | Autofill after two typed digits, or a code inserted twice, must still give the right code.                                                                 |
| Text without a code never becomes a complete code.                        | A long paste of noise is rejected, and `setValue` ignores text that is neither a code nor a partial code, such as an SMS module's error string.            |
| Rejected characters are written back out of the field at once.            | Otherwise the native text and the shown value drift apart.                                                                                                 |
| Callbacks fire only from user edits and imperative calls.                 | Controlled values and props never trigger `onChange`, so parents can set state freely and no callback runs during render.                                  |
| A controlled `onComplete` waits for the parent's `value`.                 | A parent that filters or rejects an edit is never asked to verify a code it did not accept.                                                                |
| `mask` is visual only.                                                    | Password fields bring password managers, keyboards and iOS clearing behaviour that break one-time codes; a password type is an explicit opt-in.            |
| `onComplete` fires for every different complete value.                    | Correcting a digit of a complete code must verify again; re-entering the same code must not.                                                               |
| Clipboard reading is opt-in, with a baseline, and each text is used once. | v7's polling filled in stale codes and caused iOS paste banners; reading without being asked is a privacy concern.                                         |
| The library never dismisses the keyboard by default.                      | Users often correct a digit after the last one; `blurOnComplete` exists for those who want it.                                                             |
| On React Native the caret stays at the end.                               | A controlled native selection races fast typing; text-field semantics with the caret at the end are predictable. The web keeps full selection editing.     |
| Codes read left to right by default, also in right-to-left apps.          | Codes are digit strings that people read and type left to right; mirroring is opt-in.                                                                      |
| The hidden React Native input has `opacity: 0.02`.                        | iOS ignores touches below 0.01; Android starts no autofill session and TalkBack skips views at 0.                                                          |
| The web input stays at `opacity: 1` with transparent colours.             | iOS Safari offers no long-press Paste on a fully transparent field.                                                                                        |
| No native dependencies in the React Native package.                       | Expo Go support, no linking, no crashes from missing modules; clipboard and SMS modules are passed in by the app.                                          |
| The v7 API stays for one major version as a deprecated wrapper.           | Apps can upgrade first and migrate screen by screen.                                                                                                       |
| Codes stay contiguous: no "holes".                                        | Text-field behaviour that keyboards, paste and autofill understand; cells with gaps would need a custom editing model on every platform.                   |
| `@r5n/otp-react` ships no CSS.                                            | Every design system styles it differently; data attributes work with any styling approach.                                                                 |
