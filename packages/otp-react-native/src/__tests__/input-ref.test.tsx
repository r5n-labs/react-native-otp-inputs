import { fireEvent, render } from '@testing-library/react-native';
import { Activity, createRef, StrictMode } from 'react';
import { TextInput } from 'react-native';
import OtpInputs, {
  OtpInput,
  type OtpInputRef,
  type OtpInputsRef,
  type UseOtpInputResult,
  useOtpInput,
} from '../index';
import { getInput, mockedInput } from './helpers';

/** Whether `value` is an instance of the (mocked) native `TextInput`. */
const isNativeInput = (value: object | null | undefined): boolean =>
  value !== null && value !== undefined && Object.prototype.isPrototypeOf.call(mockedInput, value);

/** A headless input that hands the hook's result of every render to `onRender`. */
const Headless = ({ onRender }: { onRender: (otp: UseOtpInputResult) => void }) => {
  const otp = useOtpInput({ length: 4 });
  onRender(otp);
  return <TextInput {...otp.inputProps} testID="otp" />;
};

describe('OtpInputRef.input (W:#22)', () => {
  test('is the native TextInput while mounted and null after unmount', async () => {
    const ref = createRef<OtpInputRef>();
    const { unmount } = await render(<OtpInput ref={ref} length={4} testID="otp" />);
    const handle = ref.current;

    expect(isNativeInput(handle?.input)).toBe(true);
    await unmount();
    expect(handle?.input).toBeNull();
  });

  test('the headless hook exposes the same instance as inputProps.ref, and null before mount', async () => {
    const seen: UseOtpInputResult['input'][] = [];
    let result: UseOtpInputResult | undefined;
    await render(
      <Headless
        onRender={(otp) => {
          seen.push(otp.input);
          result = otp;
        }}
      />,
    );

    expect(seen[0]).toBeNull();
    expect(isNativeInput(result?.input)).toBe(true);
    expect(result?.input).toBe(result?.inputProps.ref.current);
  });

  test('stays valid when StrictMode re-runs the effects', async () => {
    const ref = createRef<OtpInputRef>();
    await render(
      <StrictMode>
        <OtpInput ref={ref} length={4} testID="otp" />
      </StrictMode>,
    );

    expect(isNativeInput(ref.current?.input)).toBe(true);
  });

  // `<Activity>` is stable from React 19.2; the React 18.3 floor has none.
  const withActivity = typeof Activity === 'undefined' ? test.skip : test;
  withActivity('is the same instance again after an <Activity> is hidden and shown', async () => {
    const ref = createRef<OtpInputRef>();
    const tree = (mode: 'visible' | 'hidden') => (
      <Activity mode={mode}>
        <OtpInput ref={ref} length={4} testID="otp" />
      </Activity>
    );
    const { rerender } = await render(tree('visible'));
    const before = ref.current?.input;

    await rerender(tree('hidden'));
    await rerender(tree('visible'));

    expect(isNativeInput(before)).toBe(true);
    expect(ref.current?.input).toBe(before);
  });

  test('input.focus() focuses the native input, whose focus event focuses the controller', async () => {
    const ref = createRef<OtpInputRef>();
    await render(<OtpInput ref={ref} length={4} testID="otp" />);

    ref.current?.input?.focus();
    expect(mockedInput.focus).toHaveBeenCalledTimes(1);
    expect(ref.current?.isFocused()).toBe(false);

    // What React Native does after a native focus: the input's focus event.
    await fireEvent(getInput(), 'focus');
    expect(ref.current?.isFocused()).toBe(true);
  });

  test('the v7 default export keeps its ref contract: no input', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    const ref = createRef<OtpInputsRef>();
    await render(<OtpInputs ref={ref} />);

    expect(Object.keys(ref.current ?? {}).sort()).toEqual(['focus', 'reset']);
    expect(ref.current).not.toHaveProperty('input');
  });
});
