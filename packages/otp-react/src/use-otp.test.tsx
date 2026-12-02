import { afterEach, beforeAll, describe, expect, it, mock, spyOn } from 'bun:test';
import { createOtpController } from '@r5n/otp-core';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import * as React from 'react';
import { type ReactNode, StrictMode } from 'react';
import { OtpInput, type UseOtpOptions, type UseOtpResult, useOtp } from './index';
import { restoreStyle } from './styles';
import { focusAtEnd } from './use-otp';

// Cleanup is explicit: components unmount before the spies are restored, whether or not Testing
// Library has registered its own `afterEach`.
afterEach(() => {
  cleanup();
  mock.restore();
});

// React registers its document-level listeners once per document, on the first root: do that
// before any test counts listeners.
beforeAll(() => {
  render(<div />);
  cleanup();
});

/** Headless markup built only from what `useOtp` returns. */
function Custom({
  onResult,
  readOnly,
  ...options
}: UseOtpOptions & { onResult: (result: UseOtpResult) => void; readOnly?: boolean }) {
  const otp = useOtp(options);
  onResult(otp);
  return (
    <div {...otp.rootProps} data-testid="root" className="flex gap-2">
      {otp.slots.map((slot) => (
        <span key={slot.index} data-testid="cell" aria-hidden="true" data-on={slot.isActive}>
          {slot.char}
        </span>
      ))}
      <input {...otp.inputProps} aria-label="Code" readOnly={readOnly} />
    </div>
  );
}

/** An input without the root props: nothing contains it. */
function Rootless() {
  const otp = useOtp({ length: 4, direction: 'rtl' });
  return <input {...otp.inputProps} aria-label="Code" />;
}

/** A root without an input. */
function Inputless() {
  const otp = useOtp({ length: 4 });
  return <div {...otp.rootProps} data-testid="root" />;
}

const renderCustom = (options: Partial<UseOtpOptions> & { readOnly?: boolean } = {}) => {
  const results: UseOtpResult[] = [];
  const onChange = mock<(value: string) => void>();
  const props = { length: 4, onChange, onResult: (otp: UseOtpResult) => results.push(otp) };
  const view = render(<Custom {...props} {...options} />);
  const latest = (): UseOtpResult => results.at(-1)!;
  return {
    ...view,
    rerenderWith: (next: Partial<UseOtpOptions>) => view.rerender(<Custom {...props} {...next} />),
    input: screen.getByLabelText<HTMLInputElement>('Code'),
    cells: () => screen.getAllByTestId('cell').map((cell) => cell.textContent),
    latest,
    results,
    onChange,
    user: userEvent.setup(),
  };
};

/**
 * The prototype that defines `addEventListener` for DOM nodes. happy-dom's global `EventTarget`
 * is a per-window subclass that nodes do not inherit from.
 */
const listenerOwner = (): EventTarget => {
  let prototype: object | null = Object.getPrototypeOf(document);
  while (prototype && !Object.hasOwn(prototype, 'addEventListener')) {
    prototype = Object.getPrototypeOf(prototype);
  }
  return prototype as EventTarget;
};

/** Records listeners added to and removed from `targets` while it is installed. */
const trackListeners = (targets: () => EventTarget[]) => {
  const owner = listenerOwner();
  expect(document.createElement('input')).toBeInstanceOf(owner.constructor);
  const add = spyOn(owner, 'addEventListener');
  const remove = spyOn(owner, 'removeEventListener');
  return (): string[] => {
    const watched = targets();
    const live: { target: EventTarget; type: string; listener: unknown }[] = [];
    add.mock.calls.forEach(([type, listener], index) => {
      const target = add.mock.contexts[index] as EventTarget;
      if (watched.includes(target)) live.push({ target, type, listener });
    });
    remove.mock.calls.forEach(([type, listener], index) => {
      const target = remove.mock.contexts[index];
      const found = live.findIndex(
        (entry) => entry.target === target && entry.type === type && entry.listener === listener,
      );
      if (found >= 0) live.splice(found, 1);
    });
    return live
      .map(({ target, type }) => `${target === document ? 'document' : 'input'}:${type}`)
      .sort();
  };
};

describe('useOtp (headless)', () => {
  it('drives custom markup through rootProps, inputProps and slots', async () => {
    const { input, user, cells, latest, onChange } = renderCustom({ defaultValue: '1' });
    const root = screen.getByTestId('root');
    expect(root.hasAttribute('role')).toBe(false);
    expect(root.getAttribute('dir')).toBe('ltr');
    expect(root.hasAttribute('data-otp-root')).toBe(true);
    expect(root.className).toBe('flex gap-2');
    expect(input.type).toBe('text');
    expect(input.getAttribute('autocomplete')).toBe('one-time-code');
    expect(input.getAttribute('inputmode')).toBe('numeric');
    expect(input.hasAttribute('data-otp-input')).toBe(true);
    expect(latest().inputRef.current).toBe(input);
    expect(cells()).toEqual(['1', '', '', '']);
    await user.click(input);
    await user.keyboard('234');
    expect(cells()).toEqual(['1', '2', '3', '4']);
    expect(latest().snapshot.isComplete).toBe(true);
    expect(latest().slots).toBe(latest().snapshot.slots);
    expect(root.hasAttribute('data-complete')).toBe(true);
    expect(onChange).toHaveBeenCalledTimes(3);
  });

  it('keeps one controller across renders and new callback identities', async () => {
    const { user, input, latest, results, rerenderWith } = renderCustom();
    const first = latest().controller;
    const onChange = mock<(value: string) => void>();
    rerenderWith({ onChange });
    await user.click(input);
    await user.keyboard('1');
    expect(onChange).toHaveBeenCalledWith('1');
    expect(new Set(results.map((result) => result.controller))).toEqual(new Set([first]));
  });

  it('exposes the controller for programmatic changes', () => {
    const { cells, latest, onChange } = renderCustom();
    act(() => latest().controller.setValue('12'));
    expect(cells()).toEqual(['1', '2', '', '']);
    expect(onChange).toHaveBeenCalledWith('12');
  });

  it('focuses the input when a cell is pressed', () => {
    const { input, latest } = renderCustom({ defaultValue: '12' });
    fireEvent.mouseDown(screen.getAllByTestId('cell')[0]!);
    expect(document.activeElement).toBe(input);
    expect(latest().snapshot.selection).toEqual({ start: 2, end: 2 });
  });

  it('derives inputMode from the charset and re-binds when the attributes change', async () => {
    const { input, user, rerenderWith, onChange } = renderCustom({ charset: 'alphanumeric' });
    expect(input.getAttribute('inputmode')).toBe('text');
    rerenderWith({ charset: 'alphanumeric', autoComplete: 'off', onChange });
    expect(input.getAttribute('autocomplete')).toBe('off');
    await user.click(input);
    await user.keyboard('a');
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('ignores paste into an input that custom markup made read-only (W:#25: no facade)', async () => {
    const { input, user, onChange } = renderCustom({ readOnly: true });
    await user.click(input);
    await user.paste('1234');
    expect(input.value).toBe('');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('binds an input rendered without the root props (W:#5)', async () => {
    render(<Rootless />);
    const input = screen.getByLabelText<HTMLInputElement>('Code');
    expect(input.style.position).toBe('absolute');
    const user = userEvent.setup();
    await user.click(input);
    await user.keyboard('12');
    expect(input.value).toBe('12');
  });

  it('returns the direction as the root dir (W:#3)', () => {
    const { latest, rerenderWith } = renderCustom();
    expect(latest().rootProps.dir).toBe('ltr');
    rerenderWith({ direction: 'rtl' });
    expect(latest().rootProps.dir).toBe('rtl');
    rerenderWith({ direction: 'auto' });
    expect(latest().rootProps.dir).toBeUndefined();
    expect(screen.getByTestId('root').hasAttribute('dir')).toBe(false);
  });

  it('binds nothing while no input is rendered', () => {
    render(<Inputless />);
    expect(fireEvent.mouseDown(screen.getByTestId('root'))).toBe(true);
  });
});

describe('focusAtEnd', () => {
  it('puts the native caret after the last character without waiting for the select event', () => {
    // No binder is attached, so nothing but `focusAtEnd` itself can move the native caret.
    const input = document.createElement('input');
    document.body.append(input);
    input.value = '12';
    input.setSelectionRange(0, 0);
    focusAtEnd(input, createOtpController({ length: 4, defaultValue: '12' }));
    expect(document.activeElement).toBe(input);
    expect([input.selectionStart, input.selectionEnd]).toEqual([2, 2]);
    input.remove();
  });
});

describe('restoreStyle', () => {
  it('writes functional styles only to an element without inline declarations (W:#5)', () => {
    const bare = document.createElement('div');
    restoreStyle(bare, { position: 'relative' });
    expect(bare.style.position).toBe('relative');
    // A single declaration was put there by React or the consumer: leave the element alone.
    const styled = document.createElement('div');
    styled.style.color = 'red';
    restoreStyle(styled, { position: 'relative' });
    expect(styled.style.position).toBe('');
  });
});

describe('lifecycle', () => {
  /** Listener entries on the document and the input right after mounting `node`. */
  const listenersAfterMount = (node: ReactNode): string[] => {
    const live = trackListeners(() => [document, ...document.querySelectorAll('input')]);
    render(node);
    const entries = live();
    cleanup();
    mock.restore();
    return entries;
  };

  it('survives StrictMode double effects with a live controller and one set of listeners (#320)', async () => {
    const custom = <Custom length={4} onResult={() => {}} />;
    const reference = listenersAfterMount(custom);
    expect(reference).toEqual(
      expect.arrayContaining(['document:selectionchange', 'input:input', 'input:paste']),
    );
    expect(listenersAfterMount(<StrictMode>{custom}</StrictMode>)).toEqual(reference);

    const results: UseOtpResult[] = [];
    const onChange = mock<(value: string) => void>();
    render(
      <StrictMode>
        <Custom length={4} onChange={onChange} onResult={(otp) => results.push(otp)} />
      </StrictMode>,
    );
    const user = userEvent.setup();
    const input = screen.getByLabelText<HTMLInputElement>('Code');
    await user.click(input);
    await user.keyboard('12');
    expect(input.value).toBe('12');
    expect(onChange.mock.calls).toEqual([['1'], ['12']]);
    const controller = results.at(-1)!.controller;
    act(() => controller.setValue('1234'));
    expect(input.value).toBe('1234');
    expect(onChange).toHaveBeenLastCalledWith('1234');
  });

  // `<Activity>` exists from React 19.2; the React 19.0 floor run (scripts/compat-react.ts) skips it.
  // It is read from the namespace because Bun rejects a named import of an export that is missing.
  const { Activity } = React;
  const withActivity = typeof Activity === 'undefined' ? it.skip : it;

  withActivity(
    'keeps the value and stays usable when <Activity> hides and shows it again',
    async () => {
      const onChange = mock<(value: string) => void>();
      const view = (mode: 'visible' | 'hidden'): ReactNode => (
        <Activity mode={mode}>
          <OtpInput length={4} defaultValue="12" onChange={onChange} />
        </Activity>
      );
      const { container, rerender } = render(view('visible'));
      const input = container.querySelector('input')!;
      rerender(view('hidden'));
      rerender(view('visible'));
      expect(container.querySelector('input')).toBe(input);
      expect(input.value).toBe('12');
      const user = userEvent.setup();
      await user.click(input);
      await user.keyboard('3');
      expect(input.value).toBe('123');
      expect(onChange.mock.calls).toEqual([['123']]);
    },
  );

  withActivity(
    'revives with the latest props, not the first ones, when <Activity> shows it again',
    async () => {
      const view = (mode: 'visible' | 'hidden', length: number): ReactNode => (
        <Activity mode={mode}>
          <OtpInput length={length} />
        </Activity>
      );
      const { container, rerender } = render(view('visible', 4));
      const input = container.querySelector('input')!;
      rerender(view('visible', 6));
      const user = userEvent.setup();
      await user.click(input);
      await user.keyboard('123456');
      expect(input.value).toBe('123456');
      rerender(view('hidden', 6));
      rerender(view('visible', 6));
      expect(input.value).toBe('123456');
      expect(container.querySelectorAll('[data-otp-slot]')).toHaveLength(6);
    },
  );

  it('removes every listener and delivers nothing after unmount (#269 #259, scenario 28)', () => {
    let input: HTMLInputElement | null = null;
    const live = trackListeners(() => (input ? [document, input] : [document]));
    const { unmount, latest, onChange, input: rendered } = renderCustom();
    input = rendered;
    expect(live()).toContain('document:selectionchange');
    expect(live()).toContain('input:paste');
    const { controller } = latest();
    unmount();
    // React's own non-delegated `invalid` listener stays on the detached element.
    expect(live().filter((entry) => entry !== 'input:invalid')).toEqual([]);
    rendered.value = '12';
    rendered.dispatchEvent(new InputEvent('input'));
    controller.setValue('34');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('drops a pending onComplete when onChange unmounts the input', () => {
    const onComplete = mock<(value: string) => void>();
    const { input, unmount } = renderCustom({
      onChange: () => unmount(),
      onComplete,
    });
    fireEvent.input(input, { target: { value: '1234' } });
    expect(onComplete).not.toHaveBeenCalled();
  });
});
