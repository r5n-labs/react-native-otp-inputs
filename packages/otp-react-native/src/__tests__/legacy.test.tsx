import { beforeEach, describe, expect, jest, mock, spyOn, test } from 'bun:test';
import { act, fireEvent, render, screen } from '@r5n/test-react-native/testing-library';
import { Activity, createRef, StrictMode, useState } from 'react';
import { Keyboard } from 'react-native';
import OtpInputs, { OtpInput, type OtpInputsRef } from '../index';
import {
  cellTexts,
  eachRow,
  flatStyle,
  flush,
  getCell,
  getCellText,
  getInput,
  mockedInput,
  setAppRtl,
  setPlatform,
} from './helpers';

// The one-time deprecation warnings are covered in `legacy.warnings.test.tsx`.
beforeEach(() => {
  spyOn(console, 'warn').mockImplementation(() => {});
});

/** A v7-style parent that feeds `handleChange` back into `defaultValue`. */
const Echo = ({ handleChange }: { handleChange: (code: string) => void }) => {
  const [code, setCode] = useState('');
  return (
    <OtpInputs
      testID="otp"
      defaultValue={code}
      handleChange={(next) => {
        handleChange(next);
        setCode(next);
      }}
    />
  );
};

describe('v7 default export (G9)', () => {
  test('v7 defaults: 4 inputs, any character, phone pad, otpInput test IDs, dismiss on complete', async () => {
    const dismiss = spyOn(Keyboard, 'dismiss');
    const handleChange = mock();
    await render(<OtpInputs handleChange={handleChange} />);

    await fireEvent.changeText(getInput('otpInput'), 'a1');
    expect(dismiss).not.toHaveBeenCalled();
    await fireEvent.changeText(getInput('otpInput'), 'a1-Z');

    expect(handleChange.mock.calls).toEqual([['a1'], ['a1-Z']]);
    expect(cellTexts(4, 'otpInput')).toEqual(['a', '1', '-', 'Z']);
    expect(getInput('otpInput').props).toMatchObject({
      keyboardType: 'phone-pad',
      autoComplete: 'one-time-code',
    });
    expect(flatStyle(screen.root!)).toMatchObject({
      flex: 1,
      flexDirection: 'row',
      justifyContent: 'space-between',
      direction: 'ltr',
    });
    expect(dismiss).toHaveBeenCalledTimes(1);
  });

  test('maps v7 props onto OtpInput', async () => {
    const onFocus = mock();
    const onSubmitEditing = mock();
    await render(
      <OtpInputs
        numberOfInputs={3}
        testIDPrefix="code"
        defaultValue="12"
        secureTextEntry
        isRTL
        autoComplete="off"
        keyboardType="number-pad"
        placeholder="-"
        accessibilityLabel="Kod"
        returnKeyType="done"
        onFocus={onFocus}
        onSubmitEditing={onSubmitEditing}
        style={{ padding: 2 }}
        inputContainerStyles={{ borderColor: 'grey' }}
        focusStyles={{ borderColor: 'red' }}
        inputStyles={{ color: 'navy' }}
      />,
    );
    const input = screen.getByLabelText('Kod');
    await fireEvent(input, 'focus');
    await fireEvent(input, 'submitEditing');

    expect(input).toBe(getInput('code'));
    expect(cellTexts(3, 'code')).toEqual(['•', '•', '-']);
    expect(input.props).toMatchObject({
      autoComplete: 'off',
      keyboardType: 'number-pad',
      returnKeyType: 'done',
    });
    expect(input.props).not.toHaveProperty('secureTextEntry');
    expect(flatStyle(screen.root!)).toEqual(
      expect.objectContaining({ padding: 2, direction: 'rtl' }),
    );
    expect(flatStyle(screen.root!)).not.toHaveProperty('flex');
    expect(flatStyle(getCell(0, 'code')).borderColor).toBe('grey');
    expect(flatStyle(getCell(2, 'code')).borderColor).toBe('red');
    expect(flatStyle(getCellText(0, 'code')).color).toBe('navy');
    expect(onFocus).toHaveBeenCalledTimes(1);
    expect(onSubmitEditing).toHaveBeenCalledTimes(1);
  });

  // v7 reversed the cells inside a `row` that React Native mirrors in a right-to-left app, so the
  // first character was on the right exactly when `isRTL` and `I18nManager.isRTL` differed.
  eachRow([
    [false, false, 'ltr'],
    [true, false, 'rtl'],
    [false, true, 'rtl'],
    [true, true, 'ltr'],
  ] as const)(
    'isRTL=%s in an app with I18nManager.isRTL=%s lays the row out %s, as v7 did (P:S2-5)',
    async (isRTL, appIsRTL, expected) => {
      setAppRtl(appIsRTL);
      await render(<OtpInputs numberOfInputs={2} isRTL={isRTL} />);

      expect(flatStyle(screen.root!).direction).toBe(expected);
    },
  );

  eachRow([[0], [33], [2.5]] as const)(
    'numberOfInputs=%s throws a RangeError that names numberOfInputs, not only length (P:S4-7)',
    async (numberOfInputs) => {
      spyOn(console, 'error').mockImplementation(() => {});

      await expect(render(<OtpInputs numberOfInputs={numberOfInputs} />)).rejects.toThrow(
        RangeError,
      );
      await expect(render(<OtpInputs numberOfInputs={numberOfInputs} />)).rejects.toThrow(
        `invalid \`numberOfInputs\` (${numberOfInputs}), which v8 passes to OtpInput as \`length\`: ` +
          `resolveOptions: "length" must be an integer from 1 to 32, received ${numberOfInputs}`,
      );
    },
  );

  test('testID wins over testIDPrefix', async () => {
    await render(<OtpInputs testID="otp" testIDPrefix="ignored" />);

    expect(getInput('otp')).toBeOnTheScreen();
  });

  test.each([[{ editable: false }], [{ readOnly: true }]])(
    '%j disables the input',
    async (props) => {
      await render(<OtpInputs testID="otp" {...props} />);

      expect(getInput()).toBeDisabled();
    },
  );

  test('props that would break the hidden input are dropped', async () => {
    await render(
      <OtpInputs
        testID="otp"
        value="99"
        maxLength={1}
        selection={{ start: 0 }}
        selectTextOnFocus
        clearTextOnFocus
        caretHidden
        contextMenuHidden
      />,
    );
    await fireEvent.changeText(getInput(), '1234');

    expect(getInput().props.value).toBe('1234');
    for (const prop of [
      'maxLength',
      'selection',
      'selectTextOnFocus',
      'clearTextOnFocus',
      'caretHidden',
      'contextMenuHidden',
    ]) {
      expect(getInput().props).not.toHaveProperty(prop);
    }
  });

  test('ref.reset() clears and calls handleChange(""), also when empty, never the clipboard; ref.focus() focuses (#269, C:S4-3)', async () => {
    const ref = createRef<OtpInputsRef>();
    const handleChange = mock();
    const clipboard = { getString: mock(async () => ''), setString: mock() };
    await render(
      <OtpInputs
        ref={ref}
        testID="otp"
        handleChange={handleChange}
        clipboard={clipboard}
        defaultValue="12"
      />,
    );
    await flush();

    handleChange.mockClear();
    await act(() => ref.current?.reset());
    await act(() => ref.current?.reset());
    ref.current?.focus();

    expect(handleChange.mock.calls).toEqual([[''], ['']]);
    expect(cellTexts(4)).toEqual(['', '', '', '']);
    expect(clipboard.setString).not.toHaveBeenCalled();
    expect(mockedInput.focus).toHaveBeenCalledTimes(1);
  });
});

describe('v7 defaultValue (C:S2-1)', () => {
  test('mount: shown and reported once through handleChange, as v7 did; no keyboard dismissal', async () => {
    const dismiss = spyOn(Keyboard, 'dismiss');
    const handleChange = mock();
    await render(
      <StrictMode>
        <OtpInputs testID="otp" handleChange={handleChange} defaultValue="1234" />
      </StrictMode>,
    );

    expect(cellTexts(4)).toEqual(['1', '2', '3', '4']);
    expect(handleChange.mock.calls).toEqual([['1234']]);
    expect(dismiss).not.toHaveBeenCalled();
  });

  test('a later non-empty value fills the cells as if entered (SMS listener, #276 #297)', async () => {
    const dismiss = spyOn(Keyboard, 'dismiss');
    const handleChange = mock();
    const tree = (defaultValue?: string) => (
      <OtpInputs testID="otp" handleChange={handleChange} defaultValue={defaultValue} />
    );
    const { rerender } = await render(tree());

    await rerender(tree('Your code: 4821'));
    expect(cellTexts(4)).toEqual(['4', '8', '2', '1']);
    expect(handleChange.mock.calls).toEqual([['4821']]);
    expect(dismiss).toHaveBeenCalledTimes(1);

    await rerender(tree(''));
    await rerender(tree('4821'));
    expect(handleChange.mock.calls).toEqual([['4821']]);
  });

  test('a hidden then visible <Activity> does not apply the defaultValue again over what was typed', async () => {
    const handleChange = mock();
    const tree = (mode: 'visible' | 'hidden') => (
      <Activity mode={mode}>
        <OtpInputs testID="otp" handleChange={handleChange} defaultValue="12" />
      </Activity>
    );
    const { rerender } = await render(tree('visible'));
    await fireEvent.changeText(getInput(), '123');

    await rerender(tree('hidden'));
    await rerender(tree('visible'));

    expect(cellTexts(4)).toEqual(['1', '2', '3', '']);
    expect(handleChange.mock.calls).toEqual([['12'], ['123']]);
  });

  test('a parent that echoes handleChange into defaultValue does not loop', async () => {
    const handleChange = mock();
    await render(<Echo handleChange={handleChange} />);

    await fireEvent.changeText(getInput(), '1');
    await fireEvent.changeText(getInput(), '12');
    await fireEvent.changeText(getInput(), '1');

    expect(handleChange.mock.calls).toEqual([['1'], ['12'], ['1']]);
    expect(cellTexts(4)).toEqual(['1', '', '', '']);
  });

  test('a parent that sets state in handleChange never triggers a render-phase update warning, in StrictMode (#320)', async () => {
    const error = spyOn(console, 'error').mockImplementation(() => {});
    const handleChange = mock();
    await render(
      <StrictMode>
        <Echo handleChange={handleChange} />
      </StrictMode>,
    );

    await fireEvent.changeText(getInput(), '12');
    await fireEvent.changeText(getInput(), '1234');

    expect(handleChange.mock.calls).toEqual([['12'], ['1234']]);
    expect(cellTexts(4)).toEqual(['1', '2', '3', '4']);
    expect(error).not.toHaveBeenCalled();
  });
});

describe('v7 cell styling (C:S3-7)', () => {
  test('under v7 style props the cells have no built-in look', async () => {
    await render(
      <OtpInputs
        testID="otp"
        defaultValue="1"
        inputContainerStyles={{ margin: 2 }}
        inputStyles={{ borderWidth: 1, width: 40, height: 40 }}
      />,
    );
    await fireEvent(getInput(), 'focus');

    expect(flatStyle(getCell(0))).toEqual({ margin: 2 });
    expect(flatStyle(getCell(1))).toEqual({ margin: 2 });
    expect(flatStyle(getCellText(0))).toEqual({ borderWidth: 1, width: 40, height: 40 });
  });

  test.each([
    ['inputContainerStyles', { margin: 2 }],
    ['inputStyles', { fontSize: 20 }],
    ['focusStyles', { borderColor: 'red' }],
  ])('%s alone switches the built-in look off', async (name, style) => {
    await render(<OtpInputs testID="otp" {...{ [name]: style }} />);

    expect(flatStyle(getCell(0))).not.toHaveProperty('borderWidth');
    expect(flatStyle(getCellText(0))).not.toHaveProperty('fontWeight');
  });

  test('without v7 style props the built-in look stays', async () => {
    await render(<OtpInputs testID="otp" />);

    expect(flatStyle(getCell(0))).toMatchObject({ borderWidth: 1, minHeight: 52 });
  });

  test('placeholderTextColor, maxFontSizeMultiplier and allowFontScaling reach the cells', async () => {
    const { rerender } = await render(
      <OtpInputs
        testID="otp"
        placeholder="-"
        placeholderTextColor="red"
        maxFontSizeMultiplier={1.2}
      />,
    );
    expect(flatStyle(getCellText(0)).color).toBe('red');
    expect(getCellText(0).props.maxFontSizeMultiplier).toBe(1.2);
    expect(getInput().props).not.toHaveProperty('placeholderTextColor');

    await rerender(<OtpInputs testID="otp" allowFontScaling={false} />);
    expect(getCellText(0).props.maxFontSizeMultiplier).toBe(1);
  });
});

describe('v7 clipboard autofill', () => {
  /** A class-based module, like `@react-native-clipboard/clipboard`, that relies on `this`. */
  class ClipboardModule {
    text = '';
    async getString(): Promise<string> {
      return this.text;
    }
    async hasString(): Promise<boolean> {
      return this.text !== '';
    }
  }

  test('reads through the given clipboard module with its own `this` (#269 #259)', async () => {
    const clipboard = new ClipboardModule();
    const handleChange = mock();
    await render(<OtpInputs testID="otp" handleChange={handleChange} clipboard={clipboard} />);
    await flush();

    clipboard.text = 'Code: 4567';
    await fireEvent(getInput(), 'focus');
    await flush();

    expect(handleChange.mock.calls).toEqual([['4567']]);
  });

  test('hasString and getString both keep the `this` of a module with private state', async () => {
    class PrivateModule {
      #text = '';
      copy(text: string): void {
        this.#text = text;
      }
      async getString(): Promise<string> {
        return this.#text;
      }
      async hasString(): Promise<boolean> {
        return this.#text !== '';
      }
    }
    const clipboard = new PrivateModule();
    const handleChange = mock();
    await render(<OtpInputs testID="otp" handleChange={handleChange} clipboard={clipboard} />);
    await flush();

    clipboard.copy('Code: 4567');
    await fireEvent(getInput(), 'focus');
    await flush();

    expect(handleChange.mock.calls).toEqual([['4567']]);
  });

  test('a clipboard without getString is no clipboard: it renders and reads nothing (#269)', async () => {
    const handleChange = mock();
    // Untyped callers can pass `{}`, or a module that failed to load.
    await render(<OtpInputs testID="otp" handleChange={handleChange} clipboard={{} as never} />);
    await fireEvent(getInput(), 'focus');
    await flush();

    expect(handleChange).not.toHaveBeenCalled();
    expect(cellTexts(4)).toEqual(['', '', '', '']);
  });

  test('autofillListenerIntervalMS polls while focused', async () => {
    jest.useFakeTimers();
    const clipboard = new ClipboardModule();
    await render(<OtpInputs testID="otp" clipboard={clipboard} autofillListenerIntervalMS={500} />);
    await flush();
    await fireEvent(getInput(), 'focus');
    await flush();

    clipboard.text = '9999';
    await act(() => jest.advanceTimersByTime(500));
    await flush();

    expect(getInput().props.value).toBe('9999');
    jest.useRealTimers();
  });

  test('autofillFromClipboard={false} never reads', async () => {
    const clipboard = { getString: mock(async () => '1234') };
    await render(<OtpInputs testID="otp" clipboard={clipboard} autofillFromClipboard={false} />);
    await fireEvent(getInput(), 'focus');
    await flush();

    expect(clipboard.getString).not.toHaveBeenCalled();
  });
});

describe('device-android finding 3: secureTextEntry is a secure field on Android only', () => {
  test('Android: the hidden input has secureTextEntry, keeps the mask and a number pad', async () => {
    setPlatform('android');
    const handleChange = mock();
    await render(
      <OtpInputs handleChange={handleChange} secureTextEntry returnKeyType="done" testID="otp" />,
    );

    await fireEvent.changeText(getInput(), '1234');

    expect(getInput().props).toMatchObject({
      secureTextEntry: true,
      keyboardType: 'number-pad',
      returnKeyType: 'done',
    });
    expect(handleChange).toHaveBeenLastCalledWith('1234');
    expect(cellTexts(4)).toEqual(['•', '•', '•', '•']);
  });

  test('Android: a keyboard other than the phone pad is kept', async () => {
    setPlatform('android');
    await render(<OtpInputs secureTextEntry keyboardType="default" testID="otp" />);

    expect(getInput().props).toMatchObject({ secureTextEntry: true, keyboardType: 'default' });
  });

  test('Android: without secureTextEntry the input is an ordinary phone-pad field', async () => {
    setPlatform('android');
    await render(<OtpInputs secureTextEntry={false} testID="otp" />);

    expect(getInput().props).not.toHaveProperty('secureTextEntry');
    expect(getInput().props.keyboardType).toBe('phone-pad');
  });

  test('iOS: mask only, no secureTextEntry', async () => {
    setPlatform('ios');
    await render(<OtpInputs secureTextEntry defaultValue="12" testID="otp" />);

    expect(getInput().props).not.toHaveProperty('secureTextEntry');
    expect(getInput().props.keyboardType).toBe('phone-pad');
    expect(cellTexts(4)).toEqual(['•', '•', '', '']);
  });

  test('OtpInput default (also with mask) on Android: no secureTextEntry', async () => {
    setPlatform('android');
    await render(<OtpInput length={4} mask testID="otp" />);

    expect(getInput().props).not.toHaveProperty('secureTextEntry');
  });
});
