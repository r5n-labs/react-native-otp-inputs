import { act, fireEvent, render, screen, userEvent } from '@testing-library/react-native';
import { Keyboard } from 'react-native';
import { OtpInput, type OtpInputProps } from '../index';
import { cellTexts, flatStyle, getCell, getInput, mockedInput } from './helpers';

const ACTIVE_BORDER = '#007AFF';

const setup = async (props: Partial<OtpInputProps> = {}) => {
  const log: string[] = [];
  const onChange = jest.fn((value: string) => log.push(`change:${value}`));
  const onComplete = jest.fn((value: string) => log.push(`complete:${value}`));
  await render(
    <OtpInput length={6} testID="otp" onChange={onChange} onComplete={onComplete} {...props} />,
  );
  return { log, onChange, onComplete, user: userEvent.setup() };
};

const activeCells = (length: number): number[] =>
  Array.from({ length }, (_, index) => index).filter(
    (index) => flatStyle(getCell(index)).borderColor === ACTIVE_BORDER,
  );

describe('typing and deleting', () => {
  test('types one character per cell, advances the active cell and completes once (#322 #265 #300)', async () => {
    const { log, user } = await setup();

    await user.type(getInput(), '12', { skipBlur: true });
    expect(activeCells(6)).toEqual([2]);
    await user.type(getInput(), '3456', { skipBlur: true });

    expect(cellTexts(6)).toEqual(['1', '2', '3', '4', '5', '6']);
    expect(activeCells(6)).toEqual([5]);
    expect(log).toEqual([
      'change:1',
      'change:12',
      'change:123',
      'change:1234',
      'change:12345',
      'change:123456',
      'complete:123456',
    ]);
  });

  test('Backspace removes one character per press and moves the active cell back (#265 #297)', async () => {
    const { onChange, user } = await setup();
    await user.type(getInput(), '123', { skipBlur: true });
    onChange.mockClear();

    await user.type(getInput(), '{Backspace}{Backspace}', { skipBlur: true });

    expect(onChange.mock.calls).toEqual([['12'], ['1']]);
    expect(cellTexts(6)).toEqual(['1', '', '', '', '', '']);
    expect(activeCells(6)).toEqual([1]);
  });

  test('change events alone drive the value: no key events and no render between them (#213 #235 #115)', async () => {
    const { onChange } = await setup();
    const { onChangeText } = getInput().props;

    await act(() => {
      for (const text of ['1', '12', '123', '1234', '123', '1235']) onChangeText(text);
    });

    expect(onChange.mock.calls.map(([value]) => value)).toEqual([
      '1',
      '12',
      '123',
      '1234',
      '123',
      '1235',
    ]);
    expect(getInput().props.value).toBe('1235');
  });

  test('never dismisses the keyboard or blurs while typing, deleting and pasting (#304 #265 #237, G5)', async () => {
    const dismiss = jest.spyOn(Keyboard, 'dismiss');
    const onBlur = jest.fn();
    await setup({ onBlur });
    const input = getInput();
    await fireEvent(input, 'focus');

    for (const text of ['1', '12', '123', '12', '1', '15', '123456']) {
      await fireEvent.changeText(input, text);
    }

    expect(getInput()).toBe(input);
    expect(getInput().props.value).toBe('123456');
    expect(dismiss).not.toHaveBeenCalled();
    expect(mockedInput.blur).not.toHaveBeenCalled();
    expect(onBlur).not.toHaveBeenCalled();
  });
});

describe('paste and autofill', () => {
  test('a whole code fills every cell with one onChange and one onComplete (#260 #302 #268)', async () => {
    const { log, user } = await setup({ length: 8 });

    await user.paste(getInput(), '16893991');

    expect(cellTexts(8)).toEqual(['1', '6', '8', '9', '3', '9', '9', '1']);
    expect(getInput().props.value).toBe('16893991');
    expect(log).toEqual(['change:16893991', 'complete:16893991']);
  });

  test.each([
    ['Your code is 123-456.'],
    ['G-123456'],
    ['123 456'],
    ['<#> Your ExampleApp code is 123456\nFA+9qCX9VSu'],
  ])('finds the code in pasted or autofilled text %j (#310 #276)', async (text) => {
    const { log, user } = await setup();

    await user.paste(getInput(), text);

    expect(getInput().props.value).toBe('123456');
    expect(log).toEqual(['change:123456', 'complete:123456']);
  });

  test('a code pasted after existing characters replaces them (#302 #255, G2)', async () => {
    const { log, user } = await setup();
    await user.type(getInput(), '1', { skipBlur: true });

    // The native field inserts at the caret: '1' + '123456'.
    await fireEvent.changeText(getInput(), '1123456');

    expect(getInput().props.value).toBe('123456');
    expect(log).toEqual(['change:1', 'change:123456', 'complete:123456']);
  });

  test('autofill with a key event for the whole code fills the cells once (#268)', async () => {
    const { log } = await setup({ length: 4 });

    await fireEvent(getInput(), 'keyPress', { nativeEvent: { key: '6162' } });
    await fireEvent.changeText(getInput(), '6162');

    expect(cellTexts(4)).toEqual(['6', '1', '6', '2']);
    expect(log).toEqual(['change:6162', 'complete:6162']);
  });
});

describe('characters', () => {
  test('digits only by default: rejected characters fire nothing and leave the native value (#310, G7)', async () => {
    const { onChange, user } = await setup();
    await user.type(getInput(), '12', { skipBlur: true });
    onChange.mockClear();

    await fireEvent.changeText(getInput(), '12*');
    await user.paste(getInput(), 'abcdef');

    expect(onChange).not.toHaveBeenCalled();
    expect(getInput().props.value).toBe('12');
    expect(getInput().props.keyboardType).toBe('number-pad');
  });

  test('alphanumeric codes with upper casing (#310 #4 #5)', async () => {
    const { onChange, user } = await setup({ length: 4, charset: 'alphanumeric', casing: 'upper' });

    await user.type(getInput(), 'a1-b', { skipBlur: true });

    expect(onChange.mock.calls.map(([value]) => value)).toEqual(['A', 'A1', 'A1B']);
    expect(getInput().props).toMatchObject({
      keyboardType: 'default',
      autoCapitalize: 'characters',
    });
  });
});

describe('completion (G6)', () => {
  test('fires for every different complete value, never for the same one again (#297 #133)', async () => {
    const { onComplete, user } = await setup();

    await user.paste(getInput(), '123456');
    await user.paste(getInput(), '654321');
    await user.paste(getInput(), '654321');
    await user.type(getInput(), '{Backspace}9', { skipBlur: true });

    expect(onComplete.mock.calls).toEqual([['123456'], ['654321'], ['654329']]);
  });
});

describe('instances and options', () => {
  test('two instances on one screen are independent (#162)', async () => {
    const first = jest.fn();
    const second = jest.fn();
    await render(
      <>
        <OtpInput length={4} testID="a" onChange={first} />
        <OtpInput length={6} testID="b" onChange={second} />
      </>,
    );

    await fireEvent.changeText(getInput('a'), '12');
    await fireEvent.changeText(getInput('b'), '9');

    expect(first.mock.calls).toEqual([['12']]);
    expect(second.mock.calls).toEqual([['9']]);
    expect(cellTexts(4, 'a')).toEqual(['1', '2', '', '']);
    expect(cellTexts(6, 'b')).toEqual(['9', '', '', '', '', '']);
  });

  test('a shorter length at runtime truncates the value without callbacks (scenario 30)', async () => {
    const onChange = jest.fn();
    const onComplete = jest.fn();
    const props = { testID: 'otp', onChange, onComplete, defaultValue: '12345' };
    const { rerender } = await render(<OtpInput length={6} {...props} />);

    await rerender(<OtpInput length={4} {...props} />);

    expect(cellTexts(4)).toEqual(['1', '2', '3', '4']);
    expect(screen.queryByTestId('otp-cell-4', { includeHiddenElements: true })).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
    expect(onComplete).not.toHaveBeenCalled();
  });

  test('an invalid length surfaces the core configuration error instead of rendering', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});

    // RNTL 14's `render` returns a promise; RNTL 13's (React 18 floor) throws synchronously.
    await expect(async () => render(<OtpInput length={0} />)).rejects.toThrow(RangeError);
  });
});
