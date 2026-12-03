/**
 * Test double for `react-native`, registered by `./preload.ts`.
 *
 * `react-native` cannot load under Bun: its sources are Flow-typed and its entry point boots native
 * modules. This module implements only what the React Native packages of this repository (and
 * their tests) import, with the behaviour the tests rely on and no more. A package that needs
 * another member adds it here, with its entry in `./conformance.ts`:
 *
 * - `View`, `Text`, `TextInput` and `Pressable` render host elements with the names React Native
 *   Testing Library detects (`View`, `Text`, `TextInput`). `TextInput` is a class whose prototype
 *   holds spies for the instance methods the library calls, shared by every instance, as in the
 *   Jest preset's mock (`@react-native/jest-preset`). Nothing reaches a native view: the spies
 *   never change focus or text.
 * - `StyleSheet` follows React Native's behaviour. `Platform.OS` (iOS) and `I18nManager.isRTL`
 *   (false) are plain properties that tests assign (`test/helpers`); both return to those values
 *   before every test.
 * - `AppState` keeps a registry of listeners (`./native.ts` delivers events to it), and a
 *   subscription's `remove()` unsubscribes.
 * - `useColorScheme`, `AccessibilityInfo.announceForAccessibilityWithOptions` and `Keyboard.dismiss`
 *   are stubs, like the Jest preset's: `useColorScheme` does not subscribe to appearance changes,
 *   so a test re-renders after changing the scheme, and `dismiss` blurs nothing.
 *
 * What the double cannot show: native behaviour, the real `TextInput` bridge (events, selection,
 * autofill) and platform defaults. `./conformance.ts` checks every member against the real
 * `react-native` types in the compatibility runs, and the device notes (`device-ios.md`,
 * `device-android.md`) record what only a device proved.
 */
import { mock } from 'bun:test';
import { Component, createElement, type ReactElement } from 'react';
import type { PressableProps, StyleProp, TextInputProps, TextProps, ViewProps } from 'react-native';
import { type AppStateListener, appStateListeners, onReset } from './native';

export const View = (props: ViewProps): ReactElement => createElement('View', props);

export const Text = (props: TextProps): ReactElement => createElement('Text', props);

/**
 * Renders a host `View`, as React Native does: `accessible` and `focusable` default to true,
 * `disabled` goes into `accessibilityState`, and the host answers the responder question the way
 * Pressability does (a press is possible when `disabled` is false, or unset with an `onPress`).
 * `onPress` stays a prop of this component, where Testing Library finds it.
 */
export const Pressable = ({
  children,
  style,
  disabled,
  onPress,
  accessible,
  accessibilityState,
  focusable,
  ...rest
}: PressableProps): ReactElement => {
  const state = { pressed: false };
  return createElement(
    'View',
    {
      ...rest,
      style: typeof style === 'function' ? style(state) : style,
      accessible: accessible !== false,
      accessibilityState:
        disabled === undefined || disabled === null
          ? accessibilityState
          : { ...accessibilityState, disabled },
      focusable: focusable !== false,
      onStartShouldSetResponder: () =>
        disabled === undefined || disabled === null ? onPress != null : !disabled,
    },
    typeof children === 'function' ? children(state) : children,
  );
};

/** The instance methods of the real `TextInput` that the library calls. */
const textInputMethods = () => ({
  focus: mock((): void => {}),
  blur: mock((): void => {}),
  clear: mock((): void => {}),
  isFocused: mock((): boolean => false),
  setSelection: mock((_start: number, _end: number): void => {}),
});

type TextInputMethods = ReturnType<typeof textInputMethods>;

export class TextInput extends Component<TextInputProps> {
  declare focus: TextInputMethods['focus'];
  declare blur: TextInputMethods['blur'];
  declare clear: TextInputMethods['clear'];
  declare isFocused: TextInputMethods['isFocused'];
  declare setSelection: TextInputMethods['setSelection'];

  override render(): ReactElement {
    return createElement('TextInput', this.props);
  }
}
Object.assign(TextInput.prototype, textInputMethods());
onReset(() => {
  Object.assign(TextInput.prototype, textInputMethods());
});

/** Flattens nested style arrays like React Native; `undefined` for anything that is not an object. */
const flatten = <T>(style?: StyleProp<T>): T => {
  if (style === null || typeof style !== 'object') return undefined as T;
  if (!Array.isArray(style)) return style as T;
  const result: Record<string, unknown> = {};
  for (const entry of style) Object.assign(result, flatten(entry as StyleProp<T>));
  return result as T;
};

export const StyleSheet = {
  create: <T extends object>(styles: T): T => styles,
  // React Native types `flatten` as returning `T`, although a falsy style gives `undefined`.
  flatten,
};

export const Platform = { OS: 'ios' as 'ios' | 'android' | 'macos' | 'windows' | 'web' };
onReset(() => {
  Platform.OS = 'ios';
});

export const I18nManager = { isRTL: false };
onReset(() => {
  I18nManager.isRTL = false;
});

export const Keyboard = {
  dismiss: (): void => {},
};

// Typed with the two values that every supported React Native types accept (the strict types add
// `null`, the legacy ones `'unspecified'`), so the double conforms to both.
export const useColorScheme = mock((): 'light' | 'dark' => 'light');
onReset(() => {
  useColorScheme.mockReset();
  useColorScheme.mockImplementation(() => 'light');
});

const newAccessibilityInfo = () => ({
  announceForAccessibilityWithOptions: mock(
    (_announcement: string, _options: { queue?: boolean; priority?: 'low' | 'default' | 'high' }) =>
      undefined,
  ),
});

export const AccessibilityInfo = newAccessibilityInfo();
onReset(() => {
  Object.assign(AccessibilityInfo, newAccessibilityInfo());
});

const newAppState = () => ({
  addEventListener: mock((type: string, listener: (...args: never[]) => unknown) => {
    // React Native passes the new status to a `change` listener and nothing to the others.
    const subscribed = listener as AppStateListener;
    const listeners = appStateListeners.get(type) ?? new Set();
    listeners.add(subscribed);
    appStateListeners.set(type, listeners);
    return { remove: mock((): void => void listeners.delete(subscribed)) };
  }),
});

export const AppState = newAppState();
onReset(() => {
  Object.assign(AppState, newAppState());
});
