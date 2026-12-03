import { afterEach, beforeEach, describe, expect, jest, mock, spyOn, test } from 'bun:test';
import { emitAppState } from '@r5n/test-react-native/native';
import { AppState } from '@r5n/test-react-native/react-native';
import { act, fireEvent, render, userEvent } from '@r5n/test-react-native/testing-library';
import { Activity, createRef, StrictMode } from 'react';
import {
  type OtpClipboardProvider,
  OtpInput,
  type OtpInputProps,
  type OtpInputRef,
} from '../index';
import { appStateSubscriptions, flush, getInput, setPlatform } from './helpers';

/** A fake system clipboard with a read-only provider over it. */
const fakeClipboard = (initial: string) => {
  let text = initial;
  const provider = {
    getString: mock(async () => text),
    setString: mock(),
  };
  return {
    provider,
    copy: (next: string) => {
      text = next;
    },
  };
};

const toForeground = async (): Promise<void> => {
  await act(async () => {
    emitAppState('change', 'active');
  });
  await flush();
};

const setup = async (clipboardAutofill: OtpInputProps['clipboardAutofill'], length = 4) => {
  const ref = createRef<OtpInputRef>();
  const onChange = mock();
  const onComplete = mock();
  const result = await render(
    <OtpInput
      ref={ref}
      length={length}
      testID="otp"
      onChange={onChange}
      onComplete={onComplete}
      clipboardAutofill={clipboardAutofill}
    />,
  );
  await flush();
  return { ...result, ref, onChange, onComplete };
};

test('off by default: no clipboard access, no timers, no app-state listener (#269 #259 #321)', async () => {
  const setInterval = spyOn(globalThis, 'setInterval');
  await setup(undefined);

  await fireEvent(getInput(), 'focus');

  expect(setInterval).not.toHaveBeenCalled();
  expect(AppState.addEventListener).not.toHaveBeenCalled();
});

test.each([[0], [-1], [Number.NaN], [Number.POSITIVE_INFINITY]])(
  'intervalMs %s starts no timer',
  async (intervalMs) => {
    const setInterval = spyOn(globalThis, 'setInterval');
    await setup({ getString: async () => '', intervalMs });

    expect(setInterval).not.toHaveBeenCalled();
  },
);

test('the interval timer is cleared when the input unmounts', async () => {
  const setInterval = spyOn(globalThis, 'setInterval');
  const clearInterval = spyOn(globalThis, 'clearInterval');
  const { unmount } = await setup({ getString: async () => '', intervalMs: 1000 });
  const timer = setInterval.mock.results[0]?.value;
  expect(timer).toBeDefined();

  await unmount();

  expect(clearInterval).toHaveBeenCalledWith(timer);
});

test('ignores what was on the clipboard when enabled, then applies a new code once (#259 #132, G3)', async () => {
  const clipboard = fakeClipboard('4321');
  const { onChange, onComplete } = await setup(clipboard.provider);
  await fireEvent(getInput(), 'focus');
  await flush();
  await toForeground();
  expect(onChange).not.toHaveBeenCalled();

  clipboard.copy('Your code: 5678');
  await toForeground();
  expect(getInput().props.value).toBe('5678');
  expect(onChange.mock.calls).toEqual([['5678']]);
  expect(onComplete.mock.calls).toEqual([['5678']]);

  await fireEvent.changeText(getInput(), '567');
  await toForeground();
  await fireEvent(getInput(), 'blur');
  await fireEvent(getInput(), 'focus');
  await flush();
  expect(getInput().props.value).toBe('567');
  expect(clipboard.provider.setString).not.toHaveBeenCalled();
});

test('reads on focus, applies only text that holds a code (#310)', async () => {
  const clipboard = fakeClipboard('');
  const { onChange } = await setup(clipboard.provider);

  clipboard.copy('ABCD');
  await fireEvent(getInput(), 'focus');
  await flush();
  expect(onChange).not.toHaveBeenCalled();

  await fireEvent(getInput(), 'blur');
  clipboard.copy('Code 98-76');
  await fireEvent(getInput(), 'focus');
  await flush();
  expect(onChange.mock.calls).toEqual([['9876']]);
});

test('reads only while focused and incomplete, also on the interval', async () => {
  jest.useFakeTimers();
  const clipboard = fakeClipboard('');
  await setup({ ...clipboard.provider, intervalMs: 1000 });
  const tick = async () => {
    await act(() => jest.advanceTimersByTime(1000));
    await flush();
  };

  clipboard.copy('1111');
  await tick();
  await tick();
  expect(getInput().props.value).toBe('');

  await fireEvent.changeText(getInput(), '12');
  await fireEvent(getInput(), 'focus');
  await flush();
  expect(getInput().props.value).toBe('1111');

  const reads = clipboard.provider.getString.mock.calls.length;
  clipboard.copy('2222');
  await tick();
  await tick();
  expect(clipboard.provider.getString).toHaveBeenCalledTimes(reads);

  await fireEvent.changeText(getInput(), '');
  await tick();
  expect(getInput().props.value).toBe('2222');
  jest.useRealTimers();
});

test('hasString=false skips the read', async () => {
  const getString = mock(async () => '1234');
  await setup({ getString, hasString: async () => false });

  await fireEvent(getInput(), 'focus');
  await flush();

  expect(getString).not.toHaveBeenCalled();
});

test('a clipboard value that is not a string counts as empty, so the first code is not taken for the baseline', async () => {
  const getString = mock<() => Promise<string>>()
    .mockResolvedValueOnce(undefined as unknown as string)
    .mockResolvedValue('Code 5678');
  const { onChange } = await setup({ getString });

  await fireEvent(getInput(), 'focus');
  await flush();

  expect(onChange.mock.calls).toEqual([['5678']]);
});

test.each<[string, OtpClipboardProvider]>([
  ['rejects', { getString: () => Promise.reject(new Error('module missing')) }],
  [
    'throws',
    {
      getString: () => {
        throw new TypeError("Cannot read property 'getString' of undefined");
      },
    },
  ],
  ['hasString throws', { getString: async () => '1234', hasString: () => Promise.reject('no') }],
])('a provider that %s is ignored with one development warning (#269)', async (_, provider) => {
  const warn = spyOn(console, 'warn').mockImplementation(() => {});
  const { onChange } = await setup(provider);

  await fireEvent(getInput(), 'focus');
  await flush();
  await toForeground();

  expect(onChange).not.toHaveBeenCalled();
  expect(warn).toHaveBeenCalledTimes(1);
  expect(warn.mock.calls[0]?.[0]).toMatch(
    /clipboardAutofill could not read the clipboard \(.+\); this check is skipped and the next one reads again\.$/,
  );
});

test('a provider without getString (missing native module) disables autofill (#269)', async () => {
  await setup({ getString: undefined } as unknown as OtpClipboardProvider);

  await fireEvent(getInput(), 'focus');

  expect(AppState.addEventListener).not.toHaveBeenCalled();
});

test.each([
  ['the input unmounts', 'unmount'],
  ['autofill is switched off', 'disable'],
] as const)(
  'a read that resolves after %s changes nothing (#269 #259, scenario 28)',
  async (_, stop) => {
    const errors = spyOn(console, 'error');
    let resolve: (text: string) => void = () => {};
    const getString = mock<() => Promise<string>>()
      .mockResolvedValueOnce('')
      .mockImplementationOnce(() => new Promise((done) => (resolve = done)));
    const { onChange, unmount, rerender } = await setup({ getString });
    await fireEvent(getInput(), 'focus');

    await (stop === 'unmount'
      ? unmount()
      : rerender(
          <OtpInput length={4} testID="otp" onChange={onChange} clipboardAutofill={false} />,
        ));
    await act(async () => resolve('1234'));

    expect(getString).toHaveBeenCalledTimes(2);
    expect(onChange).not.toHaveBeenCalled();
    expect(errors).not.toHaveBeenCalled();
  },
);

test('a new provider object on every render keeps the baseline and the listener', async () => {
  const clipboard = fakeClipboard('');
  const { rerender, onChange } = await setup({ ...clipboard.provider });
  await fireEvent(getInput(), 'focus');
  await flush();

  clipboard.copy('5678');
  await rerender(
    <OtpInput
      length={4}
      testID="otp"
      onChange={onChange}
      clipboardAutofill={{ ...clipboard.provider }}
    />,
  );
  await toForeground();

  expect(onChange.mock.calls).toEqual([['5678']]);
  expect(AppState.addEventListener).toHaveBeenCalledTimes(1);
});

test('switching autofill off forgets the baseline: switching it on again takes a new one', async () => {
  const clipboard = fakeClipboard('1111');
  const { rerender, onChange } = await setup(clipboard.provider);
  const tree = (clipboardAutofill: OtpInputProps['clipboardAutofill']) => (
    <OtpInput length={4} testID="otp" onChange={onChange} clipboardAutofill={clipboardAutofill} />
  );

  await rerender(tree(false));
  clipboard.copy('Code 2222');
  await rerender(tree(clipboard.provider));
  await flush();
  await fireEvent(getInput(), 'focus');
  await flush();
  expect(onChange).not.toHaveBeenCalled();

  clipboard.copy('Code 3333');
  await toForeground();
  expect(onChange.mock.calls).toEqual([['3333']]);
});

test('ref.clear() never writes to the clipboard (#269)', async () => {
  const clipboard = fakeClipboard('');
  const { ref } = await setup(clipboard.provider);
  await userEvent.setup().paste(getInput(), '1234');

  await act(() => ref.current?.clear());

  expect(getInput().props.value).toBe('');
  expect(clipboard.provider.setString).not.toHaveBeenCalled();
});

test('StrictMode reads the clipboard once at mount, not once per effect run (C:S3-1)', async () => {
  const clipboard = fakeClipboard('');
  await render(
    <StrictMode>
      <OtpInput length={4} testID="otp" clipboardAutofill={clipboard.provider} />
    </StrictMode>,
  );
  await flush();

  expect(clipboard.provider.getString).toHaveBeenCalledTimes(1);
  // At most one subscription per controller: StrictMode subscribes for the first controller and then
  // for its revived replacement. A destroyed controller never subscribes.
  expect(AppState.addEventListener.mock.calls.length).toBeLessThanOrEqual(2);
  const live = appStateSubscriptions().filter(
    ({ subscription }) => subscription.remove.mock.calls.length === 0,
  );
  expect(live).toHaveLength(1);
});

test('revealing an <Activity> keeps the baseline: no read, and a code copied while hidden still applies (C:S3-1)', async () => {
  const clipboard = fakeClipboard('1111');
  const onChange = mock();
  const tree = (mode: 'visible' | 'hidden') => (
    <Activity mode={mode}>
      <OtpInput
        length={4}
        testID="otp"
        onChange={onChange}
        clipboardAutofill={clipboard.provider}
      />
    </Activity>
  );
  const { rerender } = await render(tree('visible'));
  await flush();

  await rerender(tree('hidden'));
  clipboard.copy('Code 2222');
  await rerender(tree('visible'));
  await flush();
  expect(clipboard.provider.getString).toHaveBeenCalledTimes(1);

  await fireEvent(getInput(), 'focus');
  await flush();
  expect(onChange.mock.calls).toEqual([['2222']]);
});

test('a read that never settles is abandoned after 5 s with one development warning (C:S4-1)', async () => {
  jest.useFakeTimers();
  const warn = spyOn(console, 'warn').mockImplementation(() => {});
  const getString = mock<() => Promise<string>>()
    .mockResolvedValueOnce('')
    .mockImplementationOnce(() => new Promise(() => {}))
    .mockResolvedValue('5678');
  const { onChange } = await setup({ getString });
  await fireEvent(getInput(), 'focus');
  await flush();

  await fireEvent(getInput(), 'blur');
  await fireEvent(getInput(), 'focus');
  await flush();
  expect(getString).toHaveBeenCalledTimes(2);

  await act(() => jest.advanceTimersByTime(5000));
  await fireEvent(getInput(), 'blur');
  await fireEvent(getInput(), 'focus');
  await flush();

  expect(getString).toHaveBeenCalledTimes(3);
  expect(onChange.mock.calls).toEqual([['5678']]);
  expect(warn).toHaveBeenCalledTimes(1);
  expect(warn.mock.calls[0]?.[0]).toMatch(
    /did not settle within 5000 ms; its result will be ignored and a new read starts\.$/,
  );
  jest.useRealTimers();
});

test('an error thrown by onChange during clipboard autofill is reported, not an unhandled rejection (C:S4-2)', async () => {
  jest.useFakeTimers();
  const clipboard = fakeClipboard('');
  await render(
    <OtpInput
      length={4}
      testID="otp"
      onChange={() => {
        throw new Error('consumer bug');
      }}
      clipboardAutofill={clipboard.provider}
    />,
  );
  await flush();

  clipboard.copy('4321');
  await fireEvent(getInput(), 'focus');
  await flush();

  expect(() => jest.runOnlyPendingTimers()).toThrow('consumer bug');
  expect(getInput().props.value).toBe('4321');
  jest.useRealTimers();
});

/** A clipboard whose `hasString` says "no text" until `show()`, as iOS does while the keyboard opens. */
const lateClipboard = (initial: string) => {
  let text = initial;
  let visible = true;
  const provider = {
    getString: mock(async () => text),
    hasString: mock(async () => visible && text !== ''),
  };
  return {
    provider,
    copy: (next: string) => {
      text = next;
    },
    hide: () => {
      visible = false;
    },
    show: () => {
      visible = true;
    },
  };
};
/** Spies that find the follow-up timer (the only 800 ms timeout) and whether it was cleared. */
const followUpTimer = () => {
  const set = spyOn(globalThis, 'setTimeout');
  const clear = spyOn(globalThis, 'clearTimeout');
  return {
    id: () => set.mock.results[set.mock.calls.findIndex(([, ms]) => ms === 800)]?.value,
    clear,
  };
};
const advance = async (ms: number): Promise<void> => {
  await act(() => jest.advanceTimersByTime(ms));
  await flush();
};

describe('one follow-up after an empty read at focus or foreground (D:#2)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    // Spies on the fake timers go first: restoring them after `useRealTimers` would bring the fakes back.
    mock.restore();
    jest.useRealTimers();
  });

  test('a code that shows up late is applied once by the follow-up; nothing polls afterwards', async () => {
    const clipboard = lateClipboard('4321');
    const { onChange } = await setup(clipboard.provider);
    clipboard.copy('Your code: 5678');
    clipboard.hide();

    await fireEvent(getInput(), 'focus');
    await flush();
    expect(onChange).not.toHaveBeenCalled();

    clipboard.show();
    await advance(800);
    expect(onChange.mock.calls).toEqual([['5678']]);

    await advance(10_000);
    expect(clipboard.provider.hasString).toHaveBeenCalledTimes(3);
  });

  test('the follow-up never applies the baseline', async () => {
    const clipboard = lateClipboard('4321');
    const { onChange } = await setup(clipboard.provider);
    clipboard.hide();

    await fireEvent(getInput(), 'focus');
    await flush();
    clipboard.show();
    await advance(800);

    expect(clipboard.provider.getString).toHaveBeenCalledTimes(2);
    expect(onChange).not.toHaveBeenCalled();
  });

  test('a new trigger replaces a pending follow-up, and a code is never applied twice', async () => {
    const clipboard = lateClipboard('1111');
    const { onChange, ref } = await setup(clipboard.provider);
    clipboard.copy('5678');
    clipboard.hide();
    await fireEvent(getInput(), 'focus');
    await flush();
    await advance(400);
    await toForeground();

    clipboard.show();
    await advance(400);
    expect(clipboard.provider.hasString).toHaveBeenCalledTimes(3);
    expect(onChange).not.toHaveBeenCalled();

    await advance(400);
    expect(onChange.mock.calls).toEqual([['5678']]);

    await act(() => ref.current?.clear());
    await fireEvent(getInput(), 'blur');
    await fireEvent(getInput(), 'focus');
    await flush();
    await advance(800);
    expect(onChange.mock.calls).toEqual([['5678'], ['']]);
  });

  test('blur cancels the follow-up', async () => {
    const clipboard = lateClipboard('4321');
    const { onChange } = await setup(clipboard.provider);
    clipboard.copy('5678');
    clipboard.hide();
    const timer = followUpTimer();
    await fireEvent(getInput(), 'focus');
    await flush();
    expect(timer.id()).toBeDefined();

    await fireEvent(getInput(), 'blur');
    clipboard.show();
    await advance(800);

    expect(timer.clear).toHaveBeenCalledWith(timer.id());
    expect(clipboard.provider.hasString).toHaveBeenCalledTimes(2);
    expect(onChange).not.toHaveBeenCalled();
  });

  test('a read that settles empty after a blur schedules no follow-up', async () => {
    let settle: (hasText: boolean) => void = () => {};
    const hasString = mock<() => Promise<boolean>>()
      .mockResolvedValueOnce(true)
      .mockImplementationOnce(() => new Promise((done) => (settle = done)));
    await setup({ getString: async () => '4321', hasString });
    const timer = followUpTimer();
    await fireEvent(getInput(), 'focus');
    await fireEvent(getInput(), 'blur');

    await act(async () => settle(false));
    await advance(800);

    expect(timer.id()).toBeUndefined();
    expect(hasString).toHaveBeenCalledTimes(2);
  });

  test('unmount cancels the follow-up', async () => {
    const clipboard = lateClipboard('4321');
    const { unmount } = await setup(clipboard.provider);
    clipboard.copy('5678');
    clipboard.hide();
    const timer = followUpTimer();
    await fireEvent(getInput(), 'focus');
    await flush();
    expect(timer.id()).toBeDefined();

    await unmount();
    clipboard.show();
    await advance(800);

    expect(timer.clear).toHaveBeenCalledWith(timer.id());
    expect(clipboard.provider.hasString).toHaveBeenCalledTimes(2);
  });

  test('a follow-up that finds nothing again schedules no other one', async () => {
    const clipboard = lateClipboard('4321');
    await setup(clipboard.provider);
    clipboard.hide();
    await fireEvent(getInput(), 'focus');
    await flush();

    await advance(800);
    await advance(10_000);

    // Mount (baseline), focus, its one follow-up.
    expect(clipboard.provider.hasString).toHaveBeenCalledTimes(3);
  });

  test('interval reads get no follow-up: intervalMs behaves as before', async () => {
    const clipboard = lateClipboard('4321');
    await setup({ ...clipboard.provider, intervalMs: 5000 });
    clipboard.hide();
    await fireEvent(getInput(), 'focus');
    await flush();
    await advance(800);
    expect(clipboard.provider.hasString).toHaveBeenCalledTimes(3);

    await advance(4200);
    expect(clipboard.provider.hasString).toHaveBeenCalledTimes(4);
    await advance(1000);
    expect(clipboard.provider.hasString).toHaveBeenCalledTimes(4);
    await advance(4000);
    expect(clipboard.provider.hasString).toHaveBeenCalledTimes(5);
  });
});

describe('device-android finding 1: window focus is one more trigger on Android', () => {
  /** Delivers the events to the `AppState` listeners that are subscribed, as React Native would. */
  const emit = async (...events: ('change' | 'focus')[]): Promise<void> => {
    await act(async () => {
      for (const event of events) emitAppState(event, 'active');
    });
    await flush();
  };
  const focusSubscriptions = () =>
    appStateSubscriptions()
      .filter(({ type }) => type === 'focus')
      .map(({ subscription }) => subscription);

  beforeEach(() => {
    jest.useFakeTimers();
    setPlatform('android');
  });
  afterEach(() => {
    mock.restore();
    jest.useRealTimers();
  });

  test('closing the notification shade reads the clipboard and applies a new code once', async () => {
    const clipboard = fakeClipboard('4321');
    const { onChange } = await setup(clipboard.provider);
    await fireEvent(getInput(), 'focus');
    await flush();

    clipboard.copy('Your code is 5678');
    await emit('focus');
    await emit('focus');

    expect(onChange.mock.calls).toEqual([['5678']]);
    expect(clipboard.provider.getString).toHaveBeenCalledTimes(3);
  });

  test('the baseline is never applied', async () => {
    const clipboard = fakeClipboard('4321');
    const { onChange } = await setup(clipboard.provider);
    await fireEvent(getInput(), 'focus');
    await flush();

    await emit('focus');

    expect(clipboard.provider.getString).toHaveBeenCalledTimes(3);
    expect(onChange).not.toHaveBeenCalled();
  });

  test('change to active and window focus together share one read and apply once', async () => {
    const clipboard = fakeClipboard('4321');
    const { onChange } = await setup(clipboard.provider);
    await fireEvent(getInput(), 'focus');
    await flush();

    clipboard.copy('5678');
    await emit('change', 'focus');

    expect(clipboard.provider.getString).toHaveBeenCalledTimes(3);
    expect(onChange.mock.calls).toEqual([['5678']]);
  });

  test('an empty read gets the one follow-up; unmount cancels it and removes the subscription', async () => {
    const clipboard = lateClipboard('4321');
    const { unmount } = await setup(clipboard.provider);
    await fireEvent(getInput(), 'focus');
    await flush();
    clipboard.copy('5678');
    clipboard.hide();
    const timer = followUpTimer();
    await emit('focus');
    expect(timer.id()).toBeDefined();

    await unmount();
    await advance(800);

    expect(timer.clear).toHaveBeenCalledWith(timer.id());
    expect(focusSubscriptions()).toHaveLength(1);
    expect(focusSubscriptions()[0]?.remove).toHaveBeenCalledTimes(1);
  });

  test('switching clipboard autofill off removes the subscription', async () => {
    const clipboard = fakeClipboard('4321');
    const { rerender } = await setup(clipboard.provider);

    await rerender(<OtpInput length={4} testID="otp" clipboardAutofill={false} />);

    expect(focusSubscriptions()[0]?.remove).toHaveBeenCalledTimes(1);
  });

  test('absent on iOS', async () => {
    setPlatform('ios');
    await setup(fakeClipboard('4321').provider);

    expect(focusSubscriptions()).toEqual([]);
    expect(AppState.addEventListener).toHaveBeenCalledWith('change', expect.any(Function));
  });
});
