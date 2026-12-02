import { fireEvent, render } from '@testing-library/react-native';
import { Text, useColorScheme } from 'react-native';
import OtpInputs, { OtpInput, type OtpInputCellState } from '../index';
import { flatStyle, getCell, getCellText, getInput } from './helpers';

// Explicit, so the scheme can be switched on every React Native version under test (the 0.76 Jest
// setup does not mock it). Anything but 'dark' (including `undefined`) means light.
jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({
  __esModule: true,
  default: jest.fn(() => 'light'),
}));

const scheme = jest.mocked(useColorScheme);

beforeEach(() => {
  scheme.mockReturnValue('light');
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('colour scheme (D:#1)', () => {
  test('default cell text is near-black in light mode and white in dark mode; the placeholder stays grey', async () => {
    // A new element each time, so React re-renders the input rather than bailing out.
    const tree = () => <OtpInput length={4} testID="otp" placeholder="-" defaultValue="1" />;
    const { rerender } = await render(tree());
    expect(flatStyle(getCellText(0)).color).toBe('#1C1C1E');

    scheme.mockReturnValue('dark');
    await rerender(tree());

    expect(flatStyle(getCellText(0)).color).toBe('#FFFFFF');
    expect(flatStyle(getCellText(1)).color).toBe('#8E8E93');
    expect(flatStyle(getCell(0)).borderColor).toBe('#8E8E93');
  });

  test('cellTextStyle and cellStyle win over the scheme colours', async () => {
    scheme.mockReturnValue('dark');
    await render(
      <OtpInput
        length={4}
        testID="otp"
        defaultValue="1"
        cellTextStyle={{ color: 'tomato' }}
        cellStyle={{ borderColor: 'navy' }}
      />,
    );

    expect(flatStyle(getCellText(0)).color).toBe('tomato');
    expect(flatStyle(getCell(0)).borderColor).toBe('navy');
  });

  test('legacy cells under v7 style props keep no built-in colour, as in v7 (C:S3-7)', async () => {
    scheme.mockReturnValue('dark');
    await render(<OtpInputs defaultValue="1" inputStyles={{ fontSize: 20 }} />);

    expect(flatStyle(getCellText(0, 'otpInput'))).toEqual({ fontSize: 20 });
  });

  test('a scheme change re-renders every cell once; typing still re-renders only changed cells', async () => {
    const renders: number[] = [];
    const renderCell = (state: OtpInputCellState) => {
      renders.push(state.index);
      return <Text>{state.displayChar}</Text>;
    };
    const tree = () => <OtpInput length={4} testID="otp" renderCell={renderCell} />;
    const { rerender } = await render(tree());
    await fireEvent(getInput(), 'focus');
    await fireEvent.changeText(getInput(), '12');

    renders.length = 0;
    scheme.mockReturnValue('dark');
    await rerender(tree());
    expect(renders).toEqual([0, 1, 2, 3]);

    renders.length = 0;
    await fireEvent.changeText(getInput(), '123');
    expect(renders).toEqual([2, 3]);
  });
});

test('cell text shrinks to fit its cell at large text sizes instead of clipping (D:#4)', async () => {
  await render(<OtpInput length={10} testID="otp" defaultValue="1" />);

  expect(getCellText(0).props).toMatchObject({
    numberOfLines: 1,
    adjustsFontSizeToFit: true,
    minimumFontScale: 0.5,
    maxFontSizeMultiplier: 2,
  });
  expect(flatStyle(getCell(0)).paddingHorizontal).toBe(4);
});
