import { act, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { hydrateRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { OtpInput, type OtpInputProps } from './index';

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.replaceChildren();
  cleanup();
  vi.restoreAllMocks();
});

const props: OtpInputProps = {
  length: 6,
  groups: [3, 3],
  defaultValue: '12',
  name: 'code',
  placeholder: '-',
  mask: true,
  renderSeparator: () => '–',
  renderCaret: () => <i />,
};

it('hydrates server markup without a mismatch and then works (scenario 33)', async () => {
  const container = document.createElement('div');
  document.body.append(container);
  container.innerHTML = renderToString(<OtpInput {...props} />);
  const serverSlots = [...container.querySelectorAll('[data-otp-slot]')];
  const serverInput = container.querySelector('input');
  const onRecoverableError = vi.fn();
  const error = vi.spyOn(console, 'error');
  const onChange = vi.fn<(value: string) => void>();

  await act(async () => {
    root = hydrateRoot(
      container,
      <StrictMode>
        <OtpInput {...props} onChange={onChange} />
      </StrictMode>,
      { onRecoverableError },
    );
  });

  expect(onRecoverableError).not.toHaveBeenCalled();
  expect(error).not.toHaveBeenCalled();
  // A mismatch would make React discard the server nodes and render new ones.
  expect([...container.querySelectorAll('[data-otp-slot]')]).toEqual(serverSlots);
  expect(container.querySelector('input')).toBe(serverInput);
  const input = serverInput!;
  expect(input.value).toBe('12');
  expect(onChange).not.toHaveBeenCalled();
  const user = userEvent.setup();
  await user.click(input);
  await user.keyboard('3');
  expect(onChange).toHaveBeenCalledWith('123');
  expect(container.querySelectorAll('[data-filled]')).toHaveLength(3);
});

/** What a strict `style-src` policy does to server markup: no inline style is applied. */
const blockInlineStyles = (container: HTMLElement): void => {
  for (const element of container.querySelectorAll('[style]')) element.removeAttribute('style');
};

it('re-applies the functional styles that a strict CSP blocked in server markup (W:#5)', async () => {
  const container = document.createElement('div');
  document.body.append(container);
  container.innerHTML = renderToString(<OtpInput {...props} />);
  blockInlineStyles(container);
  const input = container.querySelector('input')!;
  expect(input.style.position).toBe('');
  // React reports the attribute difference and, as documented, does not patch it. React 19 says
  // "attributes ... didn't match"; React 18 says "Prop `style` did not match".
  const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const onRecoverableError = vi.fn();

  await act(async () => {
    root = hydrateRoot(container, <OtpInput {...props} />, { onRecoverableError });
  });

  expect(onRecoverableError).not.toHaveBeenCalled();
  expect(
    error.mock.calls.every(([message]) => /attributes|did not match/.test(String(message))),
  ).toBe(true);
  expect(container.querySelector('input')).toBe(input);
  expect(input.style.position).toBe('absolute');
  expect(input.style.color).toBe('transparent');
  expect(input.style.getPropertyValue('forced-color-adjust')).toBe('none');
  expect(container.querySelector<HTMLElement>('[data-otp-root]')!.style.position).toBe('relative');
  const passive = container.querySelectorAll<HTMLElement>('[data-otp-slot], [data-otp-separator]');
  expect(passive).toHaveLength(7);
  expect([...passive].every((element) => element.style.pointerEvents === 'none')).toBe(true);
});

it('drops the default aria-label after hydration when a label names the input (W:#1)', async () => {
  const container = document.createElement('div');
  document.body.append(container);
  const page = (
    <>
      <label htmlFor="otp">Kod weryfikacyjny</label>
      <OtpInput {...props} id="otp" />
    </>
  );
  container.innerHTML = renderToString(page);
  const input = container.querySelector('input')!;
  // The server cannot see the label yet.
  expect(input.getAttribute('aria-label')).toBe('One-time code, 6 digits');
  const onRecoverableError = vi.fn();
  const error = vi.spyOn(console, 'error');

  await act(async () => {
    root = hydrateRoot(container, <StrictMode>{page}</StrictMode>, { onRecoverableError });
  });

  expect(onRecoverableError).not.toHaveBeenCalled();
  expect(error).not.toHaveBeenCalled();
  expect(container.querySelector('input')).toBe(input);
  expect(input.hasAttribute('aria-label')).toBe(false);
  expect(input.labels?.[0]?.textContent).toBe('Kod weryfikacyjny');
});

it('keeps what the user typed or autofilled before hydration (W:#4)', async () => {
  const container = document.createElement('div');
  document.body.append(container);
  container.innerHTML = renderToString(<OtpInput {...props} />);
  const input = container.querySelector('input')!;
  // Typed into the server-rendered field while the scripts were loading.
  input.value = '1234';
  const onChange = vi.fn<(value: string) => void>();
  const onRecoverableError = vi.fn();

  await act(async () => {
    root = hydrateRoot(
      container,
      <StrictMode>
        <OtpInput {...props} onChange={onChange} />
      </StrictMode>,
      { onRecoverableError },
    );
  });

  expect(onRecoverableError).not.toHaveBeenCalled();
  expect(container.querySelector('input')).toBe(input);
  expect(input.value).toBe('1234');
  // A real edit: reported once, also across the StrictMode re-attach.
  expect(onChange).toHaveBeenCalledExactlyOnceWith('1234');
  expect(container.querySelectorAll('[data-filled]')).toHaveLength(4);
});
