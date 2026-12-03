import { describe, expect, type Mock, spyOn, test } from 'bun:test';
import { render } from '@r5n/test-react-native/testing-library';
import { warnOnce } from '../dev';
import OtpInputs, { type OtpCellProps, OtpInput, type OtpTextInputProps } from '../index';
import { setDev } from './helpers';

// Development warnings are remembered for the lifetime of the module, so they are checked in this
// file (its own module registry under `bun test --isolate`) in one sequence, and each test uses keys
// no earlier test used.
test('legacy wrapper warnings are printed once per process (G9)', async () => {
  const warn = spyOn(console, 'warn').mockImplementation(() => {});
  const messages = () => warn.mock.calls.map(([message]) => String(message));

  await render(<OtpInputs />);
  await render(<OtpInputs />);
  expect(messages()).toEqual([
    expect.stringMatching(/^react-native-otp-inputs: the default export .* is deprecated/),
  ]);

  warn.mockClear();
  await render(<OtpInputs maxLength={1} selectTextOnFocus />);
  await render(<OtpInputs maxLength={1} selectTextOnFocus />);
  await render(<OtpInputs caretHidden />);
  expect(messages()).toEqual([
    'react-native-otp-inputs: ignored v7 props (no effect in v8): selectTextOnFocus, maxLength.',
    'react-native-otp-inputs: ignored v7 props (no effect in v8): caretHidden.',
  ]);

  warn.mockClear();
  await render(<OtpInputs autofillFromClipboard clipboard={{ getString: async () => '' }} />);
  await render(<OtpInputs />);
  expect(warn).not.toHaveBeenCalled();
  await render(<OtpInputs autofillFromClipboard />);
  await render(<OtpInputs autofillListenerIntervalMS={1000} />);
  expect(messages()).toEqual([
    expect.stringMatching(
      /^react-native-otp-inputs: autofillFromClipboard needs a clipboard provider/,
    ),
  ]);
});

test('no warnings in production builds', async () => {
  const warn = spyOn(console, 'warn').mockImplementation(() => {});
  setDev(false);

  await render(<OtpInputs contextMenuHidden />);
  expect(warn).not.toHaveBeenCalled();

  setDev(true);
  await render(<OtpInputs contextMenuHidden />);
  expect(warn).toHaveBeenCalledWith(
    'react-native-otp-inputs: ignored v7 props (no effect in v8): contextMenuHidden.',
  );
});

test('warnOnce itself prints nothing outside development, even when a caller forgets the guard', () => {
  const warn = spyOn(console, 'warn').mockImplementation(() => {});
  setDev(false);

  warnOnce('production-key', 'not printed');
  expect(warn).not.toHaveBeenCalled();

  setDev(true);
  warnOnce('production-key', 'printed once');
  warnOnce('production-key', 'printed once');
  expect(warn.mock.calls).toEqual([['react-native-otp-inputs: printed once']]);
});

describe('OtpInput development warnings', () => {
  const messages = (warn: Mock<(...args: unknown[]) => void>): string[] =>
    warn.mock.calls.map(([message]) => String(message));

  test('`value` without `onChange` warns once; disabled does not (W:#21)', async () => {
    const warn = spyOn(console, 'warn').mockImplementation(() => {});

    await render(<OtpInput length={4} value="" disabled />);
    await render(<OtpInput length={4} value="" onChange={() => {}} />);
    expect(warn).not.toHaveBeenCalled();

    await render(<OtpInput length={4} value="" />);
    await render(<OtpInput length={4} value="1" />);
    expect(messages(warn)).toEqual([
      expect.stringMatching(/^react-native-otp-inputs: `value` was passed without `onChange`/),
    ]);
  });

  test('switching between controlled and uncontrolled warns once (W:#21)', async () => {
    const warn = spyOn(console, 'warn').mockImplementation(() => {});
    const onChange = () => {};
    const { rerender } = await render(<OtpInput length={4} onChange={onChange} />);

    await rerender(<OtpInput length={4} onChange={onChange} value="12" />);
    await rerender(<OtpInput length={4} onChange={onChange} />);

    expect(messages(warn)).toEqual([
      'react-native-otp-inputs: an input switched from uncontrolled to controlled. Keep `value` ' +
        'either always defined or always undefined for the lifetime of the input (W:#21).',
    ]);
  });

  test('managed textInputProps and cellProps are named once per distinct list (C:S3-6)', async () => {
    const warn = spyOn(console, 'warn').mockImplementation(() => {});
    const textInputProps = { caretHidden: true, maxLength: 4 } as unknown as OtpTextInputProps;
    const cellProps = { 'aria-hidden': false } as unknown as OtpCellProps;

    await render(<OtpInput length={4} textInputProps={textInputProps} cellProps={cellProps} />);
    await render(<OtpInput length={4} textInputProps={textInputProps} cellProps={cellProps} />);

    expect(messages(warn)).toEqual([
      'react-native-otp-inputs: textInputProps.maxLength, textInputProps.caretHidden ignored: the ' +
        'component manages these props, or they break paste, autofill or screen readers on the ' +
        'hidden input (C:S3-6).',
      'react-native-otp-inputs: cellProps.aria-hidden ignored: cells must stay hidden from touches ' +
        'and screen readers (C:S3-6).',
    ]);
  });
});
