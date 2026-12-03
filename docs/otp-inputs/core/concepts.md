# Core concepts

The precise behaviour of `@r5n/otp-core`, one rule at a time. Each `ts` example is executed against
the built package by the docs checker; `// =>` shows the result and `// throws` the error. The
examples assume:

```ts
// illustrative
import {
  applyInput,
  createOtpController,
  extractCode,
  getSlots,
  isComplete,
  resolveOptions,
  sanitize,
} from '@r5n/otp-core';
```

Contents: [options](#options-and-defaults), [normalisation](#character-normalisation),
[sanitise, extract, apply](#sanitising-extracting-and-applying-input),
[selections](#selections-count-code-points), [callbacks](#callbacks-onchange-and-oncomplete),
[controlled values](#controlled-and-uncontrolled-values), [re-entrancy](#re-entrancy-and-errors),
[destroy](#destroying-a-controller), [SSR](#server-side-rendering),
[snapshots](#snapshots-and-identity), [out of scope](#what-core-does-not-do),
[limitations](#known-limitations).

## Options and defaults

| Option    | Type                                                             | Default      | Rule                                                                                              |
| --------- | ---------------------------------------------------------------- | ------------ | ------------------------------------------------------------------------------------------------- |
| `length`  | `number`                                                         | required     | Integer from 1 to 32.                                                                             |
| `charset` | `'numeric' \| 'alphanumeric' \| 'alphabetic' \| 'any' \| RegExp` | `'numeric'`  | Built-in sets are ASCII. A `RegExp` is tested against one code point and must not use `g` or `y`. |
| `casing`  | `'preserve' \| 'upper' \| 'lower'`                               | `'preserve'` | Applied to each character before it is validated.                                                 |
| `groups`  | `readonly number[]`                                              | `[length]`   | Positive integers that add up to `length`. Visual only: it changes the slots, not the value.      |

Rules:

- An option set to `undefined` is the same as an omitted one.
- `resolveOptions` validates once and returns a frozen object. The pure functions take only this
  resolved form, so TypeScript stops you from skipping validation.
- Configuration errors are `RangeError` (a bad `length`, `groups` that do not add up) or
  `TypeError` (wrong type or unknown value), with the message format
  `fn: "option" must <requirement>, received <value>`.
- Controller methods check their arguments at run time with the same format, for callers without
  TypeScript: `setValue` and `update({ value })` throw `TypeError` for a non-string, `setFocused`
  for a non-boolean.

```ts
resolveOptions({ length: 6 }); // => { length: 6, charset: 'numeric', casing: 'preserve', groups: [6] }
resolveOptions({ length: 4, charset: undefined }).charset; // => 'numeric'
resolveOptions({ length: 0 }); // throws RangeError: resolveOptions: "length" must be an integer from 1 to 32, received 0
resolveOptions({ length: 6, groups: [3, 2] }); // throws RangeError: resolveOptions: "groups" must contain positive integers that add up to "length" (6), received [3, 2]
resolveOptions({ length: 6, charset: /\d/g }); // throws TypeError: resolveOptions: "charset" must be "numeric", "alphanumeric", "alphabetic", "any" or a RegExp without the g or y flag, received /\d/g
createOtpController({ length: 4 }).setFocused('yes' as unknown as boolean); // throws TypeError: setFocused: "isFocused" must be a boolean, received "yes"
```

The controller adds four options of its own: `value` (controlled), `defaultValue` (uncontrolled
initial value), `onChange` and `onComplete`. See [callbacks](#callbacks-onchange-and-oncomplete)
and [controlled values](#controlled-and-uncontrolled-values).

## Character normalisation

Every path that accepts text (typing, paste, autofill, `setValue`, `value`, `defaultValue`,
`sanitize`, `extractCode`) normalises it in this order:

1. Unicode NFKC: full-width digits (`１２３`), mathematical digits (`𝟏𝟐𝟑`) and compatibility forms
   become their plain equivalents.
2. Arabic-Indic (U+0660 to U+0669) and Extended Arabic-Indic (U+06F0 to U+06F9) digits become
   ASCII digits, under every charset.
3. Control characters, whitespace (every Unicode space, line and paragraph separator), format
   characters (zero-width space and joiner, bidi marks, byte order mark, soft hyphen, tags) and
   variation selectors are dropped.
4. Casing is applied to each code point. A mapping can produce several characters (`ß` to `SS`).
5. NFKC runs again, because casing and the dropped characters can leave sequences it composes
   (upper-cased `ΐ`, or `e` and a combining accent separated by a space). This makes `sanitize`
   idempotent: sanitising its own result changes nothing.
6. Each resulting code point is tested against the charset. The built-in charsets are ASCII only;
   other scripts need a `RegExp`.

```ts
const numeric = resolveOptions({ length: 6 });
sanitize('１２３٤٥٦', numeric); // => '123456'
sanitize('1​2‎3 4-5_6', numeric); // => '123456'
const hex = resolveOptions({ length: 4, charset: /[0-9A-F]/, casing: 'upper' });
sanitize('de ad', hex); // => 'DEAD'
sanitize('кодA', resolveOptions({ length: 4, charset: 'alphabetic' })); // => 'A'
sanitize('кодA', resolveOptions({ length: 4, charset: /\p{L}/u })); // => 'кодA'
sanitize('ßa', resolveOptions({ length: 4, charset: 'any', casing: 'upper' })); // => 'SSA'
const greek = resolveOptions({ length: 3, charset: 'any', casing: 'upper' });
sanitize(sanitize('ΐ', greek), greek) === sanitize('ΐ', greek); // => true
```

Never filter characters in your own code before handing them to core: keyboards (`inputmode`,
`keyboardType`) are hints, and core applies the same rules on every path.

## Sanitising, extracting and applying input

Three functions turn text into a value. They answer different questions.

### `sanitize`: keep the valid characters

Normalises, drops what the charset rejects, applies casing and keeps the first `length`
characters. It never looks for a code.

```ts
const numeric = resolveOptions({ length: 6 });
sanitize('12a3', numeric); // => '123'
sanitize('Call 0800 123 456', numeric); // => '080012'
isComplete('123456', numeric); // => true
isComplete('12345', numeric); // => false
```

### `extractCode`: find a code in free text

For SMS bodies and clipboard contents. Returns the code or `null`; it runs in linear time and keeps
at most `length + 1` characters per candidate, so hostile input is safe.

1. An origin-bound pair `@domain #code` (the WebOTP and iOS domain-bound SMS format) wins, wherever
   it appears, when the code is valid and has exactly `length` characters. Core does **not** check
   the domain: the browser or operating system does that before it offers the code.
2. Otherwise the candidates are maximal runs of accepted characters. Digit-only runs joined by
   exactly one separator (space, dash, dot, Unicode dashes, minus sign, middle dots) form one
   joined candidate when every group has the same size: `123 456`, `123-456`, `12.34.56`. Uneven
   groups such as a year and month (`2026-11`) or a phone number (`0800 123`) are no candidate,
   and two separators in a row end the chain.
3. Only candidates of exactly `length` characters count, so a 7-digit number never yields a 6-digit
   code, and `555-123` inside `0800 555-123` is never one.
4. Ranking, best first:
   1. the first contiguous candidate that contains a digit (`834912`, `4K9P2Z`);
   2. the first joined candidate, so a date (`12.05.26`) or a phone fragment (`555-123`) loses to
      a later contiguous code;
   3. the first candidate without lower-case letters (`QWERTY`) that is not a common SMS word
      (`CODE`, `YOUR`, `THE`, `YOU`, `FOR`, `OTP`, `PIN`, `SMS`, `ENTER`, `LOGIN`, `VERIFY` and a
      few more), so ordinary words are skipped;
   4. the first such common word;
   5. a lower-case word, only when it is the whole text.
5. Separators and punctuation never belong to a code, even under `charset: 'any'`.
6. The result is normalised and cased like `sanitize`.

```ts
const numeric = resolveOptions({ length: 6 });
extractCode('Your code is 123-456.', numeric); // => '123456'
extractCode('G-123456 is your verification code', numeric); // => '123456'
extractCode('<#> 123456 FA+9qCX9VSu', numeric); // => '123456'
extractCode('Order 987654: code 111111\n@shop.example #123456', numeric); // => '123456'
extractCode('Call 0800 123 456', numeric); // => null
extractCode('1234567', numeric); // => null
extractCode('123  456', numeric); // => null
const alphanumeric = resolveOptions({ length: 6, charset: 'alphanumeric' });
extractCode('Please enter 4K9P2Z now', alphanumeric); // => '4K9P2Z'
extractCode('Your code is QWERTY', alphanumeric); // => 'QWERTY'
extractCode('Please enter abcdef', alphanumeric); // => null
extractCode('Login on 12.05.26: your code is 834912', numeric); // => '834912'
extractCode('Call 555-123 if this was not you. Code: 834912', numeric); // => '834912'
extractCode('Login on 12.05.26', numeric); // => '120526'
extractCode('Ref 2026-11, call 0800 123', numeric); // => null
extractCode('YOUR CODE IS ABCD', resolveOptions({ length: 4, charset: 'alphabetic' })); // => 'ABCD'
```

The ranking is a heuristic: when an SMS can hold several plausible numbers, put the origin-bound
line at its end, which always wins.

### `applyInput`: what one native edit means

The pure reducer behind `controller.input()`. It receives the previous value and selection, the
full text the native field holds after the edit and, when the platform reports it, the native
selection after the edit (pass `undefined` otherwise). The decision, in order:

1. **Locate the edit**: from the native caret (everything after it is the untouched tail), else
   from the previous selection (a native edit replaces it), else from a common prefix and suffix.
   Only the inserted segment is normalised and filtered; the rest is the previous value.
2. **Nothing inserted**: characters were removed (`delete`; the tail shifts left, the caret stays
   at the deletion point), or the text did not change at all (a selection-only event: the value is
   kept and the selection becomes the native one).
3. **Whole code inserted**: when the segment has at least `length` code points and holds a whole
   code, it **replaces** the value, whatever was there. `1` followed by a paste of `123456` gives
   `123456`, never `112345`. A whole code is what `extractCode` finds, a bare code (nothing but
   valid characters, spaces and separators) with exactly `length` valid characters (`12 3456`),
   or one code inserted twice (`123456123456`, an iOS autofill quirk).
4. **Rejected edits**: the edit is rejected as a whole, keeping the previous value and selection
   even if the native edit replaced a selected range, when the segment has no valid character,
   when it has several valid characters that do not fit the free cells, or when it is a long
   segment (at least `length` code points) that is no whole code yet would fill every cell. Text
   that is not a code never becomes a complete value: pasting "Your code is 4821. Call 0800 123
   456" into a 6-digit field changes nothing.
5. **Otherwise insert** the valid characters at the edit. One character typed into a full value
   overwrites the character after the caret (overtype); at the end of a full value it is ignored.
   A multi-character insertion that fits (an IME commit, a partial paste) is inserted as a
   whole.
6. The caret lands after the last inserted character.

`kind` reports what happened: `paste` (more than one code point inserted), `delete` (removal
only), `replace` (one code point over existing characters, or no text change) or `type`. Use it for
analytics or animation, not to detect changes: compare `value` for that.

```ts
const six = resolveOptions({ length: 6 });
const at = (value: string, start: number, end = start) => ({ value, selection: { start, end } });
const caret = (offset: number) => ({ start: offset, end: offset });
applyInput(at('12', 2), '123', caret(3), six); // => { value: '123', selection: { start: 3, end: 3 }, kind: 'type' }
applyInput(at('123456', 3), '12456', caret(2), six); // => { value: '12456', selection: { start: 2, end: 2 }, kind: 'delete' }
applyInput(at('1', 1), '1123456', caret(7), six).value; // => '123456'
applyInput(at('12', 2), '12a3', caret(4), six); // => { value: '123', selection: { start: 3, end: 3 }, kind: 'paste' }
applyInput(at('12', 2), '12x', caret(3), six); // => { value: '12', selection: { start: 2, end: 2 }, kind: 'type' }
applyInput(at('123456', 2, 4), '12x56', caret(3), six).value; // => '123456'
applyInput(at('123456', 2), '1293456', caret(3), six); // => { value: '129456', selection: { start: 3, end: 3 }, kind: 'replace' }
applyInput(at('123456', 6), '1234567', caret(7), six).value; // => '123456'
applyInput(at('1234', 1), '199934', caret(4), six).value; // => '199934'
applyInput(at('', 0), 'Your code is 123 456', undefined, six).value; // => '123456'
applyInput(at('', 0), '1234567', undefined, six).value; // => ''
applyInput(at('1', 1), '1Your code is 4821. Call 0800 123 456', undefined, six).value; // => '1'
applyInput(at('1234', 1), '1234', { start: 1, end: 3 }, six); // => { value: '1234', selection: { start: 1, end: 3 }, kind: 'replace' }
```

A long text without a code is rejected rather than truncated, so the first six digits of a phone
number are never submitted as a code.

## Selections count code points

Every offset in core (`OtpSelection`, `getSlots`, the caret `applyInput` returns) counts **code
points**, as `Array.from(value)` does, not UTF-16 code units. This only matters for characters
outside the Basic Multilingual Plane (emoji and some CJK), so only with `charset: 'any'` or a
`RegExp` with the `u` flag. The DOM binder converts at the boundary; if you call `input()` yourself
from a platform that reports UTF-16 offsets (React Native's `onSelectionChange`), convert them or
pass `undefined`.

Cells hold code points, not grapheme clusters: a skin-tone emoji takes two cells, and zero-width
joiners are dropped as format characters.

```ts
const any = resolveOptions({ length: 4, charset: 'any' });
sanitize('😀a🎉b🎉', any); // => '😀a🎉b'
getSlots('😀a', { start: 2, end: 2 }, true, any).map((slot) => slot.char); // => ['😀', 'a', '', '']
Array.from(sanitize('👍🏽', any)).length; // => 2
sanitize('👨‍👩', any); // => '👨👩'
```

The active cell follows the selection, and only while focused: a caret marks the single cell
`min(selection.start, length - 1)` (so a complete value keeps the last cell active); a range marks
every cell it covers.

```ts
const four = resolveOptions({ length: 4, groups: [2, 2] });
getSlots('12', { start: 2, end: 2 }, true, four).map((slot) => slot.isActive); // => [false, false, true, false]
getSlots('1234', { start: 4, end: 4 }, true, four).map((slot) => slot.isActive); // => [false, false, false, true]
getSlots('1234', { start: 1, end: 3 }, true, four).map((slot) => slot.isActive); // => [false, true, true, false]
getSlots('12', { start: 2, end: 2 }, false, four).some((slot) => slot.isActive); // => false
getSlots('', { start: 0, end: 0 }, false, four).map((slot) => slot.groupIndex); // => [0, 0, 1, 1]
```

## Callbacks: onChange and onComplete

Rules:

- One change is delivered in this order: the state is committed, subscribers run (in subscription
  order), then `onChange(value)`, then `onComplete(value)`.
- `onChange` fires exactly once for each change of the value made by `input()`, `clear()` or a
  non-silent `setValue()`.
- `onComplete` fires right after `onChange` whenever that change produces a complete value
  (`length` characters). That includes editing one complete code into another, and pasting a
  different code over a complete one. In controlled mode it waits for the parent instead: see
  [controlled values](#controlled-and-uncontrolled-values).
- Neither fires for: an unchanged value (rejected characters, the same character typed over
  itself), selection or focus changes, `defaultValue`, anything done through `update()` (a
  controlled `value`, a `length` change that truncates), or `setValue(value, { silent: true })`.
  The one exception is the controlled confirmation: an `update({ value })` that accepts the
  user's complete value fires its deferred `onComplete`. Subscribers are still notified when the
  snapshot changes.
- The callbacks are read at delivery time, so `update({ onChange })` with a fresh closure on every
  render is fine.
- Delivery is synchronous, inside the method that caused the change; nothing is scheduled.

```ts
const calls: string[] = [];
const otp = createOtpController({
  length: 4,
  onChange: (value) => calls.push(`change ${value}`),
  onComplete: (value) => calls.push(`complete ${value}`),
});
otp.subscribe(() => calls.push(`render ${otp.getSnapshot().value}`));
otp.input('1');
otp.input('1234');
otp.setSelection({ start: 1, end: 2 });
otp.input('1934', { start: 2, end: 2 });
otp.input('1934', { start: 2, end: 2 });
otp.setValue('5678', { silent: true });
calls; // => ['render 1', 'change 1', 'render 1234', 'change 1234', 'complete 1234', 'render 1234', 'render 1934', 'change 1934', 'complete 1934', 'render 5678']
```

## Controlled and uncontrolled values

A controller is **uncontrolled** unless it has a `value`. `defaultValue` is read once, at creation,
and never fires callbacks. With a `value`, the adapter reports the parent's value after every
render through `update({ value })`, which never fires `onChange` and fires `onComplete` only to
confirm a completion (below).

`update(partial)` rules:

- Keys that are present replace the current ones; a key set to `undefined` restores its default.
- `value: undefined` switches to uncontrolled and keeps the current value. A present `value` that
  differs from the current one replaces it and moves the caret to the end; an equal one does
  nothing.
- `defaultValue` is ignored after creation.
- Changing `length`, `charset` or `casing` re-sanitises the value silently (no `onComplete` for a
  truncation). Options are compared by content (a `RegExp` by source and flags, `groups` by their
  numbers), so fresh literals on every render cause no notification.
- Invalid options throw before any state changes. The merged options are validated as a whole, so
  change `length` and explicit `groups` in the same call (or pass `groups: undefined`); two
  separate calls fail on the first because the old `groups` no longer add up.
- `update` may notify subscribers synchronously, so call it after rendering (an effect, a watcher,
  `willUpdate`), never during render.

Controlled mode is **optimistic**: `input()` commits immediately and calls `onChange`; if the parent
keeps its old value, the next `update({ value })` reverts the edit.

**`onComplete` waits for the parent.** In controlled mode, an edit (or a non-silent `setValue`)
that produces a different complete value calls `onChange` at once. `onComplete` is called by the
`update()` that reports the parent's answer, after the state is committed and subscribers have run:

- **Accepted.** The parent reports the same value: `onComplete(value)`.
- **Normalised.** The parent reports another complete value that is not the value before the edit,
  for example `value.toUpperCase()` with `charset: 'alphanumeric'`, or a parent that maps `O` to
  `0`. Then `onComplete` is called once, with the parent's value, which the field now shows.
- **Rejected.** The parent reports the value before the edit (it kept its state), an incomplete
  value, or `value: undefined`. The cells revert, and no `onComplete` is called.
- **Overtaken.** The value changed again before the parent answered (the user kept typing). The
  completion is dropped. Edits that leave the code incomplete do not matter: a burst of keys that
  reaches the parent in one render confirms a normalised code as usual. After two unanswered edits
  that each produced a complete code (a rejected code and then another, or a code deleted and
  typed again within one render), only an exact report confirms, because the parent's value could
  be the answer to the earlier one.
- **Stale.** A report that repeats the previous report is not an answer: React can re-render the
  input with the old prop before the parent's own update renders, for example when the parent
  updates inside a transition. The cells revert as usual, and
  the completion stays pending for the real answer. An `update` without a `value` key also leaves
  it pending.

A filtering or locked parent is therefore never asked to submit a code it did not accept. One edge
follows: a parent that rejects an edit, then later sets that same complete value itself (or another
complete value) before the user edits again, receives a late `onComplete` for it.

**Update `value` synchronously inside `onChange`.** Transforming there (upper-casing, stripping) is
supported, as above. The adapter reports the parent's value after every render, including the
render caused by the optimistic edit itself. A parent that updates its state later (a transition, a
timer, an asynchronous store) is not supported: it sees the edit reverted and then re-applied, and
the cells flicker. If the user edits meanwhile, the late report drops the completion and the
parent's value replaces the field. This is inherent to controlled inputs (a React DOM input reverts
the same way). For asynchronous flows use an uncontrolled field and call `setValue()` when the
value is ready. To normalise case without a controlled parent, prefer the `casing` option.

```ts
let parent = '';
const field = createOtpController({
  length: 4,
  value: parent,
  onChange: (value) => {
    parent = value;
  },
});
field.input('12');
parent; // => '12'
field.update({ value: parent });
field.getSnapshot().value; // => '12'
field.update({ value: '' });
field.getSnapshot().value; // => ''

const locked = createOtpController({ length: 4, value: '12' });
locked.input('123');
locked.getSnapshot().value; // => '123'
locked.update({ value: '12' });
locked.getSnapshot().value; // => '12'

const completed: string[] = [];
let accepted = '123';
const accepting = createOtpController({
  length: 4,
  value: accepted,
  onChange: (value) => {
    accepted = value;
  },
  onComplete: (value) => completed.push(value),
});
accepting.input('1234');
completed; // => []
accepting.update({ value: accepted });
completed; // => ['1234']
let filtered = '123';
const filtering = createOtpController({
  length: 4,
  value: filtered,
  onChange: (value) => {
    filtered = value.replace(/9/g, '');
  },
  onComplete: (value) => completed.push(value),
});
filtering.input('1239');
filtering.update({ value: filtered });
filtering.getSnapshot().value; // => '123'
completed; // => ['1234']

const sized = createOtpController({ length: 6, defaultValue: '123456' });
sized.update({ length: 4 });
sized.getSnapshot().value; // => '1234'
const before = sized.getSnapshot();
sized.update({ length: 4, charset: 'numeric', groups: [4] });
sized.getSnapshot() === before; // => true

const grouped = createOtpController({ length: 6, groups: [3, 3] });
grouped.update({ length: 4 }); // throws RangeError: update: "groups" must contain positive integers that add up to "length" (4), received [3, 3]
grouped.update({ length: 4, groups: [2, 2] });
grouped.getSnapshot().slots.length; // => 4
```

Use `setValue()` (non-silent) for a value that arrives from outside the field but should count as
the user's input, such as a code read by the WebOTP API or an SMS retriever: it fires `onChange` and
`onComplete`. Use `update({ value })` to mirror the parent's state.

`setValue(text)` accepts:

- `''`, which clears;
- a text that holds a code `extractCode` finds, so an SMS body can be passed as is;
- a bare code: nothing but valid characters, spaces and separators (`'12'`, `'123 456'`). A bare
  text with more than `length` valid characters is ignored, unless it is one code twice.

Anything else is ignored: the value stays, and neither subscribers nor callbacks run. An SMS
listener that reports an error string (`'Timeout Error.'`, `'Error: 15'`) cannot wipe or replace
the code the user typed. This filter applies to `setValue` only (silent or not): a controlled
`value` and `defaultValue` are the parent's truth and are sanitised (after `extractCode` when they
are longer than `length`).

```ts
const sms = createOtpController({ length: 6, defaultValue: '123' });
sms.setValue('Timeout Error.');
sms.setValue('Error: 15');
sms.getSnapshot().value; // => '123'
sms.setValue('<#> Your code is 482193 FA+9qCX9VSu');
sms.getSnapshot().value; // => '482193'
sms.setValue('12');
sms.getSnapshot().value; // => '12'
sms.setValue('');
sms.getSnapshot().value; // => ''
```

## Re-entrancy and errors

- A change made from inside a subscriber or callback (for example `clear()` in `onComplete`) is
  committed at once (`getSnapshot()` shows it), but its notifications are queued and delivered
  after the current ones, in order.
- A throwing subscriber or callback does not stop the others. The state stays committed, and the
  first error is rethrown synchronously to the caller of the method that caused the change (the
  DOM binder's event handler, for instance), after delivery has finished.
- Callbacks are synchronous. A rejected promise from an `async` callback is not caught by the
  controller.

```ts
const order: string[] = [];
const otp = createOtpController({
  length: 4,
  onChange: (value) => {
    order.push(`change ${value}`);
    if (value === '1234') otp.clear();
  },
  onComplete: (value) => order.push(`complete ${value}`),
});
otp.input('1234');
order; // => ['change 1234', 'complete 1234', 'change ']
otp.getSnapshot().value; // => ''

const failing = createOtpController({
  length: 2,
  onChange: () => {
    throw new Error('verification failed');
  },
});
failing.input('12'); // throws Error: verification failed
failing.getSnapshot().value; // => '12'
```

## Destroying a controller

`destroy()` drops every subscriber and every queued notification or callback, also when it is
called from inside one. Every later method call is a no-op, `subscribe` returns a no-op
unsubscribe, and `getSnapshot()` keeps returning the last snapshot.

```ts
const done = createOtpController({ length: 4, defaultValue: '12' });
done.destroy();
done.input('123');
done.getSnapshot().value; // => '12'
```

The DOM binder's disposer does not destroy the controller, and a destroyed controller does not
detach the binder. Call the disposer first: a field still attached to a destroyed controller
rewrites its last value after every keystroke, so it looks frozen.

## Server-side rendering

- Importing `@r5n/otp-core` or `@r5n/otp-core/dom` touches no globals. The root entry contains no
  DOM reference at all (it is type-checked against the ES library only).
- `createOtpController` works on the server: render the initial snapshot (`value`, `slots`,
  `isFocused: false`) on both sides and the markup matches during hydration.
- Call `attachOtpInput` only on the client (`onMounted`, `onSettled`, `afterNextRender`,
  `firstUpdated`, an effect).

## Snapshots and identity

- `getSnapshot()` returns the same frozen object until something changes. A call that changes
  nothing (same value, selection, focus and options) creates no snapshot and notifies nobody.
- Unchanged slots keep their identity, as do an equal selection and unchanged options, so memoised
  cells skip work.
- The methods do not use `this`: `useSyncExternalStore(controller.subscribe,
  controller.getSnapshot)`, signals and stores can take them unbound.

```ts
const otp = createOtpController({ length: 4 });
otp.setFocused(true);
const first = otp.getSnapshot();
otp.setSelection({ start: 0, end: 0 });
otp.getSnapshot() === first; // => true
otp.input('1');
const second = otp.getSnapshot();
second === first; // => false
second.slots[3] === first.slots[3]; // => true
second.options === first.options; // => true
Object.isFrozen(second); // => true
```

## What core does not do

- **Masking**: there is no mask glyph. Render `•` (or anything) in your cells; the value stays the
  real code.
- **Layout direction**: the value is always in logical order and core never reverses anything.
  Codes read left to right, so wrap the cells in `dir="ltr"` on right-to-left pages if you need to.
- **Clipboard**: core never reads or writes the clipboard. Pasting goes through the native `paste`
  event (the DOM binder handles it); clipboard polling is an opt-in feature of the React Native
  adapter with an injected provider.
- **Keyboard and focus**: no key handlers, no auto-focus, no blur on completion, no timers (the
  DOM binder only waits one task to apply a [form reset](dom-binder.md#form-reset)).
- **Verification**: core does not check a code with your server, and does not check the domain of
  an origin-bound `@domain #code` line.
- **Rendering**: core and the binder render nothing. See the
  [DOM binder](dom-binder.md#styling-the-cells) for markup and CSS.

## Known limitations

- **Android keyboards that compose words.** Gboard and similar keyboards send text as IME
  composition on `inputmode="text"` fields (non-numeric charsets). The binder applies composed text
  only when the composition ends, so cells update when a word is committed (space, suggestion tap,
  blur) rather than per key; the cells show no preview of the composing text. If the value is
  changed programmatically during a composition (`setValue`, `clear`, a controlled update), that
  change wins and the composed text is dropped. Numeric keyboards are not affected. Not yet
  verified on a device.
- **Grapheme clusters.** Cells hold code points, as described above. A combining mark typed as a
  separate edit is not recomposed with the character before it.
- **No built-in layout.** You render the cells; the [DOM binder guide](dom-binder.md) has a CSS
  starting point, and the [recipes](../recipes/README.md) show it per framework.
- **Caret placement by pointer.** A click on a cell places the native caret by the geometry of the
  transparent text, not by the cell. See [caret placement](dom-binder.md#caret-placement).
- **`type="number"` inputs** have no selection API: the binder cannot mirror the caret or intercept
  paste, browsers reject pasted text with letters, and arrow keys or the mouse wheel step the
  number. The binder keeps the code when the browser reports bad input (`e`, `-`, `+`), but use
  the default `type="text"`; the binder sets `inputmode`.
- **At most 32 characters** per code.
