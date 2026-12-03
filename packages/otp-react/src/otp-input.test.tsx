import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';
import { inspect } from 'node:util';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef, StrictMode, useState } from 'react';
import { OtpInput, type OtpInputProps, type OtpInputRef } from './index';

// Cleanup is explicit: components unmount before the spies are restored, whether or not Testing
// Library has registered its own `afterEach`.
afterEach(() => {
  cleanup();
  mock.restore();
});

const query = (container: HTMLElement) => {
  const slots = (): HTMLElement[] => [
    ...container.querySelectorAll<HTMLElement>('[data-otp-slot]'),
  ];
  return {
    root: container.querySelector<HTMLElement>('[data-otp-root]')!,
    input: container.querySelector('input')!,
    slots,
    chars: () => slots().map((slot) => slot.textContent),
    active: () =>
      slots().flatMap((slot, index) => (slot.hasAttribute('data-active') ? [index] : [])),
  };
};

const setup = (props: Partial<OtpInputProps> = {}) => {
  const onChange = mock<(value: string) => void>();
  const onComplete = mock<(value: string) => void>();
  const ref = createRef<OtpInputRef>();
  const user = userEvent.setup();
  const view = render(
    <OtpInput ref={ref} length={6} onChange={onChange} onComplete={onComplete} {...props} />,
  );
  return { ...view, ...query(view.container), ref, user, onChange, onComplete };
};

/** Parent that echoes every change back through `value`. */
function Controlled({
  initial = '',
  onChange,
  ...props
}: Partial<OtpInputProps> & { initial?: string }) {
  const [value, setValue] = useState(initial);
  return (
    <OtpInput
      length={6}
      {...props}
      value={value}
      onChange={(next) => {
        onChange?.(next);
        setValue(next);
      }}
    />
  );
}

/** Parent that keeps at most two characters of every change. */
function Truncating() {
  const [value, setValue] = useState('');
  return <OtpInput length={4} value={value} onChange={(next) => setValue(next.slice(0, 2))} />;
}

/** Parent that upper-cases every change, and keeps its state while it does not accept. */
function Shouting({
  accepting,
  onComplete,
}: {
  accepting: boolean;
  onComplete: (value: string) => void;
}) {
  const [value, setValue] = useState('');
  return (
    <OtpInput
      length={6}
      charset="alphanumeric"
      value={value}
      onChange={(next) => {
        if (accepting) setValue(next.toUpperCase());
      }}
      onComplete={onComplete}
    />
  );
}

/** Verification screen that rejects every complete code: clears it and shows an error. */
function RejectingVerifier({
  onChange,
  onComplete,
}: {
  onChange: (value: string) => void;
  onComplete: (value: string) => void;
}) {
  const [code, setCode] = useState('');
  const [error, setError] = useState(false);
  return (
    <OtpInput
      length={4}
      value={code}
      error={error}
      onChange={(next) => {
        onChange(next);
        setCode(next);
        setError(false);
      }}
      onComplete={(next) => {
        onComplete(next);
        setCode('');
        setError(true);
      }}
    />
  );
}

/** A visible `<label htmlFor>` that can be removed without remounting the input. */
function Labelled({ label, ...props }: Partial<OtpInputProps> & { label: boolean }) {
  return (
    <>
      {label ? <label htmlFor="otp">Kod weryfikacyjny</label> : null}
      <OtpInput id="otp" length={6} {...props} />
    </>
  );
}

/** Controlled parent inside a form that drops every `9`, as a verifier that filters input. */
function FilteringForm({
  onComplete,
  onSubmit,
}: {
  onComplete: (value: string) => void;
  onSubmit: () => void;
}) {
  const [code, setCode] = useState('');
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <OtpInput
        length={4}
        value={code}
        onChange={(next) => setCode(next.replace(/9/g, ''))}
        onComplete={onComplete}
        autoSubmit
      />
    </form>
  );
}

/** Renders a form whose submissions are counted. */
const renderForm = (props: Partial<OtpInputProps>) => {
  const onSubmit = mock((event: { preventDefault(): void }) => event.preventDefault());
  const view = render(
    <form onSubmit={onSubmit}>
      <OtpInput length={4} name="code" {...props} />
    </form>,
  );
  const form = view.container.querySelector('form')!;
  return { ...view, form, input: form.querySelector('input')!, onSubmit, user: userEvent.setup() };
};

/** Browser autofill or an IME commit: the whole text is replaced without key events. */
const autofill = (input: HTMLInputElement, text: string): void => {
  fireEvent.input(input, { target: { value: text } });
};

describe('typing (#322 #265 #115)', () => {
  it('fills one slot per key, advances the active slot and fires onChange per change', async () => {
    const { input, user, chars, active, onChange, onComplete } = setup();
    await user.click(input);
    expect(active()).toEqual([0]);
    for (const [index, key] of ['1', '2', '3', '4', '5'].entries()) {
      await user.keyboard(key);
      expect(active()).toEqual([index + 1]);
    }
    await user.keyboard('6');
    expect(input.value).toBe('123456');
    expect(chars()).toEqual(['1', '2', '3', '4', '5', '6']);
    expect(active()).toEqual([5]);
    expect(onChange.mock.calls.map(([value]) => value)).toEqual([
      '1',
      '12',
      '123',
      '1234',
      '12345',
      '123456',
    ]);
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledWith('123456');
  });

  it('loses no keystroke when events arrive faster than renders (#115 #27 #134)', () => {
    const { input, chars, onChange } = setup();
    act(() => {
      for (const text of ['1', '12', '123', '1234', '12345', '123456']) {
        input.value = text;
        input.dispatchEvent(new InputEvent('input', { bubbles: true }));
      }
    });
    expect(chars()).toEqual(['1', '2', '3', '4', '5', '6']);
    expect(onChange).toHaveBeenCalledTimes(6);
  });

  it('ignores characters typed past the end of a full code', async () => {
    const { input, user, onChange } = setup({ defaultValue: '123456' });
    await user.click(input);
    await user.keyboard('7');
    expect(input.value).toBe('123456');
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('deleting (#297)', () => {
  it('removes one character per Backspace and moves the active slot back', async () => {
    const { input, user, chars, active, onChange } = setup({ defaultValue: '123' });
    await user.click(input);
    await user.keyboard('{Backspace}');
    expect(chars()).toEqual(['1', '2', '', '', '', '']);
    expect(active()).toEqual([2]);
    await user.keyboard('{Backspace}{Backspace}{Backspace}');
    expect(input.value).toBe('');
    expect(active()).toEqual([0]);
    expect(onChange.mock.calls.map(([value]) => value)).toEqual(['12', '1', '']);
  });

  it('shifts the tail left after Backspace in the middle, with a controlled echo and no loop', async () => {
    const onChange = mock<(value: string) => void>();
    const user = userEvent.setup();
    const { container } = render(<Controlled initial="123456" onChange={onChange} />);
    const { input, chars } = query(container);
    await user.click(input);
    input.setSelectionRange(2, 2);
    await user.keyboard('{Backspace}');
    expect(chars()).toEqual(['1', '3', '4', '5', '6', '']);
    expect(input.value).toBe('13456');
    expect(input.selectionStart).toBe(1);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('13456');
  });

  it('removes the character after the caret with Delete', async () => {
    const { input, user, onChange } = setup({ defaultValue: '1234' });
    await user.click(input);
    input.setSelectionRange(1, 1);
    await user.keyboard('{Delete}');
    expect(input.value).toBe('134');
    expect(onChange).toHaveBeenCalledWith('134');
  });
});

describe('replacing (#133 #249, G6)', () => {
  it('replaces the whole value after select-all', async () => {
    const { input, user, chars, onChange } = setup({ defaultValue: '123456' });
    await user.type(input, '9', { initialSelectionStart: 0, initialSelectionEnd: 6 });
    expect(chars()).toEqual(['9', '', '', '', '', '']);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('9');
  });

  it('replaces a selected slot and re-fires onComplete for the different complete code', async () => {
    const { input, user, onChange, onComplete } = setup({ defaultValue: '123456' });
    await user.type(input, '9', { initialSelectionStart: 2, initialSelectionEnd: 3 });
    expect(input.value).toBe('129456');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledWith('129456');
  });

  it('fires nothing when a selected slot is replaced by the same character', async () => {
    const { input, user, onChange, onComplete } = setup({ defaultValue: '123456' });
    await user.type(input, '3', { initialSelectionStart: 2, initialSelectionEnd: 3 });
    expect(input.value).toBe('123456');
    expect(onChange).not.toHaveBeenCalled();
    expect(onComplete).not.toHaveBeenCalled();
  });
});

describe('paste and autofill (#260 #302 #255 #268, G1 G2)', () => {
  it('fills every slot from a pasted code and fires each callback once', async () => {
    const { input, user, chars, onChange, onComplete } = setup();
    await user.click(input);
    await user.paste('123456');
    expect(chars()).toEqual(['1', '2', '3', '4', '5', '6']);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledWith('123456');
  });

  it.each(['Your code is 123-456.', 'G-123456', '123 456'])(
    'extracts the code from %j (#310 #276)',
    async (text) => {
      const { input, user, onComplete } = setup();
      await user.click(input);
      await user.paste(text);
      expect(input.value).toBe('123456');
      expect(onComplete).toHaveBeenCalledWith('123456');
    },
  );

  it('replaces a partial value with a pasted whole code, also from a middle slot (G2)', async () => {
    const { input, user, onChange } = setup({ defaultValue: '12' });
    await user.click(input);
    input.setSelectionRange(1, 1);
    await user.paste('654321');
    expect(input.value).toBe('654321');
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('inserts a partial paste at the caret', async () => {
    const { input, user, onComplete } = setup({ defaultValue: '12' });
    await user.click(input);
    await user.paste('34');
    expect(input.value).toBe('1234');
    expect(onComplete).not.toHaveBeenCalled();
  });

  it('applies an autofill input event with the whole code, never truncated', () => {
    const { input, chars, onChange, onComplete } = setup();
    expect(input.hasAttribute('maxlength')).toBe(false);
    autofill(input, '123456');
    expect(chars()).toEqual(['1', '2', '3', '4', '5', '6']);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('applies a value injected with only a change event (W:#12)', () => {
    const { input, chars, onChange } = setup({ length: 4 });
    input.value = '1234';
    fireEvent.change(input);
    expect(chars()).toEqual(['1', '2', '3', '4']);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('1234');
  });

  it('collapses a code that iOS inserted twice', () => {
    const { input, onComplete } = setup();
    autofill(input, '123456123456');
    expect(input.value).toBe('123456');
    expect(onComplete).toHaveBeenCalledWith('123456');
  });
});

describe('character filtering (#310, G7)', () => {
  it('never keeps a rejected character in the input', async () => {
    const { input, user, onChange } = setup({ defaultValue: '12' });
    await user.click(input);
    await user.keyboard('a*');
    expect(input.value).toBe('12');
    await user.paste('abcdef');
    expect(input.value).toBe('12');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('applies charset and casing on every path and derives the keyboard', async () => {
    const { input, user } = setup({ charset: 'alphanumeric', casing: 'upper' });
    expect(input.getAttribute('inputmode')).toBe('text');
    expect(input.getAttribute('autocapitalize')).toBe('characters');
    await user.click(input);
    await user.keyboard('ab-1');
    expect(input.value).toBe('AB1');
  });

  it('accepts an inputMode override', () => {
    const { input } = setup({ inputMode: 'text' });
    expect(input.getAttribute('inputmode')).toBe('text');
  });
});

describe('IME composition', () => {
  it('applies composed text only when the composition ends', () => {
    const { input, onChange } = setup({ charset: 'any' });
    fireEvent.compositionStart(input);
    input.value = '1';
    fireEvent.input(input, { isComposing: true });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.compositionEnd(input);
    expect(onChange).toHaveBeenCalledWith('1');
  });
});

describe('callbacks (#320 #300, G6)', () => {
  it('keeps the imperative handle on the live controller under StrictMode', () => {
    const ref = createRef<OtpInputRef>();
    const { container } = render(
      <StrictMode>
        <OtpInput ref={ref} length={4} />
      </StrictMode>,
    );
    act(() => ref.current!.setValue('12'));
    expect(ref.current!.getValue()).toBe('12');
    expect(container.querySelector('input')!.value).toBe('12');
  });

  it('lets onChange set parent state under StrictMode without warnings or duplicates', async () => {
    const error = spyOn(console, 'error');
    const onChange = mock<(value: string) => void>();
    const onComplete = mock<(value: string) => void>();
    const user = userEvent.setup();
    const { container } = render(
      <StrictMode>
        <Controlled length={4} onChange={onChange} onComplete={onComplete} />
      </StrictMode>,
    );
    const { input, chars } = query(container);
    await user.click(input);
    await user.keyboard('1234');
    expect(onChange.mock.calls.map(([value]) => value)).toEqual(['1', '12', '123', '1234']);
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(chars()).toEqual(['1', '2', '3', '4']);
    expect(error).not.toHaveBeenCalled();
  });

  it('calls onComplete right after onChange, never for an unchanged or initial value', async () => {
    const calls: string[] = [];
    const { input, user } = setup({
      length: 4,
      defaultValue: '123',
      onChange: (value) => calls.push(`change ${value}`),
      onComplete: (value) => calls.push(`complete ${value}`),
    });
    await user.click(input);
    await user.keyboard('4');
    await user.paste('1234');
    expect(calls).toEqual(['change 1234', 'complete 1234']);
  });

  it('does not fire for a complete defaultValue', () => {
    const { onChange, onComplete } = setup({ defaultValue: '123456' });
    expect(onChange).not.toHaveBeenCalled();
    expect(onComplete).not.toHaveBeenCalled();
  });

  it('uses the latest callbacks without recreating anything', async () => {
    const first = mock<(value: string) => void>();
    const second = mock<(value: string) => void>();
    const user = userEvent.setup();
    const { container, rerender } = render(<OtpInput length={4} onChange={first} />);
    const { input } = query(container);
    rerender(<OtpInput length={4} onChange={second} />);
    expect(container.querySelector('input')).toBe(input);
    await user.click(input);
    await user.keyboard('1');
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith('1');
  });
});

describe('controlled value (#297 #248)', () => {
  it('renders the parent value and fires no callbacks for it', () => {
    const onChange = mock<(value: string) => void>();
    const onComplete = mock<(value: string) => void>();
    const { container, rerender } = render(
      <OtpInput length={4} value="12" onChange={onChange} onComplete={onComplete} />,
    );
    const { input, chars } = query(container);
    expect(chars()).toEqual(['1', '2', '', '']);
    rerender(<OtpInput length={4} value="1234" onChange={onChange} onComplete={onComplete} />);
    expect(chars()).toEqual(['1', '2', '3', '4']);
    expect(input.value).toBe('1234');
    expect(onChange).not.toHaveBeenCalled();
    expect(onComplete).not.toHaveBeenCalled();
  });

  it('reverts an edit the parent does not accept', async () => {
    const onChange = mock<(value: string) => void>();
    const user = userEvent.setup();
    const { container } = render(<OtpInput length={4} value="12" onChange={onChange} />);
    const { input, chars } = query(container);
    await user.click(input);
    await user.keyboard('3');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('123');
    expect(input.value).toBe('12');
    expect(chars()).toEqual(['1', '2', '', '']);
  });

  it('applies a parent that transforms the value', async () => {
    const user = userEvent.setup();
    const { container } = render(<Truncating />);
    const { input } = query(container);
    await user.click(input);
    await user.keyboard('123');
    expect(input.value).toBe('12');
  });
});

describe('controlled parent that upper-cases the value', () => {
  it('fires onComplete once with the parent value for a burst of keys rendered together', () => {
    const onComplete = mock<(value: string) => void>();
    const { container } = render(<Shouting accepting onComplete={onComplete} />);
    const { input, chars } = query(container);
    act(() => {
      for (const text of ['x', 'xy', 'XYz', 'XYz7', 'XYz78', 'XYz789']) {
        input.value = text;
        input.dispatchEvent(new InputEvent('input', { bubbles: true }));
      }
    });
    expect(chars()).toEqual(['X', 'Y', 'Z', '7', '8', '9']);
    expect(onComplete.mock.calls).toEqual([['XYZ789']]);
  });

  it('fires onComplete once for a paste after the parent rejected an edit', () => {
    const onComplete = mock<(value: string) => void>();
    const { container, rerender } = render(<Shouting accepting={false} onComplete={onComplete} />);
    const { input, chars } = query(container);
    autofill(input, 'a');
    expect(chars()).toEqual(['', '', '', '', '', '']);
    rerender(<Shouting accepting onComplete={onComplete} />);
    autofill(input, 'abc123');
    expect(chars()).toEqual(['A', 'B', 'C', '1', '2', '3']);
    expect(input.value).toBe('ABC123');
    expect(onComplete.mock.calls).toEqual([['ABC123']]);
  });
});

describe('reset after a wrong code (#277 #248 #245 #9 #31)', () => {
  it('clears through the ref, keeps the focus and fires onComplete again for the same code', async () => {
    const { input, user, ref, chars, onChange, onComplete } = setup({ length: 4 });
    await user.click(input);
    await user.keyboard('1234');
    act(() => ref.current?.clear());
    expect(chars()).toEqual(['', '', '', '']);
    expect(onChange).toHaveBeenLastCalledWith('');
    expect(document.activeElement).toBe(input);
    await user.keyboard('1234');
    expect(onComplete).toHaveBeenCalledTimes(2);
  });

  it('clears through a controlled empty value with an error, silently and keeping the focus', async () => {
    const onChange = mock<(value: string) => void>();
    const onComplete = mock<(value: string) => void>();
    const user = userEvent.setup();
    const { container } = render(<RejectingVerifier onChange={onChange} onComplete={onComplete} />);
    const { root, input, chars } = query(container);
    await user.click(input);
    await user.keyboard('1234');
    expect(chars()).toEqual(['', '', '', '']);
    expect(input.value).toBe('');
    expect(root.hasAttribute('data-error')).toBe(true);
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(input);
    expect(onChange).toHaveBeenCalledTimes(4);
    await user.keyboard('1');
    expect(root.hasAttribute('data-error')).toBe(false);
    await user.keyboard('234');
    expect(onComplete).toHaveBeenCalledTimes(2);
  });
});

describe('runtime options', () => {
  it('truncates silently when length shrinks (#162)', () => {
    const onChange = mock<(value: string) => void>();
    const onComplete = mock<(value: string) => void>();
    const props = { defaultValue: '123456', onChange, onComplete };
    const { container, rerender } = render(<OtpInput length={6} {...props} />);
    rerender(<OtpInput length={4} {...props} />);
    const { input, chars } = query(container);
    expect(chars()).toEqual(['1', '2', '3', '4']);
    expect(input.value).toBe('1234');
    expect(input.getAttribute('pattern')).toBe('[0-9]{4}');
    expect(onChange).not.toHaveBeenCalled();
    expect(onComplete).not.toHaveBeenCalled();
  });

  it('throws a RangeError with context for an invalid length', () => {
    spyOn(console, 'error').mockImplementation(() => {});
    expect(() => render(<OtpInput length={0} />)).toThrow(RangeError);
    expect(() => render(<OtpInput length={0} />)).toThrow(/"length" must .*received 0/);
  });

  it('keeps two instances independent (#162)', async () => {
    const user = userEvent.setup();
    const four = mock<(value: string) => void>();
    const six = mock<(value: string) => void>();
    const { container } = render(
      <>
        <OtpInput length={4} onChange={four} />
        <OtpInput length={6} onChange={six} />
      </>,
    );
    const [first, second] = [...container.querySelectorAll('input')];
    await user.click(first!);
    await user.keyboard('12');
    await user.click(second!);
    await user.keyboard('9');
    expect(first!.value).toBe('12');
    expect(second!.value).toBe('9');
    expect(four).toHaveBeenCalledTimes(2);
    expect(six).toHaveBeenCalledTimes(1);
  });
});

describe('defaultValue, disabled and readOnly', () => {
  it('starts from a sanitised defaultValue', () => {
    const { input, chars } = setup({ length: 4, defaultValue: '1a2' });
    expect(chars()).toEqual(['1', '2', '', '']);
    expect(input.value).toBe('12');
  });

  it('disables the input and marks the root', async () => {
    const { root, input, user, slots, onChange } = setup({ disabled: true });
    expect(input.disabled).toBe(true);
    expect(root.hasAttribute('data-disabled')).toBe(true);
    expect(input.style.cursor).toBe('default');
    fireEvent.mouseDown(slots()[2]!);
    expect(document.activeElement).not.toBe(input);
    await user.type(input, '12');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('ignores typing and paste when read-only, and shows no caret', async () => {
    const { input, user, slots, onChange } = setup({ readOnly: true, defaultValue: '12' });
    expect(input.readOnly).toBe(true);
    await user.click(input);
    expect(slots()[2]!.hasAttribute('data-active')).toBe(true);
    expect(slots()[2]!.hasAttribute('data-caret')).toBe(false);
    await user.keyboard('3');
    await user.paste('654321');
    expect(input.value).toBe('12');
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('forms (scenario 33)', () => {
  it('submits the value under `name`, also through the `form` attribute', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <>
        <form id="verify">
          <OtpInput length={4} name="code" defaultValue="12" />
        </form>
        <OtpInput length={4} name="backup" form="verify" defaultValue="34" />
      </>,
    );
    const form = container.querySelector('form')!;
    expect(Object.fromEntries(new FormData(form))).toEqual({ code: '12', backup: '34' });
    await user.click(form.querySelector('input')!);
    await user.keyboard('a3');
    expect(new FormData(form).get('code')).toBe('123');
  });

  it('marks an incomplete required code invalid through the native pattern', () => {
    const { container } = render(
      <form>
        <OtpInput length={4} name="code" required defaultValue="12" />
      </form>,
    );
    const form = container.querySelector('form')!;
    const input = form.querySelector('input')!;
    expect(input.required).toBe(true);
    expect(form.checkValidity()).toBe(false);
    autofill(input, '1234');
    expect(form.checkValidity()).toBe(true);
  });

  it('submits the owning form once per completion with autoSubmit (#300)', async () => {
    const order: string[] = [];
    const onSubmit = mock((event: { preventDefault(): void; currentTarget: HTMLFormElement }) => {
      event.preventDefault();
      order.push(`submit ${new FormData(event.currentTarget).get('code')}`);
    });
    const user = userEvent.setup();
    const { container } = render(
      <form onSubmit={onSubmit}>
        <OtpInput
          length={4}
          name="code"
          autoSubmit
          onComplete={(code) => order.push(`complete ${code}`)}
        />
      </form>,
    );
    await user.click(container.querySelector('input')!);
    await user.keyboard('123');
    expect(onSubmit).not.toHaveBeenCalled();
    await user.keyboard('4');
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(order).toEqual(['complete 1234', 'submit 1234']);
  });

  it('does not submit on completion without autoSubmit, but Enter submits natively', async () => {
    const onSubmit = mock((event: { preventDefault(): void }) => event.preventDefault());
    const user = userEvent.setup();
    const { container } = render(
      <form onSubmit={onSubmit}>
        <OtpInput length={4} name="code" />
      </form>,
    );
    await user.click(container.querySelector('input')!);
    await user.keyboard('1234');
    expect(onSubmit).not.toHaveBeenCalled();
    await user.keyboard('{Enter}');
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('submits through a temporary submit button where requestSubmit is missing (W:#10)', async () => {
    const { form, input, onSubmit, user } = renderForm({ autoSubmit: true });
    const { requestSubmit } = form;
    const click = spyOn(HTMLElement.prototype, 'click');
    // Safari before 16 has no `requestSubmit`. happy-dom's own submit buttons call it, so only the
    // first read (the feature check) misses it. The same path was exercised in a real Chrome with
    // `requestSubmit` deleted, which happy-dom cannot do.
    let checked = false;
    Object.defineProperty(form, 'requestSubmit', {
      configurable: true,
      get: () => {
        if (checked) return requestSubmit;
        checked = true;
        return undefined;
      },
    });
    await user.click(input);
    await user.keyboard('1234');
    expect(checked).toBe(true);
    expect(onSubmit).toHaveBeenCalledTimes(1);
    const button = click.mock.contexts.at(-1) as HTMLButtonElement;
    expect([button.type, button.hidden, button.isConnected]).toEqual(['submit', true, false]);
    expect(form.querySelectorAll('button')).toHaveLength(0);
  });

  it('does not submit an auto-submitted code a second time on Enter (W:#11)', async () => {
    const { input, onSubmit, user } = renderForm({ autoSubmit: true });
    await user.click(input);
    await user.keyboard('1234');
    expect(onSubmit).toHaveBeenCalledTimes(1);
    await user.keyboard('{Enter}');
    expect(onSubmit).toHaveBeenCalledTimes(1);
    // A different code is auto-submitted once more, and Enter still adds nothing.
    await user.keyboard('{Backspace}5');
    expect(onSubmit).toHaveBeenCalledTimes(2);
    await user.keyboard('{Enter}');
    expect(onSubmit).toHaveBeenCalledTimes(2);
    // Once the value changes, Enter submits natively again.
    await user.keyboard('{Backspace}{Enter}');
    expect(onSubmit).toHaveBeenCalledTimes(3);
  });

  it('leaves Enter to an IME while a composition is open, even after an auto-submit (W:#11)', async () => {
    const { input, onSubmit, user } = renderForm({ autoSubmit: true });
    await user.click(input);
    await user.keyboard('1234');
    expect(onSubmit).toHaveBeenCalledTimes(1);
    // Enter that confirms a composition is not a submission request, so it is not cancelled.
    expect(fireEvent.keyDown(input, { key: 'Enter', isComposing: true })).toBe(true);
    expect(fireEvent.keyDown(input, { key: 'Enter' })).toBe(false);
  });

  it('auto-submits a controlled code only once the parent accepts it (C:S3-4)', async () => {
    const onComplete = mock<(value: string) => void>();
    const onSubmit = mock();
    const user = userEvent.setup();
    render(<FilteringForm onComplete={onComplete} onSubmit={onSubmit} />);
    const input = screen.getByRole<HTMLInputElement>('textbox');
    await user.click(input);
    await user.keyboard('1239');
    expect(input.value).toBe('123');
    expect(onComplete).not.toHaveBeenCalled();
    expect(onSubmit).not.toHaveBeenCalled();
    await user.keyboard('4');
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledWith('1234');
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('restores the defaultValue when the form is reset (W:#23)', async () => {
    const onChange = mock<(value: string) => void>();
    const { form, input, user } = renderForm({ defaultValue: '12', onChange });
    expect(input.getAttribute('value')).toBe('12');
    await user.click(input);
    await user.keyboard('34');
    expect(input.value).toBe('1234');
    await act(async () => {
      form.reset();
      // The binder applies the reset value in a task, once the browser has restored it.
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(input.value).toBe('12');
    expect(onChange).toHaveBeenLastCalledWith('12');
    expect(form.querySelectorAll('[data-filled]')).toHaveLength(2);
  });

  it('keeps the reset value of the first render, like the controller (W:#23)', () => {
    const { container, rerender } = render(<OtpInput length={4} defaultValue="12" />);
    const input = container.querySelector('input')!;
    rerender(<OtpInput length={4} defaultValue="34" />);
    expect(input.getAttribute('value')).toBe('12');
    expect(input.value).toBe('12');
  });

  it('completes without a form when autoSubmit is set', async () => {
    const { input, user, onComplete } = setup({ length: 2, autoSubmit: true });
    await user.click(input);
    await user.keyboard('12');
    expect(onComplete).toHaveBeenCalledWith('12');
  });

  it('raises no error when autoSubmit completes without a form', async () => {
    // A listener that throws is reported to `error` events rather than to the caller.
    const errors: unknown[] = [];
    const record = (event: ErrorEvent): void => {
      errors.push(event.error ?? event.message);
      event.preventDefault();
    };
    window.addEventListener('error', record);
    const consoleError = spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { input, user, onComplete } = setup({ length: 2, autoSubmit: true });
      await user.click(input);
      await user.keyboard('12');
      expect(onComplete).toHaveBeenCalledWith('12');
      expect(errors).toEqual([]);
      expect(consoleError).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('error', record);
    }
  });
});

describe('rendering', () => {
  it('masks filled slots on screen and keeps a text input (#244, W:#19)', async () => {
    const { input, user, chars } = setup({ length: 4, mask: true });
    // A password field makes Chrome's password manager offer to save the code (W:#19).
    expect(input.type).toBe('text');
    await user.click(input);
    await user.keyboard('12');
    expect(chars()).toEqual(['•', '•', '', '']);
    expect(input.value).toBe('12');
  });

  it('hides the characters from assistive technology with type="password" (#244, W:#19)', async () => {
    const { input, user, chars } = setup({ length: 4, mask: true, type: 'password' });
    expect(input.type).toBe('password');
    await user.click(input);
    await user.keyboard('12');
    expect(chars()).toEqual(['•', '•', '', '']);
    expect(input.value).toBe('12');
  });

  it('masks with a custom string', () => {
    const { chars } = setup({ length: 3, mask: '*', defaultValue: '12' });
    expect(chars()).toEqual(['*', '*', '']);
  });

  it('treats an empty mask string as not masked, as in React Native (W:#20)', () => {
    const { chars } = setup({ length: 3, mask: '', defaultValue: '12' });
    expect(chars()).toEqual(['1', '2', '']);
  });

  it('shows a placeholder spread over the slots or repeated in each empty slot', () => {
    const spread = setup({ length: 4, placeholder: 'abcd', defaultValue: '1' });
    expect(spread.chars()).toEqual(['1', 'b', 'c', 'd']);
    expect(spread.slots()[0]!.hasAttribute('data-placeholder')).toBe(false);
    expect(spread.slots()[1]!.hasAttribute('data-placeholder')).toBe(true);
    spread.unmount();
    const repeated = setup({ length: 3, placeholder: '○' });
    expect(repeated.chars()).toEqual(['○', '○', '○']);
  });

  it('lays the slots out left to right by default, also on right-to-left pages (W:#3)', () => {
    document.documentElement.dir = 'rtl';
    try {
      const ltr = setup();
      expect(ltr.root.getAttribute('dir')).toBe('ltr');
      ltr.unmount();
      const rtl = setup({ direction: 'rtl' });
      expect(rtl.root.getAttribute('dir')).toBe('rtl');
      rtl.unmount();
      // `auto` inherits the page direction, as `auto` follows the app direction on React Native.
      const auto = setup({ direction: 'auto' });
      expect(auto.root.hasAttribute('dir')).toBe(false);
    } finally {
      document.documentElement.removeAttribute('dir');
    }
  });

  it('renders an error message after the root, announces it and links it to the input (W:#18)', () => {
    const { container, rerender } = render(
      <OtpInput length={4} aria-describedby="hint" errorMessage="Wrong code" />,
    );
    const { root, input } = query(container);
    const message = container.querySelector<HTMLElement>('[data-otp-error-message]')!;
    // An empty live region exists before the error, so inserting the text is announced.
    expect(message.getAttribute('role')).toBe('alert');
    expect(message.textContent).toBe('');
    // Outside the root, which the input overlay covers.
    expect(root.nextElementSibling).toBe(message);
    expect(input.getAttribute('aria-describedby')).toBe('hint');
    rerender(<OtpInput length={4} aria-describedby="hint" errorMessage="Wrong code" error />);
    expect(screen.getByRole('alert')).toBe(message);
    expect(message.textContent).toBe('Wrong code');
    expect(message.id).not.toBe('');
    expect(input.getAttribute('aria-describedby')).toBe(`hint ${message.id}`);
    expect(screen.getByRole('textbox', { description: 'Wrong code' })).toBe(input);
    rerender(<OtpInput length={4} errorMessage={null} error />);
    expect(input.hasAttribute('aria-describedby')).toBe(false);
    rerender(<OtpInput length={4} error />);
    expect(container.querySelector('[data-otp-error-message]')).toBeNull();
    expect(input.getAttribute('aria-invalid')).toBe('true');
  });

  it('renders separators between groups only (#315)', () => {
    const renderSeparator = mock((groupIndex: number) => `-${groupIndex}-`);
    const { container, slots } = setup({ groups: [2, 2, 2], renderSeparator });
    const separators = [...container.querySelectorAll('[data-otp-separator]')];
    expect(separators.map((separator) => separator.textContent)).toEqual(['-0-', '-1-']);
    expect(separators.every((separator) => separator.getAttribute('aria-hidden') === 'true')).toBe(
      true,
    );
    expect(separators[0]!.previousElementSibling).toBe(slots()[1]!);
    const flags = (name: string) => slots().map((slot) => slot.hasAttribute(name));
    expect(flags('data-first-in-group')).toEqual([true, false, true, false, true, false]);
    expect(flags('data-last-in-group')).toEqual([false, true, false, true, false, true]);
  });

  it('renders no separator without renderSeparator', () => {
    const { container } = setup({ groups: [3, 3] });
    expect(container.querySelector('[data-otp-separator]')).toBeNull();
  });

  it('passes slot and state to the render prop and renders a caret (#315 #319)', async () => {
    const render = mock(
      (slot: { index: number; char: string }, state: { display: string; hasCaret: boolean }) => (
        <span data-testid={`cell-${slot.index}`}>{state.hasCaret ? '|' : state.display}</span>
      ),
    );
    const { input, user, slots } = setup({
      length: 3,
      defaultValue: '1',
      error: true,
      render,
      renderCaret: () => <i data-testid="caret" />,
    });
    expect(render).toHaveBeenCalledWith(
      expect.objectContaining({ index: 0, char: '1', isFilled: true, isActive: false }),
      expect.objectContaining({ display: '1', hasCaret: false, isFocused: false, isError: true }),
    );
    await user.click(input);
    expect(screen.getByTestId('cell-1').textContent).toBe('|');
    expect(slots()[1]!.hasAttribute('data-caret')).toBe(true);
    expect(slots()[1]!.contains(screen.getByTestId('caret'))).toBe(true);
    expect(render).toHaveBeenLastCalledWith(
      expect.objectContaining({ index: 2, isActive: false }),
      expect.objectContaining({
        display: '',
        isPlaceholder: false,
        hasCaret: false,
        isFocused: true,
        isComplete: false,
        isDisabled: false,
        isError: true,
      }),
    );
  });

  it('applies className, style, slotClassName, id and inputProps', () => {
    const onKeyDown = mock();
    const { root, input, slots } = setup({
      className: 'row',
      style: { gap: 8 },
      slotClassName: 'cell',
      id: 'otp',
      inputProps: { className: 'native', onKeyDown, style: { caretColor: 'red' } },
    });
    expect(root.className).toBe('row');
    expect(root.style.gap).toBe('8px');
    expect(root.style.position).toBe('relative');
    expect(slots().every((slot) => slot.className === 'cell')).toBe(true);
    expect(input.id).toBe('otp');
    expect(input.className).toBe('native');
    expect(input.style.caretColor).toBe('red');
    expect(input.style.position).toBe('absolute');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onKeyDown).toHaveBeenCalledTimes(1);
  });

  it('adds password manager hints only when asked to', () => {
    const hints = ['data-1p-ignore', 'data-lpignore', 'data-bwignore', 'data-form-type'];
    const allow = setup();
    expect(hints.filter((name) => allow.input.hasAttribute(name))).toEqual([]);
    allow.unmount();
    const ignore = setup({ passwordManagers: 'ignore' });
    expect(hints.filter((name) => ignore.input.hasAttribute(name))).toEqual(hints);
    expect(ignore.input.getAttribute('data-form-type')).toBe('other');
  });

  it('honours autoComplete="off"', () => {
    const { input } = setup({ autoComplete: 'off' });
    expect(input.getAttribute('autocomplete')).toBe('off');
  });
});

describe('data attributes (#319 #305)', () => {
  it('marks the active, filled and complete states', async () => {
    const { root, input, user, slots, active } = setup({ length: 4, defaultValue: '12' });
    const filled = () => slots().map((slot) => slot.hasAttribute('data-filled'));
    expect(filled()).toEqual([true, true, false, false]);
    expect(active()).toEqual([]);
    await user.click(input);
    expect(active()).toEqual([2]);
    expect(slots().map((slot) => slot.dataset.index)).toEqual(['0', '1', '2', '3']);
    await user.keyboard('34');
    expect(root.hasAttribute('data-complete')).toBe(true);
    act(() => input.blur());
    expect(active()).toEqual([]);
  });

  it('marks every slot of a selected range', async () => {
    const { input, user, active, slots } = setup({ length: 4, defaultValue: '1234' });
    await user.click(input);
    act(() => {
      input.setSelectionRange(1, 3);
      input.dispatchEvent(new Event('select'));
    });
    expect(active()).toEqual([1, 2]);
    expect(slots().some((slot) => slot.hasAttribute('data-caret'))).toBe(false);
  });
});

describe('accessibility (G10, scenario 31)', () => {
  it('names the input by default, hides the slots and wraps them in no group (W:#24)', () => {
    const { root, input, slots } = setup();
    expect(root.hasAttribute('role')).toBe(false);
    expect(screen.queryByRole('group')).toBeNull();
    expect(screen.getByRole('textbox', { name: 'One-time code, 6 digits' })).toBe(input);
    expect(screen.getByLabelText('One-time code, 6 digits')).toBe(input);
    expect(root.hasAttribute('aria-label')).toBe(false);
    expect(slots().every((slot) => slot.getAttribute('aria-hidden') === 'true')).toBe(true);
    expect(input.hasAttribute('aria-invalid')).toBe(false);
  });

  // A loop rather than `it.each`: Bun prints `%o` as JSON, which drops the regular expression.
  for (const [props, label] of [
    [{ length: 1 }, 'One-time code, 1 digit'],
    [{ length: 4, charset: 'alphabetic' }, 'One-time code, 4 letters'],
    [{ length: 8, charset: 'alphanumeric' }, 'One-time code, 8 characters'],
    [{ length: 5, charset: /[A-F]/ }, 'One-time code, 5 characters'],
  ] as const) {
    it(`describes the format in the default label: ${inspect(props)}`, () => {
      const { input } = setup(props);
      expect(input.getAttribute('aria-label')).toBe(label);
    });
  }

  it('uses aria-label, aria-labelledby and aria-describedby', () => {
    const custom = setup({ 'aria-label': 'Verification code', 'aria-describedby': 'hint' });
    expect(custom.input.getAttribute('aria-label')).toBe('Verification code');
    expect(custom.input.getAttribute('aria-describedby')).toBe('hint');
    custom.unmount();
    const labelled = setup({ 'aria-labelledby': 'heading' });
    expect(labelled.input.getAttribute('aria-labelledby')).toBe('heading');
    expect(labelled.input.hasAttribute('aria-label')).toBe(false);
  });

  it('lets a visible label name the input instead of the default label (W:#1)', () => {
    const { container, rerender } = render(<Labelled label />);
    const input = container.querySelector('input')!;
    expect(input.hasAttribute('aria-label')).toBe(false);
    expect(screen.getByRole('textbox', { name: 'Kod weryfikacyjny' })).toBe(input);
    // Without a label the default comes back, on the same input.
    rerender(<Labelled label={false} />);
    expect(container.querySelector('input')).toBe(input);
    expect(input.getAttribute('aria-label')).toBe('One-time code, 6 digits');
    // An explicit aria-label still wins, as it does in the browser.
    rerender(<Labelled label aria-label="Kod z SMS-a" />);
    expect(input.getAttribute('aria-label')).toBe('Kod z SMS-a');
  });

  it('lets a wrapping label name the input (W:#1)', () => {
    render(
      <label>
        Kod <OtpInput length={4} />
      </label>,
    );
    const input = screen.getByRole('textbox', { name: /^Kod/ });
    expect(input.hasAttribute('aria-label')).toBe(false);
  });

  it('exposes the error state', () => {
    const error = setup({ error: true });
    expect(error.input.getAttribute('aria-invalid')).toBe('true');
    expect(error.root.hasAttribute('data-error')).toBe(true);
    error.unmount();
    const explicit = setup({ 'aria-invalid': 'true' });
    expect(explicit.root.hasAttribute('data-error')).toBe(true);
    explicit.unmount();
    const cleared = setup({ error: true, 'aria-invalid': false });
    expect(cleared.input.getAttribute('aria-invalid')).toBe('false');
    expect(cleared.root.hasAttribute('data-error')).toBe(true);
  });

  it("does not treat aria-invalid='false' as an error, whatever the error message", () => {
    const { input, root, container } = setup({
      'aria-invalid': 'false',
      errorMessage: 'Wrong code',
    });
    expect(root.hasAttribute('data-error')).toBe(false);
    expect(container.querySelector('[data-otp-error-message]')?.textContent).toBe('');
    expect(input.hasAttribute('aria-describedby')).toBe(false);
  });
});

describe('focus (#306 #304)', () => {
  it('covers the row with the input and lets slots pass pointer events through', () => {
    const { input, slots } = setup();
    expect(input.style.position).toBe('absolute');
    expect(input.style.width).toBe('100%');
    expect(input.style.height).toBe('100%');
    expect(input.style.opacity).toBe('1');
    expect(input.style.caretColor).toBe('transparent');
    expect(input.style.color).toBe('transparent');
    // Below 16px, iOS Safari zooms the page when the field gains focus.
    expect(Number.parseFloat(input.style.fontSize)).toBeGreaterThanOrEqual(16);
    expect(slots().every((slot) => slot.style.pointerEvents === 'none')).toBe(true);
    expect(input.nextElementSibling).toBeNull();
  });

  it('keeps the overlay transparent in forced colours mode (W:#6)', () => {
    const { input } = setup();
    expect(input.style.getPropertyValue('forced-color-adjust')).toBe('none');
  });

  it('leaves consumer style overrides applied by React alone (W:#5)', () => {
    const { input } = setup({ inputProps: { style: { letterSpacing: '0px' } } });
    expect(input.style.letterSpacing).toBe('0px');
    expect(input.style.position).toBe('absolute');
  });

  it('focuses the input with the caret at the end when a slot is pressed', () => {
    const { input, slots, active } = setup({ defaultValue: '12' });
    const event = fireEvent.mouseDown(slots()[4]!);
    expect(event).toBe(false);
    expect(document.activeElement).toBe(input);
    expect(input.selectionStart).toBe(2);
    expect(active()).toEqual([2]);
  });

  it('leaves presses on the input itself and secondary buttons to the browser', () => {
    const { input, slots } = setup();
    expect(fireEvent.mouseDown(input)).toBe(true);
    expect(fireEvent.mouseDown(slots()[0]!, { button: 2 })).toBe(true);
    expect(document.activeElement).not.toBe(input);
  });

  it('leaves a press on a disabled field to the browser', () => {
    const { input, slots } = setup({ disabled: true });
    expect(fireEvent.mouseDown(slots()[0]!)).toBe(true);
    expect(document.activeElement).not.toBe(input);
  });

  it('keeps the code when keyboard focus returns with the whole value selected (W:#2)', async () => {
    const { input, user, onChange } = setup();
    await user.click(input);
    await user.keyboard('123');
    act(() => input.blur());
    // Tab into a text field selects its whole value before `focus` fires in Chrome and Firefox
    // (user-event selects it afterwards). The behaviour was confirmed in a real Chrome, which
    // happy-dom does not reproduce.
    input.setSelectionRange(0, 3);
    act(() => input.focus());
    expect([input.selectionStart, input.selectionEnd]).toEqual([3, 3]);
    await user.keyboard('4');
    expect(input.value).toBe('1234');
    expect(onChange).toHaveBeenLastCalledWith('1234');
  });

  it('focuses on mount with autoFocus', () => {
    const { input, active } = setup({ autoFocus: true, defaultValue: '1' });
    expect(document.activeElement).toBe(input);
    expect(active()).toEqual([1]);
  });

  it('forwards focus and blur events and never blurs on completion (#304, G5)', async () => {
    const onFocus = mock();
    const onBlur = mock();
    const { input, user } = setup({ onFocus, onBlur });
    await user.click(input);
    await user.keyboard('123456');
    expect(onFocus).toHaveBeenCalledTimes(1);
    expect(onBlur).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(input);
  });
});

describe('ref API (G4, scenario 15)', () => {
  it('is a forwardRef component that also accepts callback refs', () => {
    expect((OtpInput as unknown as { $$typeof: symbol }).$$typeof).toBe(
      Symbol.for('react.forward_ref'),
    );
    let handle: OtpInputRef | null = null;
    const { unmount } = render(
      <OtpInput
        length={4}
        ref={(value) => {
          handle = value;
        }}
      />,
    );
    expect(handle).not.toBeNull();
    unmount();
    expect(handle).toBeNull();
  });

  it('focuses at the end, blurs, reads and sets values non-silently', () => {
    const { input, ref, active, onChange, onComplete } = setup({ defaultValue: '12' });
    act(() => ref.current?.focus());
    expect(document.activeElement).toBe(input);
    expect(input.selectionStart).toBe(2);
    expect(active()).toEqual([2]);
    act(() => ref.current?.setValue('Your code is 654321'));
    expect(ref.current?.getValue()).toBe('654321');
    expect(input.value).toBe('654321');
    expect(onChange).toHaveBeenCalledWith('654321');
    expect(onComplete).toHaveBeenCalledWith('654321');
    act(() => ref.current?.blur());
    expect(document.activeElement).not.toBe(input);
    expect(active()).toEqual([]);
  });

  it('selects the whole value so the next key replaces it', async () => {
    const { input, user, ref, active, onChange } = setup({ length: 4, defaultValue: '1234' });
    act(() => ref.current?.select());
    expect(document.activeElement).toBe(input);
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, 4]);
    expect(active()).toEqual([0, 1, 2, 3]);
    await user.keyboard('9');
    expect(input.value).toBe('9');
    expect(onChange).toHaveBeenCalledWith('9');
  });

  it('exposes the native input (W:#22)', () => {
    const { input, ref, unmount } = setup();
    const handle = ref.current!;
    expect(handle.input).toBe(input);
    act(() => handle.input?.setCustomValidity('Expired code'));
    expect(input.validationMessage).toBe('Expired code');
    unmount();
    expect(handle.input).toBeNull();
  });

  it('ignores setValue text that holds no code, and still sets a bare partial code (C:S3-3)', () => {
    const { ref, input, onChange } = setup({ defaultValue: '12' });
    act(() => ref.current?.setValue('Error: 15'));
    act(() => ref.current?.setValue('1234567'));
    expect(input.value).toBe('12');
    expect(onChange).not.toHaveBeenCalled();
    act(() => ref.current?.setValue('34'));
    expect(input.value).toBe('34');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('34');
  });

  it('does nothing through a handle kept after unmount', () => {
    const { ref, unmount, onChange } = setup({ defaultValue: '12' });
    const handle = ref.current!;
    unmount();
    expect(() => {
      handle.focus();
      handle.select();
      handle.blur();
      handle.setValue('123456');
      handle.clear();
    }).not.toThrow();
    expect(handle.getValue()).toBe('12');
    expect(onChange).not.toHaveBeenCalled();
  });
});
