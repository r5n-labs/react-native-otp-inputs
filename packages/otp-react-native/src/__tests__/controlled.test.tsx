import { describe, expect, jest, mock, spyOn, test } from 'bun:test';
import { act, fireEvent, render, screen, userEvent } from '@r5n/test-react-native/testing-library';
import { Activity, createRef, type RefObject, StrictMode, useState } from 'react';
import { Pressable } from 'react-native';
import { type OtpClipboardProvider, OtpInput, type OtpInputRef } from '../index';
import {
  appStateSubscriptions,
  cellTexts,
  flatStyle,
  flush,
  getCell,
  getInput,
  mockedInput,
} from './helpers';

/** A parent that keeps the code in state, as most screens do. */
const Parent = ({
  onChange,
  onComplete,
  inputRef,
  clipboardAutofill,
}: {
  onChange: (value: string) => void;
  onComplete: (value: string) => void;
  inputRef?: RefObject<OtpInputRef | null>;
  clipboardAutofill?: OtpClipboardProvider;
}) => {
  const [code, setCode] = useState('');
  const [error, setError] = useState(false);
  return (
    <>
      <OtpInput
        ref={inputRef}
        length={4}
        testID="otp"
        value={code}
        error={error}
        onChange={(value) => {
          onChange(value);
          setCode(value);
        }}
        onComplete={onComplete}
        clipboardAutofill={clipboardAutofill}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Wrong code"
        onPress={() => {
          setCode('');
          setError(true);
        }}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Fill"
        onPress={() => setCode('9876')}
      />
    </>
  );
};

/** A parent that drops every 9 from what the user enters. */
const Filtering = ({ onComplete }: { onComplete: (value: string) => void }) => {
  const [code, setCode] = useState('');
  return (
    <OtpInput
      length={4}
      testID="otp"
      value={code}
      onChange={(next) => setCode(next.replace(/9/g, ''))}
      onComplete={onComplete}
    />
  );
};

/** A parent that upper-cases what the user enters, and keeps its state while it rejects. */
const Shouting = ({ onComplete }: { onComplete: (value: string) => void }) => {
  const [code, setCode] = useState('');
  const [accepting, setAccepting] = useState(true);
  return (
    <>
      <OtpInput
        length={6}
        charset="alphanumeric"
        testID="otp"
        value={code}
        onChange={(next) => {
          if (accepting) setCode(next.toUpperCase());
        }}
        onComplete={onComplete}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Reject"
        onPress={() => setAccepting(false)}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Accept"
        onPress={() => setAccepting(true)}
      />
    </>
  );
};

describe('controlled value', () => {
  test('parent updates are silent; the parent may echo onChange (#297 #320, scenario 4 and 16)', async () => {
    const onChange = mock();
    const onComplete = mock();
    await render(<Parent onChange={onChange} onComplete={onComplete} />);

    await fireEvent.changeText(getInput(), '12');
    await fireEvent.changeText(getInput(), '2');
    await fireEvent.press(screen.getByRole('button', { name: 'Fill' }));

    expect(onChange.mock.calls).toEqual([['12'], ['2']]);
    expect(cellTexts(4)).toEqual(['9', '8', '7', '6']);
    expect(onComplete).not.toHaveBeenCalled();
  });

  test('reset after a wrong code: cells clear silently, focus stays, completion fires again (scenario 14, #277 #248)', async () => {
    const onChange = mock();
    const onComplete = mock();
    const ref = createRef<OtpInputRef>();
    await render(<Parent onChange={onChange} onComplete={onComplete} inputRef={ref} />);
    await fireEvent(getInput(), 'focus');
    await fireEvent.changeText(getInput(), '1234');

    await fireEvent.press(screen.getByRole('button', { name: 'Wrong code' }));

    expect(cellTexts(4)).toEqual(['', '', '', '']);
    expect(getInput().props.value).toBe('');
    expect(onChange.mock.calls).toEqual([['1234']]);
    expect(mockedInput.blur).not.toHaveBeenCalled();
    expect(ref.current?.isFocused()).toBe(true);

    await fireEvent.changeText(getInput(), '1234');
    expect(onComplete.mock.calls).toEqual([['1234'], ['1234']]);
  });

  test('a change the parent does not accept is reverted', async () => {
    const onChange = mock();
    await render(<OtpInput length={4} testID="otp" value="12" onChange={onChange} />);

    await fireEvent.changeText(getInput(), '123');

    expect(onChange.mock.calls).toEqual([['123']]);
    expect(getInput().props.value).toBe('12');
    expect(cellTexts(4)).toEqual(['1', '2', '', '']);
  });

  test('onComplete fires only for a complete value the parent accepts (C:S3-4)', async () => {
    const onComplete = mock();
    await render(<Filtering onComplete={onComplete} />);

    await fireEvent.changeText(getInput(), '1239');
    expect(cellTexts(4)).toEqual(['1', '2', '3', '']);
    expect(onComplete).not.toHaveBeenCalled();

    await fireEvent.changeText(getInput(), '1234');
    expect(onComplete.mock.calls).toEqual([['1234']]);
  });

  test('an upper-casing parent gets onComplete once after it rejected an edit', async () => {
    const onComplete = mock();
    await render(<Shouting onComplete={onComplete} />);

    await fireEvent.press(screen.getByRole('button', { name: 'Reject' }));
    await fireEvent.changeText(getInput(), 'a');
    expect(cellTexts(6)).toEqual(['', '', '', '', '', '']);
    await fireEvent.press(screen.getByRole('button', { name: 'Accept' }));
    await fireEvent.changeText(getInput(), 'abc123');

    expect(cellTexts(6)).toEqual(['A', 'B', 'C', '1', '2', '3']);
    expect(onComplete.mock.calls).toEqual([['ABC123']]);
  });

  test('an upper-casing parent gets onComplete once for a burst of keys rendered together', async () => {
    const onComplete = mock();
    await render(<Shouting onComplete={onComplete} />);

    await act(() => {
      for (const text of ['x', 'xy', 'XYz', 'XYz7', 'XYz78', 'XYz789']) {
        getInput().props.onChangeText(text);
      }
    });

    expect(cellTexts(6)).toEqual(['X', 'Y', 'Z', '7', '8', '9']);
    expect(onComplete.mock.calls).toEqual([['XYZ789']]);
  });

  test('defaultValue fills the cells without callbacks', async () => {
    const onChange = mock();
    const onComplete = mock();
    await render(
      <OtpInput
        length={4}
        testID="otp"
        defaultValue="1234"
        onChange={onChange}
        onComplete={onComplete}
      />,
    );

    expect(cellTexts(4)).toEqual(['1', '2', '3', '4']);
    expect(onChange).not.toHaveBeenCalled();
    expect(onComplete).not.toHaveBeenCalled();
  });

  test('callbacks are read at event time: a new onChange identity is used without re-creating state', async () => {
    const first = mock();
    const second = mock();
    const { rerender } = await render(<OtpInput length={4} testID="otp" onChange={first} />);
    await fireEvent.changeText(getInput(), '1');

    await rerender(<OtpInput length={4} testID="otp" onChange={second} />);
    await fireEvent.changeText(getInput(), '12');

    expect(first.mock.calls).toEqual([['1']]);
    expect(second.mock.calls).toEqual([['12']]);
  });
});

describe('ref API (scenario 15)', () => {
  test('setValue fires onChange and onComplete and extracts SMS codes (G4, #276)', async () => {
    const ref = createRef<OtpInputRef>();
    const onChange = mock();
    const onComplete = mock();
    await render(
      <OtpInput ref={ref} length={6} testID="otp" onChange={onChange} onComplete={onComplete} />,
    );

    await act(() => ref.current?.setValue('<#> Your code is 123456\nFA+9qCX9VSu'));

    expect(onChange.mock.calls).toEqual([['123456']]);
    expect(onComplete.mock.calls).toEqual([['123456']]);
    expect(ref.current?.getValue()).toBe('123456');
  });

  test('clear empties the value and fires onChange once', async () => {
    const ref = createRef<OtpInputRef>();
    const onChange = mock();
    await render(
      <OtpInput ref={ref} length={4} testID="otp" defaultValue="12" onChange={onChange} />,
    );

    await act(() => ref.current?.clear());
    await act(() => ref.current?.clear());

    expect(onChange.mock.calls).toEqual([['']]);
    expect(cellTexts(4)).toEqual(['', '', '', '']);
  });

  test('focus, blur and isFocused follow the native input', async () => {
    const ref = createRef<OtpInputRef>();
    await render(<OtpInput ref={ref} length={4} testID="otp" />);

    ref.current?.focus();
    ref.current?.blur();
    expect(mockedInput.focus).toHaveBeenCalledTimes(1);
    expect(mockedInput.blur).toHaveBeenCalledTimes(1);

    await fireEvent(getInput(), 'focus');
    expect(ref.current?.isFocused()).toBe(true);
    await fireEvent(getInput(), 'blur');
    expect(ref.current?.isFocused()).toBe(false);
  });

  test('blurOnComplete blurs right after onComplete (G5)', async () => {
    const log: string[] = [];
    mockedInput.blur.mockImplementation(() => log.push('blur'));
    const onComplete = (value: string) => log.push(`complete:${value}`);
    const { rerender } = await render(<OtpInput length={4} testID="otp" onComplete={onComplete} />);
    await fireEvent.changeText(getInput(), '1234');
    expect(log).toEqual(['complete:1234']);

    await rerender(<OtpInput length={4} testID="otp" onComplete={onComplete} blurOnComplete />);
    await fireEvent.changeText(getInput(), '4321');

    expect(log).toEqual(['complete:1234', 'complete:4321', 'blur']);
  });

  test('autoFocus focuses one frame after mount, unless disabled', async () => {
    jest.useFakeTimers();
    await render(<OtpInput length={4} autoFocus disabled />);
    await act(() => jest.runOnlyPendingTimers());
    expect(mockedInput.focus).not.toHaveBeenCalled();

    await render(<OtpInput length={4} autoFocus />);
    expect(mockedInput.focus).not.toHaveBeenCalled();
    await act(() => jest.runOnlyPendingTimers());
    expect(mockedInput.focus).toHaveBeenCalledTimes(1);
    jest.useRealTimers();
  });

  test('turning autoFocus off before the frame runs cancels the focus', async () => {
    jest.useFakeTimers();
    const { rerender } = await render(<OtpInput length={4} autoFocus />);
    await rerender(<OtpInput length={4} />);

    await act(() => jest.runOnlyPendingTimers());

    expect(mockedInput.focus).not.toHaveBeenCalled();
    jest.useRealTimers();
  });
});

describe('React lifecycle', () => {
  test('StrictMode: one callback per change, no render-phase updates, one listener (#320, scenario 17 and 18)', async () => {
    const errors = spyOn(console, 'error');
    const onChange = mock();
    const onComplete = mock();
    await render(
      <StrictMode>
        <Parent
          onChange={onChange}
          onComplete={onComplete}
          clipboardAutofill={{ getString: async () => '' }}
        />
      </StrictMode>,
    );
    await flush();

    for (const text of ['1', '12', '123']) await fireEvent.changeText(getInput(), text);
    await userEvent.setup().paste(getInput(), '9876');

    expect(onChange.mock.calls).toEqual([['1'], ['12'], ['123'], ['9876']]);
    expect(onComplete.mock.calls).toEqual([['9876']]);
    expect(errors).not.toHaveBeenCalled();
    const active = appStateSubscriptions().filter(
      ({ subscription }) => subscription.remove.mock.calls.length === 0,
    );
    expect(active).toHaveLength(1);
  });

  test('a hidden then visible <Activity> keeps the value and takes focus from the native input (C:S3-1)', async () => {
    const ref = createRef<OtpInputRef>();
    const onChange = mock();
    const tree = (mode: 'visible' | 'hidden') => (
      <Activity mode={mode}>
        <OtpInput ref={ref} length={4} testID="otp" onChange={onChange} />
      </Activity>
    );
    const { rerender } = await render(tree('visible'));
    await fireEvent(getInput(), 'focus');
    await fireEvent.changeText(getInput(), '12');

    // React Native blurs a hidden input; the event reaches a controller that is already destroyed.
    const hiddenInput = getInput();
    await rerender(tree('hidden'));
    await fireEvent(hiddenInput, 'blur');
    await rerender(tree('visible'));

    expect(ref.current?.isFocused()).toBe(false);
    expect(getInput().props.value).toBe('12');
    expect(cellTexts(4)).toEqual(['1', '2', '', '']);
    expect(flatStyle(getCell(2)).borderColor).not.toBe('#007AFF');
    await fireEvent.changeText(getInput(), '123');
    expect(onChange.mock.calls).toEqual([['12'], ['123']]);
    expect(cellTexts(4)).toEqual(['1', '2', '3', '']);

    // An input that is still focused natively keeps its focus state.
    mockedInput.isFocused.mockReturnValueOnce(true);
    await rerender(tree('hidden'));
    await rerender(tree('visible'));
    expect(ref.current?.isFocused()).toBe(true);
  });

  test('unmounting stops everything: later ref calls and native events change nothing', async () => {
    const ref = createRef<OtpInputRef>();
    const onChange = mock();
    const { unmount } = await render(
      <OtpInput ref={ref} length={4} testID="otp" onChange={onChange} />,
    );
    const { onChangeText } = getInput().props;
    const actions = ref.current;

    await unmount();
    onChangeText('1');
    actions?.setValue('1234');

    expect(onChange).not.toHaveBeenCalled();
    expect(ref.current).toBeNull();
  });
});
