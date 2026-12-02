import { expect, mock, test } from 'bun:test';
import { fireEvent, render, screen } from '@r5n/test-react-native/testing-library';
import { Pressable, Text, TextInput, View } from 'react-native';
import { type UseOtpInputOptions, useOtpInput } from '../index';
import { getInput, mockedInput } from './helpers';

/** A custom design built on the headless hook, with the input beside the cells. */
const CustomOtp = (options: UseOtpInputOptions) => {
  const otp = useOtpInput(options);
  return (
    <View style={otp.rowStyle}>
      <Pressable testID="cells" {...otp.pressableProps}>
        {otp.cells.map((cell) => (
          <Text key={cell.index} testID={`slot-${cell.index}`} {...otp.decorationProps}>
            {cell.isActive ? `[${cell.displayChar}]` : cell.displayChar}
          </Text>
        ))}
      </Pressable>
      <Text testID="state">
        {otp.snapshot.isComplete ? 'complete' : 'incomplete'}:{otp.getValue()}
      </Text>
      <TextInput {...otp.inputProps} />
    </View>
  );
};

test('useOtpInput drives a custom design with the same input behaviour (#315)', async () => {
  const onComplete = mock();
  await render(<CustomOtp length={4} testID="otp" groups={[2, 2]} onComplete={onComplete} />);

  await fireEvent.press(screen.getByTestId('cells'));
  await fireEvent(getInput(), 'focus');
  await fireEvent.changeText(getInput(), '12');
  const slots = [0, 1, 2, 3].map((index) =>
    screen.getByTestId(`slot-${index}`, { includeHiddenElements: true }),
  );

  expect(mockedInput.focus).toHaveBeenCalledTimes(1);
  expect(slots.map((slot) => slot.children.join(''))).toEqual(['1', '2', '[]', '']);
  expect(screen.getByTestId('state')).toHaveTextContent('incomplete:12');

  await fireEvent.changeText(getInput(), '1234');
  expect(screen.getByTestId('state')).toHaveTextContent('complete:1234');
  expect(onComplete.mock.calls).toEqual([['1234']]);
});

test('pressableProps follow disabled', async () => {
  await render(<CustomOtp length={4} testID="otp" disabled />);

  await fireEvent.press(screen.getByTestId('cells'));

  expect(mockedInput.focus).not.toHaveBeenCalled();
  expect(screen.getByTestId('cells').props.accessible).toBe(false);
});

test('decorationProps keep custom cells away from screen readers, so only the input is read (W:#15)', async () => {
  await render(<CustomOtp length={4} testID="otp" defaultValue="12" mask />);

  expect(screen.queryByTestId('slot-0')).toBeNull();
  expect(screen.queryByText('•')).toBeNull();
  expect(screen.getByTestId('slot-0', { includeHiddenElements: true }).props).toMatchObject({
    accessibilityElementsHidden: true,
    importantForAccessibility: 'no-hide-descendants',
  });
});
