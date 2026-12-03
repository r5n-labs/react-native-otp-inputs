/**
 * Fidelity guard of the `react-native` test double (`./react-native.ts`), checked by `tsc` only (it
 * has no runtime code). Each React Native package re-exports it from its own `test/conformance.ts`,
 * so the package's type check, and the compatibility run of `tools/compat-rn.ts`, compile it against
 * the `react-native` types that package resolves.
 *
 * The double exists because React Native cannot load under Bun, so nothing at run time compares it
 * with the real module. This file does it with types: every member the double provides must exist
 * in `typeof import('react-native')` and be assignable to the real member, so a signature that
 * React Native changes (or a member it removes) fails `bun run check`. The compatibility
 * script (`tools/compat-rn.ts`) runs that check against the real React Native types of the floor
 * and of the latest release, so the double cannot drift unnoticed from either.
 *
 * What types cannot show (behaviour, native events, the real `TextInput` bridge) is covered by the
 * device notes (`device-ios.md`, `device-android.md`), not here.
 */
import type { Component, ComponentProps, ComponentRef, JSXElementConstructor } from 'react';
import type * as Real from 'react-native';
import type * as Double from './react-native';

/** One reason a member of the double does not match React Native. */
interface Mismatch<Member, Reason extends string> {
  readonly member: Member;
  readonly reason: Reason;
}

/** The members of `Provided` that are missing from `RealType` or not assignable to its member. */
type Mismatches<Provided, RealType> = {
  [Key in keyof Provided]: Key extends keyof RealType
    ? [Provided[Key]] extends [RealType[Key]]
      ? never
      : Mismatch<Key, 'is not assignable to the member of react-native'>
    : Mismatch<Key, 'does not exist in react-native'>;
}[keyof Provided];

/** `true` when nothing mismatches; otherwise the mismatches, which then appear in the compiler error. */
type Conforms<Provided, RealType> = [Mismatches<Provided, RealType>] extends [never]
  ? true
  : Mismatches<Provided, RealType>;

// `JSXElementConstructor` is only usable with `any` props.
type AnyComponent = JSXElementConstructor<any>;

/** `true` when the double component accepts every prop the real component accepts. */
type Accepts<DoubleComponent extends AnyComponent, RealComponent extends AnyComponent> = [
  ComponentProps<RealComponent>,
] extends [ComponentProps<DoubleComponent>]
  ? true
  : Mismatch<'props', 'of the double do not accept every prop of the real component'>;

// Every export of the double is an export of react-native.
export const exportsExist: [Exclude<keyof typeof Double, keyof typeof Real>] extends [never]
  ? true
  : Mismatch<Exclude<keyof typeof Double, keyof typeof Real>, 'does not exist in react-native'> =
  true;

// The plain-object modules, member by member.
export const platform: Conforms<typeof Double.Platform, typeof Real.Platform> = true;
export const i18nManager: Conforms<typeof Double.I18nManager, typeof Real.I18nManager> = true;
export const keyboard: Conforms<typeof Double.Keyboard, typeof Real.Keyboard> = true;
export const accessibilityInfo: Conforms<
  typeof Double.AccessibilityInfo,
  typeof Real.AccessibilityInfo
> = true;
export const appState: Conforms<typeof Double.AppState, typeof Real.AppState> = true;
export const styleSheet: Conforms<
  Omit<typeof Double.StyleSheet, 'flatten'>,
  typeof Real.StyleSheet
> = true;
// `flatten` is compared by its parameters only: its return type differs between React Native's
// types (`T` in the 0.86 types, `... | null | undefined` in the strict 0.88 types), while the
// library and the tests only pass styles in.
export const flattenParameters: [Parameters<typeof Real.StyleSheet.flatten>] extends [
  Parameters<typeof Double.StyleSheet.flatten>,
]
  ? true
  : Mismatch<'flatten', 'does not accept every style that react-native accepts'> = true;

// The hook.
export const useColorScheme: [typeof Double.useColorScheme] extends [typeof Real.useColorScheme]
  ? true
  : Mismatch<'useColorScheme', 'is not assignable to the function of react-native'> = true;

// The components accept every prop the real ones accept.
export const view: Accepts<typeof Double.View, typeof Real.View> = true;
export const text: Accepts<typeof Double.Text, typeof Real.Text> = true;
export const pressable: Accepts<typeof Double.Pressable, typeof Real.Pressable> = true;
export const textInput: Accepts<typeof Double.TextInput, typeof Real.TextInput> = true;

/** The members the double's `TextInput` adds to a React component: its instance methods. */
type DoubleTextInputMethods = Omit<InstanceType<typeof Double.TextInput>, keyof Component>;

// The instance methods of the double's `TextInput` are those of the real instance (the type of a
// ref to `TextInput`, which is what `useOtpInput` holds).
export const textInputInstance: Conforms<
  DoubleTextInputMethods,
  ComponentRef<typeof Real.TextInput>
> = true;
