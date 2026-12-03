import { describe, expect, mock, spyOn, test } from 'bun:test';
import { AccessibilityInfo } from '@r5n/test-react-native/react-native';
import { fireEvent, render, screen, userEvent } from '@r5n/test-react-native/testing-library';
import { createRef } from 'react';
import { Text } from 'react-native';
import {
  type OtpCellProps,
  OtpInput,
  type OtpInputCellState,
  type OtpInputRef,
  type OtpTextInputProps,
} from '../index';
import {
  cellTexts,
  eachRow,
  flatStyle,
  getCell,
  getCellText,
  getInput,
  hostChildren,
  hostDescendants,
  mockedInput,
  setAppRtl,
  setPlatform,
} from './helpers';

describe('hidden input', () => {
  const FORBIDDEN = [
    'maxLength',
    'inputMode',
    'caretHidden',
    'contextMenuHidden',
    'pointerEvents',
    'secureTextEntry',
    'selection',
    'autoFocus',
    'selectTextOnFocus',
  ];

  test.each([
    [
      'ios',
      { textContentType: 'oneTimeCode', smartInsertDelete: false },
      ['cursorColor', 'disableFullscreenUI', 'importantForAutofill'],
    ],
    [
      'android',
      { cursorColor: 'transparent', disableFullscreenUI: true },
      ['textContentType', 'smartInsertDelete', 'importantForAutofill'],
    ],
  ] as const)(
    '%s: one overlay input with the OTP props and none of the forbidden ones (P1, P2, G1, #306 #268)',
    async (os, platformProps, absent) => {
      setPlatform(os);
      await render(<OtpInput length={6} testID="otp" cellStyle={{ width: 50 }} />);
      const input = getInput();

      const root = screen.root!;
      expect(hostDescendants(root, 'TextInput')).toEqual([input]);
      expect(hostChildren(root).at(-1)).toBe(input);
      expect(flatStyle(input)).toEqual({
        position: 'absolute',
        top: 0,
        right: 0,
        bottom: 0,
        left: 0,
        opacity: 0.02,
        color: 'transparent',
        backgroundColor: 'transparent',
        fontSize: 1,
        includeFontPadding: false,
      });
      expect(input.props).toMatchObject({
        autoComplete: 'one-time-code',
        keyboardType: 'number-pad',
        autoCorrect: false,
        spellCheck: false,
        autoCapitalize: 'none',
        allowFontScaling: false,
        selectionColor: 'transparent',
        editable: true,
        ...platformProps,
      });
      for (const prop of [...FORBIDDEN, ...absent]) expect(input.props).not.toHaveProperty(prop);
      for (let index = 0; index < 6; index++) {
        expect(getCell(index).props.pointerEvents).toBe('none');
      }
    },
  );

  test.each([
    ['ios', { autoComplete: 'off', textContentType: 'none' }],
    ['android', { autoComplete: 'off', importantForAutofill: 'no' }],
  ] as const)('%s: autoComplete="off" opts out of autofill', async (os, expected) => {
    setPlatform(os);
    await render(<OtpInput length={4} testID="otp" autoComplete="off" />);

    expect(getInput().props).toMatchObject(expected);
  });

  test('on a platform that is neither iOS nor Android only the shared props are set (react-native-web)', async () => {
    setPlatform('web');
    await render(<OtpInput length={4} testID="otp" />);

    expect(getInput().props).toMatchObject({
      autoComplete: 'one-time-code',
      keyboardType: 'number-pad',
      selectionColor: 'transparent',
    });
    for (const prop of [
      'textContentType',
      'smartInsertDelete',
      'cursorColor',
      'disableFullscreenUI',
      'importantForAutofill',
    ]) {
      expect(getInput().props).not.toHaveProperty(prop);
    }
  });

  test("autoComplete='one-time-code' is accepted as on the web (W:#20)", async () => {
    setPlatform('ios');
    await render(<OtpInput length={4} testID="otp" autoComplete="one-time-code" />);

    expect(getInput().props).toMatchObject({
      autoComplete: 'one-time-code',
      textContentType: 'oneTimeCode',
    });
  });

  test('textInputProps reach the input but cannot re-enable managed or forbidden props (G1, C:S3-6)', async () => {
    spyOn(console, 'warn').mockImplementation(() => {});
    // A JavaScript caller (or a cast) can pass props the types forbid.
    const textInputProps = {
      keyboardType: 'visible-password',
      secureTextEntry: true,
      maxLength: 1,
      value: '99',
      defaultValue: '99',
      selection: { start: 0, end: 0 },
      editable: true,
      readOnly: true,
      caretHidden: true,
      contextMenuHidden: true,
      pointerEvents: 'none',
      selectTextOnFocus: true,
      clearTextOnFocus: true,
      inputMode: 'text',
      style: { margin: 4, opacity: 1 },
    } as unknown as OtpTextInputProps;
    await render(<OtpInput length={4} testID="otp" disabled textInputProps={textInputProps} />);

    expect(getInput().props).toMatchObject({
      keyboardType: 'visible-password',
      secureTextEntry: true,
      value: '',
      editable: false,
    });
    for (const prop of [
      'maxLength',
      'defaultValue',
      'selection',
      'readOnly',
      'caretHidden',
      'contextMenuHidden',
      'pointerEvents',
      'selectTextOnFocus',
      'clearTextOnFocus',
      'inputMode',
    ]) {
      expect(getInput().props).not.toHaveProperty(prop);
    }
    expect(flatStyle(getInput())).toMatchObject({ margin: 4, opacity: 0.02, position: 'absolute' });
  });

  test("enterKeyHint defaults to 'done' (the Done button that dismisses a number pad) and can be overridden (D:#7)", async () => {
    const { rerender } = await render(<OtpInput length={4} testID="otp" />);
    expect(getInput().props.enterKeyHint).toBe('done');

    await rerender(<OtpInput length={4} testID="otp" textInputProps={{ enterKeyHint: 'go' }} />);
    expect(getInput().props.enterKeyHint).toBe('go');
  });

  test('textInputProps.testID and accessibilityState are kept (C:S4-5)', async () => {
    await render(
      <OtpInput
        length={4}
        disabled
        textInputProps={{ testID: 'mine', accessibilityState: { busy: true } }}
      />,
    );

    expect(getInput('mine').props.accessibilityState).toEqual({ busy: true, disabled: true });
    expect(getCell(0, 'mine')).toBeTruthy();
  });

  test('the props of OtpInput win over textInputProps for the test ID, the label and the disabled state', async () => {
    await render(
      <OtpInput
        length={4}
        testID="own"
        accessibilityLabel="Own label"
        disabled
        textInputProps={{
          testID: 'theirs',
          accessibilityLabel: 'Their label',
          accessibilityState: { disabled: false, busy: true },
        }}
      />,
    );

    expect(getInput('own').props).toMatchObject({
      accessibilityLabel: 'Own label',
      accessibilityState: { busy: true, disabled: true },
    });
    expect(screen.queryByTestId('theirs')).toBeNull();
  });

  test('textInputProps handlers run after the component handlers and cannot replace them', async () => {
    const calls: string[] = [];
    await render(
      <OtpInput
        length={4}
        testID="otp"
        onFocus={() => calls.push('onFocus')}
        onBlur={() => calls.push('onBlur')}
        textInputProps={{
          onChangeText: (text) => calls.push(`text ${text}`),
          onSelectionChange: () => calls.push('selection'),
          onFocus: () => calls.push('textInputProps.onFocus'),
          onBlur: () => calls.push('textInputProps.onBlur'),
        }}
      />,
    );

    await fireEvent(getInput(), 'focus');
    await fireEvent.changeText(getInput(), '12');
    await fireEvent(getInput(), 'selectionChange', {
      nativeEvent: { selection: { start: 2, end: 2 } },
    });
    await fireEvent(getInput(), 'blur');

    expect(calls).toEqual([
      'onFocus',
      'textInputProps.onFocus',
      'text 12',
      'selection',
      'onBlur',
      'textInputProps.onBlur',
    ]);
    expect(cellTexts(4)).toEqual(['1', '2', '', '']);
  });

  test('a collapsed caret away from the end is pinned back to it (#322, G12)', async () => {
    const { setSelection } = mockedInput;
    await render(<OtpInput length={6} testID="otp" cellStyle={{ borderColor: 'grey' }} />);
    await fireEvent(getInput(), 'focus');
    await fireEvent.changeText(getInput(), '123');

    await fireEvent(getInput(), 'selectionChange', {
      nativeEvent: { selection: { start: 0, end: 0 } },
    });

    expect(setSelection.mock.calls).toEqual([[3, 3]]);
    expect(flatStyle(getCell(3)).borderColor).toBe('#007AFF');
    expect(flatStyle(getCell(0)).borderColor).toBe('grey');
  });

  test('a collapsed caret at the end is left alone', async () => {
    const { setSelection } = mockedInput;
    await render(<OtpInput length={6} testID="otp" />);
    await fireEvent(getInput(), 'focus');
    await fireEvent.changeText(getInput(), '123');

    await fireEvent(getInput(), 'selectionChange', {
      nativeEvent: { selection: { start: 3, end: 3 } },
    });

    expect(setSelection).not.toHaveBeenCalled();
  });

  test('a selected range is shown on the cells and replaced by the next edit', async () => {
    const { setSelection } = mockedInput;
    await render(<OtpInput length={6} testID="otp" defaultValue="123456" />);
    await fireEvent(getInput(), 'focus');

    await fireEvent(getInput(), 'selectionChange', {
      nativeEvent: { selection: { start: 1, end: 3 } },
    });
    const highlighted = [0, 1, 2, 3].map((index) => flatStyle(getCell(index)).borderColor);
    await fireEvent.changeText(getInput(), '19456');

    expect(highlighted).toEqual(['#8E8E93', '#007AFF', '#007AFF', '#8E8E93']);
    expect(setSelection).not.toHaveBeenCalled();
    expect(getInput().props.value).toBe('19456');
  });

  test('a range is mapped from UTF-16 offsets to cells for astral characters (T5, C:S4-7)', async () => {
    await render(<OtpInput length={4} testID="otp" charset="any" defaultValue="😀😀ab" />);
    await fireEvent(getInput(), 'focus');

    // The second emoji: UTF-16 offsets 2 to 4, cell 1.
    await fireEvent(getInput(), 'selectionChange', {
      nativeEvent: { selection: { start: 2, end: 4 } },
    });

    const active = [0, 1, 2, 3].map((index) => flatStyle(getCell(index)).borderColor === '#007AFF');
    expect(active).toEqual([false, true, false, false]);
  });

  test('a caret reported before its change event is not pinned (Android event order)', async () => {
    const { setSelection } = mockedInput;
    await render(<OtpInput length={6} testID="otp" defaultValue="12" />);

    await fireEvent(getInput(), 'selectionChange', {
      nativeEvent: { selection: { start: 3, end: 3 } },
    });
    await fireEvent.changeText(getInput(), '123');

    expect(setSelection).not.toHaveBeenCalled();
    expect(getInput().props.value).toBe('123');
  });
});

describe('accessibility (P4)', () => {
  test('the input is the only accessible element, labelled by default, never by its test ID (G10, W:#20)', async () => {
    await render(<OtpInput length={6} testID="otp" defaultValue="12" />);

    const input = screen.getByLabelText('One-time code, 6 digits');
    expect(input).toBe(getInput());
    expect(input).not.toHaveAccessibleName('otp');
    expect(input.props.accessibilityValue).toEqual({ text: '1 2, 2 of 6 entered' });
    expect(screen.queryByTestId('otp-cell-0')).toBeNull();
    expect(getCell(0)).not.toBeVisible();
  });

  test.each([
    [1, 'numeric', 'One-time code, 1 digit'],
    [4, 'alphabetic', 'One-time code, 4 letters'],
    [1, 'alphanumeric', 'One-time code, 1 character'],
    [6, 'any', 'One-time code, 6 characters'],
  ] as const)(
    'length %i %s is labelled %j, as on the web (W:#20)',
    async (length, charset, label) => {
      await render(<OtpInput length={length} charset={charset} />);

      expect(screen.getByLabelText(label)).toBeOnTheScreen();
    },
  );

  test('label, hint and texts can be overridden', async () => {
    await render(
      <OtpInput
        length={4}
        error
        accessibilityLabel="Code SMS"
        accessibilityHint="Wpisz kod"
        accessibilityTexts={{
          error: 'Błędny kod',
          progress: (filled, length) => `${filled} z ${length}`,
        }}
      />,
    );

    const input = screen.getByLabelText('Code SMS');
    expect(input.props.accessibilityHint).toBe('Wpisz kod');
    expect(input.props.accessibilityValue).toEqual({ text: 'Błędny kod, 0 z 4' });
  });

  test('announces completion and an error that turns on, not one present at mount, queued behind speech (W:#17)', async () => {
    const announce = AccessibilityInfo.announceForAccessibilityWithOptions;
    const { rerender } = await render(<OtpInput length={4} testID="otp" error />);
    await fireEvent.changeText(getInput(), '1234');

    await rerender(<OtpInput length={4} testID="otp" />);
    await rerender(<OtpInput length={4} testID="otp" error />);
    await rerender(
      <OtpInput
        length={4}
        testID="otp"
        error={false}
        accessibilityTexts={{ complete: false, error: false }}
      />,
    );
    await rerender(
      <OtpInput length={4} testID="otp" error accessibilityTexts={{ error: false }} />,
    );
    await fireEvent.changeText(getInput(), '4321');

    const queued = { queue: true };
    expect(announce.mock.calls).toEqual([
      ['Code complete', queued],
      ['Incorrect code', queued],
      ['Code complete', queued],
    ]);
  });

  test('cell text scales up to 200% by default (Dynamic Type, WCAG 1.4.4, W:#16)', async () => {
    const { rerender } = await render(<OtpInput length={2} testID="otp" />);
    expect(getCellText(0).props.maxFontSizeMultiplier).toBe(2);

    await rerender(<OtpInput length={2} testID="otp" maxFontSizeMultiplier={1.5} />);
    expect(getCellText(0).props.maxFontSizeMultiplier).toBe(1.5);
  });

  eachRow([
    [false, { text: '' }],
    [true, { text: 'Incorrect code' }],
  ] as const)(
    'android: no per-keystroke value in the content description, only the error (error=%s, W:#8)',
    async (error, expected) => {
      setPlatform('android');
      await render(<OtpInput length={4} testID="otp" mask error={error} />);

      await fireEvent.changeText(getInput(), '12');

      expect(getInput().props.accessibilityValue).toEqual(expected);
    },
  );

  test('android: the value stays an object when an error clears, so TalkBack keeps the name', async () => {
    setPlatform('android');
    const { rerender } = await render(<OtpInput length={4} testID="otp" error />);
    expect(getInput().props.accessibilityValue).toEqual({ text: 'Incorrect code' });

    await rerender(<OtpInput length={4} testID="otp" error={false} />);

    // `undefined` here made React Native empty the content description on Android.
    expect(getInput().props.accessibilityValue).toEqual({ text: '' });
  });

  test('cells, separators and custom cells are hidden from touches and both screen readers (P4, C:S4-7)', async () => {
    const { rerender } = await render(<OtpInput length={4} testID="otp" groups={[2, 2]} />);
    const hidden = {
      pointerEvents: 'none',
      accessibilityElementsHidden: true,
      importantForAccessibility: 'no-hide-descendants',
    };
    const decorations = () => hostChildren(screen.root!).filter((child) => child !== getInput());

    expect(decorations()).toHaveLength(5);
    for (const view of decorations()) expect(view.props).toMatchObject(hidden);

    await rerender(
      <OtpInput length={4} testID="otp" groups={[2, 2]} renderCell={() => <Text>x</Text>} />,
    );
    for (const view of decorations()) expect(view.props).toMatchObject(hidden);
  });
});

describe('cell states', () => {
  const styles = {
    cellStyle: { borderColor: 'grey' },
    filledCellStyle: { borderColor: 'black' },
    focusedCellStyle: { borderColor: 'red' },
    errorCellStyle: { borderColor: 'orange' },
  };
  const borders = (length: number) =>
    Array.from({ length }, (_, index) => flatStyle(getCell(index)).borderColor);

  test('filled < focused < error, focused only while focused (#319 #305, scenario 23)', async () => {
    const { rerender } = await render(
      <OtpInput length={4} testID="otp" defaultValue="12" {...styles} />,
    );
    expect(borders(4)).toEqual(['black', 'black', 'grey', 'grey']);

    await fireEvent(getInput(), 'focus');
    expect(borders(4)).toEqual(['black', 'black', 'red', 'grey']);

    await rerender(<OtpInput length={4} testID="otp" defaultValue="12" error {...styles} />);
    expect(borders(4)).toEqual(['orange', 'orange', 'orange', 'orange']);

    await fireEvent(getInput(), 'blur');
    await rerender(<OtpInput length={4} testID="otp" defaultValue="12" {...styles} />);
    expect(borders(4)).toEqual(['black', 'black', 'grey', 'grey']);
  });

  test('without cell styles the built-in look marks the focused cell and the error', async () => {
    const { rerender } = await render(<OtpInput length={2} testID="otp" defaultValue="1" />);
    await fireEvent(getInput(), 'focus');
    expect(borders(2)).toEqual(['#8E8E93', '#007AFF']);

    await rerender(<OtpInput length={2} testID="otp" defaultValue="1" error />);
    expect(borders(2)).toEqual(['#FF3B30', '#FF3B30']);
  });

  test('disabled: not editable, reported to screen readers, focus() does nothing', async () => {
    const ref = createRef<OtpInputRef>();
    await render(<OtpInput ref={ref} length={4} testID="otp" disabled />);

    await userEvent.setup().type(getInput(), '12');
    ref.current?.focus();

    expect(getInput().props.editable).toBe(false);
    expect(getInput()).toBeDisabled();
    expect(getInput().props.value).toBe('');
    expect(mockedInput.focus).not.toHaveBeenCalled();
    expect(flatStyle(getCell(0)).opacity).toBe(0.5);
  });

  test.each([
    [true, '•'],
    ['*', '*'],
  ])(
    'mask=%j hides the characters in cells and in the accessibility value (#244 #23 #66)',
    async (mask, glyph) => {
      const ref = createRef<OtpInputRef>();
      await render(<OtpInput ref={ref} length={4} testID="otp" mask={mask} />);

      await fireEvent.changeText(getInput(), '12');

      expect(cellTexts(4)).toEqual([glyph, glyph, '', '']);
      expect(ref.current?.getValue()).toBe('12');
      expect(getInput().props.value).toBe('12');
      expect(getInput().props.accessibilityValue).toEqual({ text: '2 of 4 entered' });
    },
  );

  test("mask='' does not mask (W:#20)", async () => {
    await render(<OtpInput length={4} testID="otp" mask="" defaultValue="12" />);

    expect(cellTexts(4)).toEqual(['1', '2', '', '']);
  });

  test.each([
    ['-', ['1', '-', '-', '-']],
    ['0000', ['1', '0', '0', '0']],
    ['HHMM', ['1', 'H', 'M', 'M']],
  ])('placeholder %j fills empty cells', async (placeholder, expected) => {
    await render(
      <OtpInput
        length={4}
        testID="otp"
        defaultValue="1"
        placeholder={placeholder}
        placeholderTextColor="silver"
        cellTextStyle={{ color: 'black' }}
      />,
    );

    expect(cellTexts(4)).toEqual(expected);
    const color = (index: number) => flatStyle(getCellText(index)).color;
    expect([color(0), color(1)]).toEqual(['black', 'silver']);
  });
});

describe('cell size (C:S3-8)', () => {
  test('default cells prefer 44 pt but shrink, so long codes fit narrow rows', async () => {
    await render(<OtpInput length={8} testID="otp" />);

    expect(flatStyle(getCell(0))).toMatchObject({ width: 44, flexShrink: 1, minHeight: 52 });
    expect(flatStyle(getCell(0))).not.toHaveProperty('minWidth');
  });

  test('a width or flex in cellStyle wins', async () => {
    await render(<OtpInput length={4} testID="otp" cellStyle={{ width: 60, flex: 1 }} />);

    expect(flatStyle(getCell(0))).toMatchObject({ width: 60, flex: 1 });
  });
});

describe('custom rendering (#315)', () => {
  test('groups get one separator each; renderSeparator receives the group before it', async () => {
    const renderSeparator = mock((group: number) => <Text testID={`sep-${group}`}>-</Text>);
    await render(
      <OtpInput length={6} testID="otp" groups={[2, 2, 2]} renderSeparator={renderSeparator} />,
    );

    const order = hostChildren(screen.root!).map((child) => child.props.testID ?? 'separator');
    expect(order).toEqual([
      'otp-cell-0',
      'otp-cell-1',
      'separator',
      'otp-cell-2',
      'otp-cell-3',
      'separator',
      'otp-cell-4',
      'otp-cell-5',
      'otp',
    ]);
    expect(renderSeparator.mock.calls).toEqual([[0], [1]]);
    expect(screen.getByTestId('sep-1', { includeHiddenElements: true })).not.toBeVisible();
  });

  test('cellProps cannot expose cells to screen readers or touches (C:S3-6)', async () => {
    spyOn(console, 'warn').mockImplementation(() => {});
    // `aria-hidden` would win over `accessibilityElementsHidden` in React Native's View on iOS.
    const cellProps = {
      nativeID: 'cell',
      'aria-hidden': false,
      accessible: true,
      accessibilityElementsHidden: false,
      importantForAccessibility: 'yes',
      pointerEvents: 'auto',
    } as unknown as OtpCellProps;
    await render(<OtpInput length={2} testID="otp" cellProps={cellProps} />);

    expect(getCell(0).props).toMatchObject({
      nativeID: 'cell',
      pointerEvents: 'none',
      accessibilityElementsHidden: true,
      importantForAccessibility: 'no-hide-descendants',
    });
    expect(getCell(0).props).not.toHaveProperty('aria-hidden');
    expect(getCell(0).props).not.toHaveProperty('accessible');
  });

  test('renderCell receives primitive state; only cells whose state changed re-render', async () => {
    const renders: OtpInputCellState[] = [];
    const renderCell = (state: OtpInputCellState) => {
      renders.push(state);
      return <Text>{state.displayChar}</Text>;
    };
    await render(
      <OtpInput length={4} testID="otp" renderCell={renderCell} cellProps={{ nativeID: 'cell' }} />,
    );
    await fireEvent(getInput(), 'focus');
    await fireEvent.changeText(getInput(), '12');

    const latest = new Map(renders.map((state) => [state.index, state]));
    expect([...latest.values()]).toEqual([
      expect.objectContaining({ index: 0, char: '1', isFilled: true, isActive: false }),
      expect.objectContaining({ index: 1, char: '2', isFilled: true, isActive: false }),
      expect.objectContaining({ index: 2, char: '', isFilled: false, isActive: true }),
      expect.objectContaining({ index: 3, char: '', isActive: false, groupIndex: 0 }),
    ]);
    renders.length = 0;
    await fireEvent.changeText(getInput(), '123');

    expect(renders.map((state) => state.index)).toEqual([2, 3]);
    expect(getCell(0).props).toMatchObject({ nativeID: 'cell', pointerEvents: 'none' });
    expect(flatStyle(getCell(0))).toEqual({});
  });
});

describe('direction (G8)', () => {
  eachRow([
    [undefined, false, 'ltr'],
    ['ltr', true, 'ltr'],
    ['rtl', false, 'rtl'],
    ['auto', true, 'rtl'],
    ['auto', false, 'ltr'],
  ] as const)(
    'direction=%s with isRTL=%s lays the row out %s; the value stays in logical order (#322 #69)',
    async (direction, isRTL, expected) => {
      setAppRtl(isRTL);
      const onChange = mock();
      await render(<OtpInput length={4} testID="otp" direction={direction} onChange={onChange} />);

      await fireEvent.changeText(getInput(), '12');

      expect(flatStyle(screen.root!).direction).toBe(expected);
      expect(cellTexts(4)).toEqual(['1', '2', '', '']);
      expect(onChange.mock.calls).toEqual([['12']]);
    },
  );
});
