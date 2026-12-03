# Testing (React Native)

> The tests on this page were run against the packed package on 2026-12-03, every example as
> written and with no Jest configuration besides the preset, in two projects set up like the React
> Native template's: React Native 0.86.3 with React 19.2.3 and `test-renderer` 1.2.0, and React
> Native 0.88.1 with React 19.3.0 and `test-renderer` 1.3.1. Each ran on Jest 29.7 (what the
> template installs) and on Jest 30.5, with `@react-native/jest-preset` at the version of
> `react-native` and React Native Testing Library 14.1.1; all 12 tests passed in all four runs.

The component is one `TextInput` with cells drawn over it, so tests talk to that one input. Find
it by its accessibility label or by `testID`, then type, paste or change its text.

## Jest setup

No `transformIgnorePatterns` entry is needed. Next to the ES modules that Metro uses, the package
ships a CommonJS build, which Jest loads through the `require` export condition; `@r5n/otp-core`
does the same. Use `@react-native/jest-preset`, the Jest preset of every supported React Native
version, or `jest-expo` on Expo:

```js
// jest.config.js
module.exports = { preset: '@react-native/jest-preset' };
```

```js
// jest.config.js, Expo
module.exports = { preset: 'jest-expo' };
```

Install `@react-native/jest-preset` at the same version as `react-native`. The `react-native`
package still has a `jest-preset.js`, but it only forwards to `@react-native/jest-preset` and throws
an error that names it when it is not installed. Keep the Jest version your project template
installed (Jest 29 in the React Native 0.86 and 0.88 templates). The same examples also passed with
`jest-expo` 58 (Expo SDK 58, React Native 0.88.1).

### Testing Library version

Use React Native Testing Library 14 with `test-renderer`, matching your React minor (1.2 for React
19.2, 1.3 for React 19.3). In it `render`, `fireEvent` and `act` return promises and must be
awaited, as in the examples below.

## Finding the input

| Query                                                               | Finds                                  |
| ------------------------------------------------------------------- | -------------------------------------- |
| `screen.getByLabelText('One-time code, 6 digits')`                  | the hidden input, by its default label |
| `screen.getByTestId('otp')`                                         | the hidden input, with `testID="otp"`  |
| `screen.getByTestId('otp-cell-0', { includeHiddenElements: true })` | the first cell                         |

Cells are hidden from accessibility, so Testing Library skips them unless you pass
`includeHiddenElements: true`. Prefer asserting on the input (`toHaveDisplayValue`,
`toHaveAccessibilityValue`) and on your callbacks; query cells only to check what is drawn.

### End-to-end tests

End-to-end tools that read the accessibility tree (Maestro, XCUITest, Detox matchers by label) see
the same thing a screen reader does. On iOS the cells are hidden from that tree, so `otp-cell-0` and
the other cell test IDs cannot be found there; the tools find one text field with its label and
value. Type into that field, and assert its accessibility value rather than cell text. On iOS the
value reads `4 8 2 1 9 3, 6 of 6 entered` for a complete six-digit code (progress only,
`6 of 6 entered`, when `mask` is set). On Android the value holds only the error text, so assert
the field's text or your own screen's state there (a "Verified" message, for example). Android tools
that query views by resource ID (`uiautomator` and tools built on it) can still find the cell test
IDs, which become resource IDs; tools that use the accessibility tree cannot.

## Typing, paste and autofill

```tsx
// otp-input.test.tsx
import { fireEvent, render, screen, userEvent } from '@testing-library/react-native';
import { OtpInput } from 'react-native-otp-inputs';

const getInput = () => screen.getByLabelText('One-time code, 6 digits');

test('typing a code completes it once', async () => {
  const onComplete = jest.fn();
  await render(<OtpInput length={6} onComplete={onComplete} />);

  await userEvent.setup().type(getInput(), '123456');

  expect(getInput()).toHaveDisplayValue('123456');
  expect(onComplete).toHaveBeenCalledTimes(1);
  expect(onComplete).toHaveBeenCalledWith('123456');
});

test('characters outside the charset are rejected', async () => {
  const onChange = jest.fn();
  await render(<OtpInput length={6} onChange={onChange} />);

  await userEvent.setup().type(getInput(), '1a2');

  expect(getInput()).toHaveDisplayValue('12');
  expect(onChange).toHaveBeenLastCalledWith('12');
});

test('pasting an SMS extracts the code', async () => {
  const onComplete = jest.fn();
  await render(<OtpInput length={6} onComplete={onComplete} />);

  await userEvent.setup().paste(getInput(), 'Your code is 123-456. Do not share it.');

  expect(onComplete).toHaveBeenCalledWith('123456');
});

test('autofill replaces digits typed before it', async () => {
  const onComplete = jest.fn();
  await render(<OtpInput length={6} onComplete={onComplete} />);
  await userEvent.setup().type(getInput(), '12', { skipBlur: true });

  // iOS and Android insert an autofilled code at the caret, as one change.
  await fireEvent.changeText(getInput(), '12654321');

  expect(getInput()).toHaveDisplayValue('654321');
  expect(onComplete).toHaveBeenCalledWith('654321');
});
```

`userEvent.type` sends one change per character, as a keyboard does. `userEvent.paste` selects the
whole value and pastes, like Select All followed by Paste. Autofill and SMS suggestions arrive as
one change with the code inserted at the caret, which `fireEvent.changeText` reproduces.

## What the cells and screen readers get

```tsx
// otp-state.test.tsx
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { createRef } from 'react';
import { AccessibilityInfo } from 'react-native';
import { OtpInput, type OtpInputRef } from 'react-native-otp-inputs';

test('cells show the value and the input reports progress', async () => {
  await render(<OtpInput length={6} testID="otp" />);

  await fireEvent.changeText(screen.getByTestId('otp'), '123');

  expect(screen.getByTestId('otp-cell-0', { includeHiddenElements: true })).toHaveTextContent('1');
  expect(screen.getByTestId('otp-cell-3', { includeHiddenElements: true })).toHaveTextContent('');
  expect(screen.getByTestId('otp')).toHaveAccessibilityValue({ text: '1 2 3, 3 of 6 entered' });
});

test('a masked code hides the characters', async () => {
  await render(<OtpInput length={4} testID="otp" mask defaultValue="12" />);

  expect(screen.getByTestId('otp-cell-0', { includeHiddenElements: true })).toHaveTextContent('•');
  expect(screen.getByTestId('otp')).toHaveAccessibilityValue({ text: '2 of 4 entered' });
});

test('completion is announced', async () => {
  const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibilityWithOptions');
  await render(<OtpInput length={4} testID="otp" />);

  await fireEvent.changeText(screen.getByTestId('otp'), '1234');

  expect(announce).toHaveBeenCalledWith('Code complete', { queue: true });
  announce.mockRestore();
});

test('ref.setValue takes a whole SMS body and ignores other text', async () => {
  const ref = createRef<OtpInputRef>();
  const onComplete = jest.fn();
  await render(<OtpInput ref={ref} length={6} onComplete={onComplete} />);

  await act(() => ref.current?.setValue('<#> Your code is 482913\nFA+9qCX9VSu'));
  await act(() => ref.current?.setValue('Timeout Error.'));

  expect(ref.current?.getValue()).toBe('482913');
  expect(onComplete).toHaveBeenCalledTimes(1);
  expect(onComplete).toHaveBeenCalledWith('482913');
});
```

Jest runs as iOS unless you mock `Platform`. On Android the accessibility value holds only the
error text, so the progress assertions above apply to iOS. React Native's Jest mock has
`announceForAccessibilityWithOptions`, which is the call the component makes, so spy on that one.

## Controlled inputs

A controlled `onComplete` fires once the parent's next render answers the edit: with the same
code, or with a normalised one (then `onComplete` receives the parent's value). A parent that keeps
its previous value or reports an incomplete one gets no `onComplete`. Testing Library's `fireEvent`
and `userEvent` wait for that render, so assert right after them:

```tsx
// otp-controlled.test.tsx
import { fireEvent, render, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { OtpInput } from 'react-native-otp-inputs';

function Screen({ onComplete }: { onComplete: (code: string) => void }) {
  const [code, setCode] = useState('');
  return (
    <OtpInput length={4} testID="otp" value={code} onChange={setCode} onComplete={onComplete} />
  );
}

function UpperCase({ onComplete }: { onComplete: (code: string) => void }) {
  const [code, setCode] = useState('');
  return (
    <OtpInput
      length={4}
      charset="alphanumeric"
      testID="otp"
      value={code}
      onChange={(next) => setCode(next.toUpperCase())}
      onComplete={onComplete}
    />
  );
}

function DigitsBelowFive({ onComplete }: { onComplete: (code: string) => void }) {
  const [code, setCode] = useState('');
  return (
    <OtpInput
      length={4}
      testID="otp"
      value={code}
      onChange={(next) => setCode(next.replace(/[5-9]/g, ''))}
      onComplete={onComplete}
    />
  );
}

test('a controlled code completes once the parent accepts it', async () => {
  const onComplete = jest.fn();
  await render(<Screen onComplete={onComplete} />);

  await fireEvent.changeText(screen.getByTestId('otp'), '1234');

  expect(onComplete).toHaveBeenCalledWith('1234');
});

test('a code the parent normalises completes with the parent value', async () => {
  const onComplete = jest.fn();
  await render(<UpperCase onComplete={onComplete} />);

  await fireEvent.changeText(screen.getByTestId('otp'), 'ab12');

  expect(screen.getByTestId('otp')).toHaveDisplayValue('AB12');
  expect(onComplete).toHaveBeenCalledTimes(1);
  expect(onComplete).toHaveBeenCalledWith('AB12');
});

test('a code the parent rejects never completes', async () => {
  const onComplete = jest.fn();
  await render(<DigitsBelowFive onComplete={onComplete} />);

  await fireEvent.changeText(screen.getByTestId('otp'), '1239');

  expect(screen.getByTestId('otp')).toHaveDisplayValue('123');
  expect(onComplete).not.toHaveBeenCalled();
});
```

## Clipboard autofill

Pass a fake provider. The first read is the baseline and is never applied; focusing the input
reads again.

```tsx
// otp-clipboard.test.tsx
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { OtpInput, type OtpClipboardProvider } from 'react-native-otp-inputs';

test('a code copied after mount is filled in on focus', async () => {
  let clipboardText = 'Your code is 111111';
  const provider: OtpClipboardProvider = { getString: async () => clipboardText };
  const onComplete = jest.fn();
  await render(
    <OtpInput length={6} testID="otp" clipboardAutofill={provider} onComplete={onComplete} />,
  );
  await act(async () => {}); // let the baseline read settle

  clipboardText = 'Your code is 222222';
  await fireEvent(screen.getByTestId('otp'), 'focus');
  await act(async () => {});

  expect(onComplete).toHaveBeenCalledTimes(1);
  expect(onComplete).toHaveBeenCalledWith('222222');
});
```

## Things to know

- **Focus methods are mocks.** React Native's Jest setup replaces `TextInput`'s native methods, so
  `ref.current.focus()` and `autoFocus` do not fire `onFocus` in tests. Fire the event yourself:
  `fireEvent(input, 'focus')`.
- **`autoFocus` uses `requestAnimationFrame`.** With fake timers, advance them before asserting on
  anything that depends on it.
- **Test IDs changed in v8.** v7 put `testIDPrefix-0` to `testIDPrefix-N` on N inputs. v8 has one
  input with the test ID itself and cells with `-cell-N`; the deprecated default export still uses
  `otpInput` as the base. See the [migration guide](../migration/v7-to-v8.md#test-ids-and-accessibility-labels).
- **Development warnings.** Jest runs with `__DEV__` set, so the component's
  [development warnings](troubleshooting.md#warnings-in-development) appear in tests, once per test
  file: the deprecated default export, a `value` without `onChange`, managed props in
  `textInputProps` or `cellProps`. Fix the cause, or allow the message if your setup fails tests on
  warnings.
- **Devices.** Jest checks the component's logic and props, not what iOS, Android or a keyboard do.
  Check autofill, paste menus and screen readers on devices; the
  [platform notes](../platform-notes/react-native.md#device-checklist) list what to try.
