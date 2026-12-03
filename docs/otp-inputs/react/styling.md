# Styling (React web)

`@r5n/otp-react` ships no CSS. The root, the slots and the separators carry data attributes for
every state; style them with plain CSS, CSS modules, Tailwind or any CSS-in-JS library. The only
inline styles are functional: they keep the real `<input>` over the slots and invisible. Do not
override them (see [the input](#the-input)). Under a strict Content Security Policy, prefer
classes to inline `style` props of your own; see
[CSP](ssr-and-frameworks.md#content-security-policy).

## Data attributes

Boolean attributes are present (`""`) or absent, so `[data-active]` in CSS and `data-active:` in
Tailwind work.

| Element                         | Attribute                | Present when                                                                                                   |
| ------------------------------- | ------------------------ | -------------------------------------------------------------------------------------------------------------- |
| root `div`                      | `data-otp-root`          | always                                                                                                         |
|                                 | `dir`                    | `"ltr"` by default, `"rtl"` from `direction`; absent for `'auto'`                                              |
|                                 | `data-complete`          | the code has `length` characters                                                                               |
|                                 | `data-disabled`          | `disabled`                                                                                                     |
|                                 | `data-error`             | `error`, or a truthy `aria-invalid`                                                                            |
| slot `div` (`aria-hidden`)      | `data-otp-slot`          | always                                                                                                         |
|                                 | `data-index`             | always: `"0"`, `"1"`, ...                                                                                      |
|                                 | `data-active`            | the input is focused and the caret or selection is on this slot                                                |
|                                 | `data-filled`            | the slot holds a character                                                                                     |
|                                 | `data-caret`             | the slot is active and empty, nothing is selected, not read-only                                               |
|                                 | `data-placeholder`       | the slot is empty and shows the placeholder                                                                    |
|                                 | `data-first-in-group`    | first slot of its group                                                                                        |
|                                 | `data-last-in-group`     | last slot of its group                                                                                         |
| separator `div` (`aria-hidden`) | `data-otp-separator`     | between groups, when `renderSeparator` is given                                                                |
| `input`                         | `data-otp-input`         | always                                                                                                         |
| message `div` (`role="alert"`)  | `data-otp-error-message` | after the root, when `errorMessage` is given; it holds the message while `error` is set and is empty otherwise |

There is no "focused" attribute on the root: use `:focus-within`. `className` goes on the root and
`slotClassName` on every slot. The error message element is a sibling of the root, not a child, so
style it with `[data-otp-error-message]` (for example `[data-otp-error-message]:empty` to collapse
it).

## Plain CSS

```css
[data-otp-root] {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
}

[data-otp-slot] {
  display: grid;
  place-items: center;
  width: 2.75rem;
  height: 3.25rem;
  border: 1px solid #8e8e93;
  border-radius: 0.5rem;
  background: #fff;
  color: #1c1c1e;
  font:
    600 1.5rem / 1 ui-monospace,
    monospace;
}

[data-otp-slot][data-filled] {
  border-color: #3a3a3c;
}

[data-otp-slot][data-active] {
  border-color: #2563eb;
  box-shadow: 0 0 0 3px rgb(37 99 235 / 30%);
}

[data-otp-slot][data-placeholder] {
  color: #aeaeb2;
}

[data-otp-root][data-error] [data-otp-slot] {
  border-color: #dc2626;
}

[data-otp-root][data-complete]:not([data-error]) [data-otp-slot] {
  border-color: #16a34a;
}

[data-otp-root][data-disabled] {
  opacity: 0.5;
}

[data-otp-separator] {
  color: #8e8e93;
}

[data-otp-error-message] {
  margin-block-start: 0.5rem;
  color: #dc2626;
}

/* The input is transparent; also hide its selection highlight and autofill background. */
[data-otp-input]::selection {
  background: transparent;
}

[data-otp-input]:autofill {
  -webkit-text-fill-color: transparent;
  transition: background-color 9999s;
}

/* Windows High Contrast and other forced-colour modes drop box shadows and repaint borders. */
@media (forced-colors: active) {
  [data-otp-slot][data-active] {
    outline: 2px solid Highlight;
  }
}
```

Without the two `[data-otp-input]` rules, a double click or Select All paints a selection
highlight across the row, and Chrome and Safari paint their autofill background over it after an
SMS code is filled in. Browsers draw the autofill background with an `!important` rule, so it can
only be delayed (the long transition), not overridden.

In forced-colours mode (Windows High Contrast), the input keeps its transparent text and caret
through `forced-color-adjust: none` in its inline style. Your slot styles are repainted with system
colours, so mark the active slot with an `outline`, which survives, as in the last rule. With
`type="password"`, also hide the browser's buttons inside the field; see
[masking](api.md#masking).

### Joined slots per group

```css
[data-otp-root] {
  display: inline-flex;
  gap: 0;
}

[data-otp-slot] {
  border-radius: 0;
  margin-inline-start: -1px;
}

[data-otp-slot][data-first-in-group] {
  border-start-start-radius: 0.5rem;
  border-end-start-radius: 0.5rem;
}

[data-otp-slot][data-last-in-group] {
  border-start-end-radius: 0.5rem;
  border-end-end-radius: 0.5rem;
}

[data-otp-slot][data-active] {
  position: relative;
  z-index: 1;
}

[data-otp-separator] {
  padding-inline: 0.75rem;
}
```

Raising the active slot with `z-index` is safe: slots have `pointer-events: none`, so the input
underneath still receives every press.

### Dark mode

```css
[data-otp-slot] {
  border-color: light-dark(#8e8e93, #636366);
  background: light-dark(#fff, #1c1c1e);
  color: light-dark(#1c1c1e, #f2f2f7);
}

:root {
  color-scheme: light dark;
}
```

`light-dark()` follows `color-scheme`; use `@media (prefers-color-scheme: dark)` or your theme's
class selector if you support older browsers.

## Tailwind CSS

Tailwind v4 matches boolean data attributes directly (`data-active:`), and `group-data-*:` reads
the root's state. Mark the root with `group`:

```tsx
import { OtpInput } from '@r5n/otp-react';
import { verifyCode } from './api';

const slot = [
  'grid size-12 place-items-center rounded-lg border border-zinc-300 bg-white',
  'font-mono text-2xl font-semibold text-zinc-900',
  'data-filled:border-zinc-500',
  'data-active:border-blue-600 data-active:ring-3 data-active:ring-blue-600/30',
  'forced-colors:data-active:outline-2 forced-colors:data-active:outline-[Highlight]',
  'data-placeholder:text-zinc-400',
  'group-data-error:border-red-600',
  'group-data-disabled:opacity-50',
  'dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-50',
].join(' ');

export function TailwindCode() {
  return (
    <OtpInput
      length={6}
      groups={[3, 3]}
      className="group flex items-center gap-2"
      slotClassName={slot}
      renderSeparator={() => <span className="px-1 text-zinc-400">-</span>}
      placeholder="○"
      onComplete={verifyCode}
    />
  );
}
```

Add the input rules once to your stylesheet:

```css
@import "tailwindcss";

[data-otp-input]::selection {
  background: transparent;
}

[data-otp-input]:autofill {
  -webkit-text-fill-color: transparent;
  transition: background-color 9999s;
}
```

With Tailwind v3, use `data-[active]:` and `group-data-[error]:` instead. The `forced-colors:` line
keeps the active slot visible in Windows High Contrast, which drops the ring.

## A fake caret

The real caret is transparent, because it would be drawn at the input's squeezed text, not over a
slot. Draw your own in the slot that has it. With CSS only:

```css
[data-otp-slot][data-caret]::after {
  content: "";
  width: 2px;
  height: 1.5rem;
  background: currentColor;
  animation: otp-caret 1s steps(1) infinite;
}

@keyframes otp-caret {
  50% {
    opacity: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  [data-otp-slot][data-caret]::after {
    animation: none;
  }
}
```

Or with `renderCaret`, which renders inside the slot that has the caret, after its content:

```tsx
import { OtpInput } from '@r5n/otp-react';

export function CodeWithCaret() {
  return (
    <OtpInput
      length={6}
      slotClassName="slot"
      renderCaret={() => <span className="otp-caret" aria-hidden="true" />}
    />
  );
}
```

`data-caret` and `renderCaret` are absent while the code is complete, while text is selected and
while the input is read-only.

## Custom slot content

`render(slot, state)` replaces the content of each slot; the slot element and its attributes stay.
Use `state.display` to keep `mask` and `placeholder` working.

```tsx
import { OtpInput, type OtpSlot, type OtpSlotState } from '@r5n/otp-react';

function renderSlot(slot: OtpSlot, state: OtpSlotState) {
  return (
    <span
      className={state.isPlaceholder ? 'hint' : undefined}
      data-pop={slot.isFilled || undefined}
    >
      {state.display}
    </span>
  );
}

export function AnimatedSlots() {
  return <OtpInput length={4} mask placeholder="0000" render={renderSlot} />;
}
```

For a structure the component cannot produce (slots in a different element than the root, or a
canvas), use [`useOtp`](api.md#useotp).

## The input

The input carries these inline styles. They make it cover the root, stay interactive and stay
invisible; overriding them through `inputProps.style` can break paste or focus.

| Style                                                                                     | Why                                                                                                                               |
| ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `position: absolute; inset: 0; width: 100%; height: 100%`                                 | covers the root, so a press anywhere on the row focuses the real field                                                            |
| `opacity: 1`, transparent `color`, `-webkit-text-fill-color`, `caret-color`, `background` | invisible through colours: iOS Safari offers no long-press Paste on a fully transparent field                                     |
| `forced-color-adjust: none`                                                               | forced colours would paint the text and caret over the first slot                                                                 |
| `font-size: 16px`                                                                         | iOS Safari zooms the page into fields with smaller text                                                                           |
| `letter-spacing: -0.5em`, monospace, `text-align: start`                                  | squeezes the text into the start edge, so a press elsewhere puts the caret at the end, in left-to-right and right-to-left layouts |
| no border, outline, padding, margin or shadow                                             | nothing of the native field shows                                                                                                 |

The root has `position: relative` (merged with your `style`) and `dir="ltr"` unless `direction`
says otherwise. Do not hide the input with
`display: none`, `visibility: hidden` or a zero size: it would lose focus, paste, autofill and its
place in the accessibility tree. Draw the focus indicator on the slots (`data-active`) or the root
(`:focus-within`), because the input's outline is not visible.
