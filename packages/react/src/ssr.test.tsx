// @vitest-environment node
import { renderToString } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { OtpInput } from './index';

afterEach(() => {
  vi.restoreAllMocks();
});

it('renders on a server without a DOM or warnings', () => {
  expect(typeof document).toBe('undefined');
  const error = vi.spyOn(console, 'error');
  const warn = vi.spyOn(console, 'warn');
  const html = renderToString(
    <OtpInput
      length={4}
      groups={[2, 2]}
      defaultValue="12"
      name="code"
      renderSeparator={() => '-'}
    />,
  );
  expect(error).not.toHaveBeenCalled();
  expect(warn).not.toHaveBeenCalled();
  // W:#3: codes read left to right by default, also on right-to-left pages. W:#24: no
  // unnamed group around the only focusable element.
  expect(html).toMatch(/^<div data-otp-root="" dir="ltr" style="position:relative">/);
  expect(html.match(/data-otp-slot=""/g)).toHaveLength(4);
  expect(html).toContain('data-index="0" data-filled="" data-first-in-group="" aria-hidden="true"');
  expect(html).toContain('<div data-otp-separator="" aria-hidden="true"');
  // Attributes that matter before hydration: SMS autofill, keyboard, form field.
  expect(html).toContain('autoComplete="one-time-code"');
  expect(html).toContain('inputMode="numeric"');
  expect(html).toContain('name="code"');
  // W:#23: the `value` attribute is what `form.reset()` restores.
  expect(html).toContain('value="12"');
  // W:#6: forced colours keep the native text and caret transparent.
  expect(html).toContain('forced-color-adjust:none');
});

it('renders no value attribute without a defaultValue', () => {
  const html = renderToString(<OtpInput length={4} />);
  expect(html).not.toContain('value=');
});
