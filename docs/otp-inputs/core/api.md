# API reference

`@r5n/otp-core` has two entry points, both ESM and CommonJS with type declarations:

- `@r5n/otp-core`: options, pure functions and the controller. No DOM or React Native references.
- `@r5n/otp-core/dom`: `attachOtpInput`, the framework-free binder for an `<input>`.

Every declaration block below is checked against the built `.d.ts` files (documentation comments
removed), and every example is executed by the docs checker: `// =>` shows the result and
`// throws` the error. Examples assume
`import { applyInput, createOtpController, extractCode, getSlots, isComplete, resolveOptions, sanitize } from '@r5n/otp-core'`.
Semantics in more depth: [concepts](concepts.md).

| Export                                          | Kind     | Entry  |
| ----------------------------------------------- | -------- | ------ |
| [`resolveOptions`](#resolveoptions)             | function | root   |
| [`OtpOptions`](#otpoptions)                     | type     | root   |
| [`ResolvedOtpOptions`](#resolvedotpoptions)     | type     | root   |
| [`OtpCharset`](#otpcharset)                     | type     | root   |
| [`OtpCasing`](#otpcasing)                       | type     | root   |
| [`sanitize`](#sanitize)                         | function | root   |
| [`isComplete`](#iscomplete)                     | function | root   |
| [`extractCode`](#extractcode)                   | function | root   |
| [`applyInput`](#applyinput)                     | function | root   |
| [`getSlots`](#getslots)                         | function | root   |
| [`createOtpController`](#createotpcontroller)   | function | root   |
| [`OtpControllerOptions`](#otpcontrolleroptions) | type     | root   |
| [`OtpController`](#otpcontroller)               | type     | root   |
| [`OtpSetValueOptions`](#otpsetvalueoptions)     | type     | root   |
| [`OtpSnapshot`](#otpsnapshot)                   | type     | root   |
| [`OtpSlot`](#otpslot)                           | type     | root   |
| [`OtpSelection`](#otpselection)                 | type     | root   |
| [`OtpInputKind`](#otpinputkind)                 | type     | root   |
| [`OtpInputResult`](#otpinputresult)             | type     | root   |
| [`attachOtpInput`](#attachotpinput)             | function | `/dom` |
| [`AttachOptions`](#attachoptions)               | type     | `/dom` |

## Errors

Configuration errors are thrown synchronously as `RangeError` or `TypeError` with the message
`fn: "option" must <requirement>, received <value>`. `fn` is the public function that was called
(`resolveOptions`, `createOtpController`, `update`, `setValue`, `setFocused`, `sanitize`,
`extractCode` or `applyInput`). `<value>` is a string in double quotes, an array as `[a, b]`, a
`RegExp` as its literal, any other object as `[object Object]`, and anything else as
`String(value)`.

| Option                     | Error        | Requirement in the message                                                              |
| -------------------------- | ------------ | --------------------------------------------------------------------------------------- |
| the options object         | `TypeError`  | `be an object`                                                                          |
| `length`                   | `RangeError` | `be an integer from 1 to 32`                                                            |
| `charset`                  | `TypeError`  | `be "numeric", "alphanumeric", "alphabetic", "any" or a RegExp without the g or y flag` |
| `casing`                   | `TypeError`  | `be "preserve", "upper" or "lower"`                                                     |
| `groups` (not an array)    | `TypeError`  | `be an array`                                                                           |
| `groups` (bad numbers)     | `RangeError` | `contain positive integers that add up to "length" (<length>)`                          |
| `value`, `defaultValue`    | `TypeError`  | `be a string`                                                                           |
| `isFocused` (`setFocused`) | `TypeError`  | `be a boolean`                                                                          |

## Options

### `resolveOptions`

```ts
function resolveOptions(options: OtpOptions): ResolvedOtpOptions;
```

Validates options once and returns their frozen, normalised form with every default applied. All
pure functions take this resolved form. `groups` is copied, so mutating the array you passed has no
effect.

- **Returns** a frozen [`ResolvedOtpOptions`](#resolvedotpoptions).
- **Throws** `RangeError` for `length` or `groups` that do not add up, `TypeError` for the rest (see
  [errors](#errors)).

```ts
resolveOptions({ length: 6, groups: [3, 3] }); // => { length: 6, charset: 'numeric', casing: 'preserve', groups: [3, 3] }
Object.isFrozen(resolveOptions({ length: 6 })); // => true
resolveOptions({ length: 33 }); // throws RangeError: resolveOptions: "length" must be an integer from 1 to 32, received 33
resolveOptions({ length: 6, casing: 'title' as 'upper' }); // throws TypeError: resolveOptions: "casing" must be "preserve", "upper" or "lower", received "title"
```

### `OtpOptions`

```ts
interface OtpOptions {
  length: number;
  charset?: OtpCharset | RegExp | undefined;
  casing?: OtpCasing | undefined;
  groups?: readonly number[] | undefined;
}
```

| Field     | Default      | Meaning                                                                                                                                                                   |
| --------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `length`  | required     | Characters in a complete code: an integer from 1 to 32.                                                                                                                   |
| `charset` | `'numeric'`  | Accepted characters: a built-in [`OtpCharset`](#otpcharset) or a `RegExp` tested against one code point after casing (no `g` or `y` flag; add `u` for astral characters). |
| `casing`  | `'preserve'` | [`OtpCasing`](#otpcasing) applied to every character before validation.                                                                                                   |
| `groups`  | `[length]`   | Visual grouping such as `[3, 3]`: positive integers that add up to `length`. Affects [`OtpSlot`](#otpslot) group fields only.                                             |

`undefined` is accepted for every optional field and means the default.

### `ResolvedOtpOptions`

```ts
interface ResolvedOtpOptions {
  readonly length: number;
  readonly charset: OtpCharset | RegExp;
  readonly casing: OtpCasing;
  readonly groups: readonly number[];
}
```

The frozen output of [`resolveOptions`](#resolveoptions), also available as
[`snapshot.options`](#otpsnapshot). Do not build it by hand: the pure functions do not validate
`length` or `groups` again.

### `OtpCharset`

```ts
type OtpCharset = 'numeric' | 'alphanumeric' | 'alphabetic' | 'any';
```

| Value            | Accepts                                                           |
| ---------------- | ----------------------------------------------------------------- |
| `'numeric'`      | ASCII digits `0-9`                                                |
| `'alphabetic'`   | ASCII letters `A-Z`, `a-z`                                        |
| `'alphanumeric'` | ASCII digits and letters                                          |
| `'any'`          | every code point except whitespace, control and format characters |

Input is [normalised](concepts.md#character-normalisation) first, so full-width and Arabic-Indic
digits count as digits.

### `OtpCasing`

```ts
type OtpCasing = 'preserve' | 'upper' | 'lower';
```

Applied to each character before it is validated and stored, so `casing: 'upper'` with
`charset: /[A-Z0-9]/` accepts typed lower case.

## Pure functions

### `sanitize`

```ts
function sanitize(raw: string, options: ResolvedOtpOptions): string;
```

Normalises `raw`, drops whitespace, control and format characters, applies casing, keeps the
characters the charset accepts and truncates to `options.length` code points. It does not search
for a code (use [`extractCode`](#extractcode)).

- **Returns** the sanitised string (possibly empty).
- **Throws** `TypeError` only for hand-made options with an unknown `charset` or `casing`.

```ts
const options = resolveOptions({ length: 6 });
sanitize('１２3-4٥6', options); // => '123456'
sanitize('12 34 56 78', options); // => '123456'
sanitize('abc', options); // => ''
```

### `isComplete`

```ts
function isComplete(value: string, options: ResolvedOtpOptions): boolean;
```

`true` when `value` is already sanitised under `options` and has exactly `options.length` code
points. A value that sanitising would change (full-width digits, letters under `numeric`) is not
complete. Pass options from [`resolveOptions`](#resolveoptions): they are not validated again.

```ts
const options = resolveOptions({ length: 4 });
isComplete('1234', options); // => true
isComplete('123', options); // => false
isComplete('１２３４', options); // => false
isComplete('12345', options); // => false
```

### `extractCode`

```ts
function extractCode(text: string, options: ResolvedOtpOptions): string | null;
```

Finds a one-time code in free text such as an SMS body or clipboard contents. Linear time; keeps at
most `length + 1` characters per candidate, so megabytes of hostile input are safe.

- **Returns** the normalised, cased code of exactly `options.length` characters, or `null` when
  there is no plausible code.
- **Rules**: an origin-bound `@domain #code` pair wins (the domain is not checked); digit groups of
  equal size join across exactly one space, dash or dot; only candidates of exactly `length`
  characters count; the first contiguous candidate with a digit wins, then the first joined one
  (`123-456`), then the first without lower-case letters that is not a common SMS word (`CODE`,
  `YOUR`), then such a word; a lower-case word only when it is the whole text. Details:
  [concepts](concepts.md#extractcode-find-a-code-in-free-text).
- **Throws** `TypeError` only for hand-made options with an unknown `charset` or `casing`.

```ts
const options = resolveOptions({ length: 6 });
extractCode('Your code is 123-456.', options); // => '123456'
extractCode('<#> 123456 FA+9qCX9VSu', options); // => '123456'
extractCode('Your code is 111111\n\n@app.example #222222', options); // => '222222'
extractCode('Call 0800 123 456', options); // => null
extractCode('Login on 12.05.26: your code is 834912', options); // => '834912'
extractCode('Token: dead42', resolveOptions({ length: 6, charset: /[0-9a-f]/i })); // => 'dead42'
```

### `applyInput`

```ts
function applyInput(
  prev: Pick<OtpSnapshot, 'value' | 'selection'>,
  nextRaw: string,
  nextSelection: OtpSelection | undefined,
  options: ResolvedOtpOptions,
): OtpInputResult;
```

Pure reducer for one native input event. [`OtpController.input`](#otpcontroller) calls it with the
current snapshot.

| Parameter       | Meaning                                                                                                                |
| --------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `prev`          | The previous `value` and `selection`; a snapshot can be passed directly.                                               |
| `nextRaw`       | The full text the native field holds after the edit, unfiltered.                                                       |
| `nextSelection` | The native selection after the edit, in code points of `nextRaw`, or `undefined` when the platform does not report it. |
| `options`       | Resolved options.                                                                                                      |

- **Returns** a frozen [`OtpInputResult`](#otpinputresult): the next sanitised value, the next
  selection (code points of the new value) and the [`kind`](#otpinputkind) of edit.
- **Semantics**: a whole code in the inserted segment replaces the value; a segment with no valid
  character, with more characters than fit, or that would fill every cell without being a code is
  rejected as a whole; one typed character overtypes a full value after the caret; deletions
  shift the tail left. The full decision procedure is in
  [concepts](concepts.md#applyinput-what-one-native-edit-means).
- **Throws** `TypeError` only for hand-made options with an unknown `charset` or `casing`.

```ts
const options = resolveOptions({ length: 6 });
const prev = { value: '12', selection: { start: 2, end: 2 } };
applyInput(prev, '12a3', { start: 4, end: 4 }, options); // => { value: '123', selection: { start: 3, end: 3 }, kind: 'paste' }
applyInput(prev, '12123456', undefined, options).value; // => '123456'
applyInput(prev, '12Call 0800 123 456', undefined, options).value; // => '12'
applyInput(prev, '1', { start: 1, end: 1 }, options).kind; // => 'delete'
```

### `getSlots`

```ts
function getSlots(
  value: string,
  selection: OtpSelection,
  isFocused: boolean,
  options: ResolvedOtpOptions,
): readonly OtpSlot[];
```

Computes the render state of every cell: a frozen array of `options.length` frozen
[`OtpSlot`](#otpslot) objects. While focused, a caret marks the cell
`min(selection.start, length - 1)` and a range marks every cell it covers; nothing is active while
unfocused. Snapshots already contain the slots; call this directly only without a controller.

```ts
const options = resolveOptions({ length: 4, groups: [2, 2] });
getSlots('12', { start: 2, end: 2 }, true, options)[2]; // => { index: 2, char: '', isFilled: false, isActive: true, groupIndex: 1, isFirstInGroup: true, isLastInGroup: false }
getSlots('12', { start: 2, end: 2 }, true, options).map((slot) => slot.char); // => ['1', '2', '', '']
```

## Controller

### `createOtpController`

```ts
function createOtpController(options: OtpControllerOptions): OtpController;
```

Creates the closure-based store behind every adapter. The options object is copied. The initial
value is `value` if present, else `defaultValue`, else `''`; text longer than `length` goes through
`extractCode` first, then `sanitize`. The initial caret is at the end of the value, unfocused. No
callback fires.

- **Returns** an [`OtpController`](#otpcontroller).
- **Throws** as [`resolveOptions`](#resolveoptions) (with `createOtpController` in the message),
  and `TypeError` for a non-string `value` or `defaultValue`.

```ts
const otp = createOtpController({ length: 6, defaultValue: 'Your code is 123456 ok' });
otp.getSnapshot().value; // => '123456'
otp.getSnapshot().selection; // => { start: 6, end: 6 }
createOtpController({ length: 6, value: 42 as unknown as string }); // throws TypeError: createOtpController: "value" must be a string, received 42
```

### `OtpControllerOptions`

```ts
interface OtpControllerOptions extends OtpOptions {
  value?: string | undefined;
  defaultValue?: string | undefined;
  onChange?: ((value: string) => void) | undefined;
  onComplete?: ((value: string) => void) | undefined;
}
```

| Field          | Meaning                                                                                                                                                                                                                                                                                                                                                                                   |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `value`        | Controlled value. Report every parent value through [`update`](#update). User edits apply optimistically and are reverted by the next `update` if the parent keeps its value; `onComplete` waits until an `update` answers: it fires with the parent's value when that value is the same complete value or a normalised complete one (for example upper-cased). Wins over `defaultValue`. |
| `defaultValue` | Initial value when uncontrolled. Read only at creation; never fires callbacks.                                                                                                                                                                                                                                                                                                            |
| `onChange`     | Called once per user-visible change of the value, after subscribers.                                                                                                                                                                                                                                                                                                                      |
| `onComplete`   | Called right after `onChange` whenever a user action or a non-silent `setValue` produces a different complete value. While controlled, called instead by the `update({ value })` that answers: with the same value, or with the parent's normalised complete value; dropped if the parent keeps its old value or reports an incomplete one.                                               |

Plus every field of [`OtpOptions`](#otpoptions). Rules: [callbacks](concepts.md#callbacks-onchange-and-oncomplete),
[controlled values](concepts.md#controlled-and-uncontrolled-values).

### `OtpController`

```ts
interface OtpController {
  getSnapshot(): OtpSnapshot;
  subscribe(listener: () => void): () => void;
  input(rawText: string, selection?: OtpSelection): void;
  setValue(value: string, options?: OtpSetValueOptions): void;
  clear(): void;
  setSelection(selection: OtpSelection): void;
  setFocused(isFocused: boolean): void;
  update(options: Partial<OtpControllerOptions>): void;
  destroy(): void;
}
```

Methods do not use `this`; pass them around unbound. One change is delivered as: state committed,
subscribers, `onChange`, `onComplete`. Changes made inside a subscriber or callback are queued and
delivered afterwards; the first error thrown by a subscriber or callback is rethrown to the caller
after delivery ([details](concepts.md#re-entrancy-and-errors)). After [`destroy`](#destroy) every
method except `getSnapshot` is a no-op.

#### `getSnapshot`

Returns the current [`OtpSnapshot`](#otpsnapshot): the same frozen object until something changes.

#### `subscribe`

Registers a listener called with no arguments after every state change (value, selection, focus or
options). Returns an idempotent unsubscribe that removes only this registration. The listener is
not called on registration.

#### `input`

The one entry point for native input events (typing, deletion, paste, autofill, IME commit). Pass
the full native text and, when known, the selection after the edit in code points. Applies
[`applyInput`](#applyinput); fires `onChange` (and `onComplete`) when the value changed.

```ts
const changes: string[] = [];
const otp = createOtpController({ length: 4, onChange: (value) => changes.push(value) });
otp.input('1');
otp.input('12');
otp.input('12x');
otp.input('1');
changes; // => ['1', '12', '1']
```

#### `setValue`

Sets the value programmatically and moves the caret to its end. Accepts `''` (clears), a text that
holds a code `extractCode` finds (an SMS body as is), or a bare code: only valid characters,
spaces and separators (`'12'`, `'123 456'`), at most `length` valid characters unless it is one code
twice. Any other text is ignored, so an SMS listener's error string (`'Timeout Error.'`) does not
wipe the user's code: the value stays and nothing fires. Fires `onChange`/`onComplete` unless
`{ silent: true }` (while controlled, `onComplete` waits for the parent, as for `input`). Throws
`TypeError` for a non-string.

```ts
const completed: string[] = [];
const otp = createOtpController({ length: 6, onComplete: (code) => completed.push(code) });
otp.setValue('<#> Your code is 482193\nFA+9qCX9VSu');
otp.setValue('111111', { silent: true });
completed; // => ['482193']
otp.getSnapshot().value; // => '111111'
otp.setValue('Timeout Error.');
otp.setValue('Error: 15');
otp.getSnapshot().value; // => '111111'
otp.setValue(5 as unknown as string); // throws TypeError: setValue: "value" must be a string, received 5
```

#### `clear`

`setValue('')`: a user-visible change that fires `onChange('')` when the value was not empty. The
caret moves to 0.

#### `setSelection`

Stores the native selection (code points). Offsets are truncated to integers, clamped to
`0..value length` (non-finite and negative offsets become 0) and ordered so that `start <= end`.
Never fires callbacks.

```ts
const otp = createOtpController({ length: 6, defaultValue: '1234' });
otp.setSelection({ start: 9, end: 1 });
otp.getSnapshot().selection; // => { start: 1, end: 4 }
```

#### `setFocused`

Stores whether the native field is focused. Active slots exist only while focused. Never fires
callbacks. Throws `TypeError` for a value that is not a boolean, leaving the state untouched.

```ts
const otp = createOtpController({ length: 4 });
otp.setFocused(true);
otp.getSnapshot().isFocused; // => true
otp.setFocused('yes' as unknown as boolean); // throws TypeError: setFocused: "isFocused" must be a boolean, received "yes"
```

#### `update`

Reconciles props from an adapter; never fires `onChange`, and fires `onComplete` only to confirm a
controlled completion: when `value` equals the pending complete value of the last user edit or
non-silent `setValue`, which then fires after subscribers. A different `value` drops that
completion; one that repeats the previous report leaves it pending
([details](concepts.md#controlled-and-uncontrolled-values)). Present
keys replace the current ones and a key set to `undefined` restores its default (`value: undefined` means
uncontrolled and keeps the current value). Changing `length`, `charset`, `casing` or `groups`
re-sanitises the value; options are compared by content. A present `value` that differs replaces
the value and moves the caret to the end. `defaultValue` is ignored. Throws `RangeError` or
`TypeError` (with `update` in the message) before changing anything; the merged options are
validated together, so change `length` and explicit `groups` in one call. Call it after rendering,
not during render: it may notify subscribers synchronously.

```ts
const otp = createOtpController({ length: 6, defaultValue: '123456' });
otp.update({ length: 4 });
otp.getSnapshot().value; // => '1234'
otp.update({ length: 40 }); // throws RangeError: update: "length" must be an integer from 1 to 32, received 40
otp.getSnapshot().options.length; // => 4
```

#### `destroy`

Drops subscribers and pending notifications and callbacks (also when called from inside one).
Later calls are no-ops; `subscribe` returns a no-op unsubscribe; `getSnapshot()` keeps returning
the last snapshot. It does not detach a DOM binder: call the binder's disposer first.

### `OtpSetValueOptions`

```ts
interface OtpSetValueOptions {
  silent?: boolean | undefined;
}
```

`silent: true` skips `onChange` and `onComplete`; subscribers are still notified.

## State types

### `OtpSnapshot`

```ts
interface OtpSnapshot {
  readonly value: string;
  readonly selection: OtpSelection;
  readonly isFocused: boolean;
  readonly isComplete: boolean;
  readonly slots: readonly OtpSlot[];
  readonly options: ResolvedOtpOptions;
}
```

| Field        | Meaning                                                                                             |
| ------------ | --------------------------------------------------------------------------------------------------- |
| `value`      | Sanitised, contiguous value, never longer than `options.length`.                                    |
| `selection`  | Caret or range in code points of `value`.                                                           |
| `isFocused`  | Last value given to `setFocused`.                                                                   |
| `isComplete` | `value` has exactly `options.length` characters.                                                    |
| `slots`      | One [`OtpSlot`](#otpslot) per cell. Unchanged slots keep their identity across snapshots.           |
| `options`    | The [`ResolvedOtpOptions`](#resolvedotpoptions) in force; replaced only when `update` changes them. |

Frozen; a new object is created only when something changed, so identity comparison and
`useSyncExternalStore` are safe.

### `OtpSlot`

```ts
interface OtpSlot {
  readonly index: number;
  readonly char: string;
  readonly isFilled: boolean;
  readonly isActive: boolean;
  readonly groupIndex: number;
  readonly isFirstInGroup: boolean;
  readonly isLastInGroup: boolean;
}
```

| Field            | Meaning                                                                       |
| ---------------- | ----------------------------------------------------------------------------- |
| `index`          | Position of the cell, from 0.                                                 |
| `char`           | The character in the cell (one code point), `''` when empty.                  |
| `isFilled`       | `char !== ''`.                                                                |
| `isActive`       | The focused caret or selection is on this cell (see [`getSlots`](#getslots)). |
| `groupIndex`     | Index of the group from `options.groups`.                                     |
| `isFirstInGroup` | First cell of its group.                                                      |
| `isLastInGroup`  | Last cell of its group (also true for the last cell overall).                 |

### `OtpSelection`

```ts
interface OtpSelection {
  readonly start: number;
  readonly end: number;
}
```

A caret (`start === end`) or a range. Offsets count code points of the string they refer to, not
UTF-16 code units ([why](concepts.md#selections-count-code-points)).

### `OtpInputKind`

```ts
type OtpInputKind = 'type' | 'delete' | 'paste' | 'replace';
```

| Value       | The native edit                                                                                          |
| ----------- | -------------------------------------------------------------------------------------------------------- |
| `'type'`    | inserted one character and replaced nothing                                                              |
| `'delete'`  | removed characters and inserted nothing                                                                  |
| `'paste'`   | inserted several characters at once (paste, autofill, drop, IME commit)                                  |
| `'replace'` | inserted one character over existing ones (a selection, or overtype in a full value), or changed no text |

It describes the native edit, not the outcome: a rejected character is still `'type'`. Compare
`value` to detect changes.

### `OtpInputResult`

```ts
interface OtpInputResult {
  readonly value: string;
  readonly selection: OtpSelection;
  readonly kind: OtpInputKind;
}
```

Frozen result of [`applyInput`](#applyinput).

## `@r5n/otp-core/dom`

### `attachOtpInput`

```ts
function attachOtpInput(
  input: HTMLInputElement,
  controller: OtpController,
  options?: AttachOptions,
): () => void;
```

Wires a native `<input>` to a controller. The controller is the source of truth: on attach its
value replaces the native text, unless the user typed or autofilled the field before the first
attach (pre-hydration input is applied as a user edit), and if the input already has focus the controller is marked
focused. Sets the one-time-code attributes, removes `maxlength`, handles `input`, `change`,
`paste`, IME composition, selection and focus events, and mirrors the snapshot back into the
field. Keys the charset rejects and native undo/redo are cancelled; keyboard focus that selects
the whole value puts the caret at the end. Edits and paste on a read-only or disabled input are
ignored, and a reset of the input's form is applied with a non-silent `setValue` in the next
task. A second binder on the same input replaces the first. Importing the module touches no
globals; call the function on the client only.

- **Returns** an idempotent disposer that removes every listener, cancels a form reset not yet
  applied, restores every attribute it changed and marks the controller unfocused. It does not
  destroy the controller or clear the field.
- **Throws** nothing of its own.
- Everything it does, attribute by attribute and event by event: [DOM binder](dom-binder.md).

```ts
import { attachOtpInput } from '@r5n/otp-core/dom';

const input = document.createElement('input');
input.maxLength = 6;
document.body.append(input);
const otp = createOtpController({ length: 6 });
const detach = attachOtpInput(input, otp, { name: 'code' });
input.getAttribute('autocomplete'); // => 'one-time-code'
input.hasAttribute('maxlength'); // => false
input.value = '12a3';
input.dispatchEvent(new Event('input'));
input.value; // => '123'
otp.getSnapshot().value; // => '123'
detach();
input.maxLength; // => 6
input.hasAttribute('name'); // => false
```

### `AttachOptions`

```ts
interface AttachOptions {
  inputMode?: 'numeric' | 'text' | 'none' | undefined;
  autoComplete?: 'one-time-code' | 'off' | undefined;
  name?: string | undefined;
}
```

| Field          | Default                                            | Meaning                                                                                                    |
| -------------- | -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `inputMode`    | `'numeric'` for the numeric charset, else `'text'` | The `inputmode` attribute (virtual keyboard hint).                                                         |
| `autoComplete` | `'one-time-code'`                                  | The `autocomplete` attribute; `'one-time-code'` enables SMS code autofill.                                 |
| `name`         | not set                                            | The `name` attribute, so the code is submitted with a form. An existing `name` is left alone when omitted. |
