# Headless hook: `useOtpInput`

`useOtpInput` is `OtpInput` without its layout: the same state, callbacks, autofill, clipboard
support and accessibility, but you render the row, the cells and the hidden `TextInput`. Use it
when `renderCell` is not enough, for example for cells in an unusual structure, a component that
must expose its own ref type, or a design system that already has its own cell component.

## The contract

1. Render a container `View` with `rowStyle` (or your own row style).
2. Render your cells inside it and spread `decorationProps` on every cell and separator, or on one
   view that wraps them all. It holds `pointerEvents="none"`, `accessibilityElementsHidden` and
   `importantForAccessibility="no-hide-descendants"`, so the cells never take a tap and screen
   readers see only the input. `OtpInput` does this for you; the hook cannot, because it does not
   render the cells.
3. Render `<TextInput {...inputProps} />` **last** inside the same container. Its style is
   absolutely positioned with zero insets, so it covers the container and receives every tap, long
   press, paste and autofill. Do not override its style, `value`, `maxLength` or event handlers;
   pass extra input props through the `textInputProps` option instead.
4. Render `displayChar` in the cells, not `char`, to honour `mask` and `placeholder`.

## A complete example

A code input whose cells are a single pill with dividers, exposing the standard ref:

```tsx
// pill-otp-input.tsx
import { forwardRef, useImperativeHandle } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import {
  type OtpInputCellState,
  type OtpInputRef,
  type UseOtpInputOptions,
  useOtpInput,
} from 'react-native-otp-inputs';

function PillCell({ cell, last }: { cell: OtpInputCellState; last: boolean }) {
  return (
    <View style={[styles.cell, !last && styles.divider, cell.isActive && styles.active]}>
      <Text style={[styles.text, cell.isPlaceholder && styles.placeholder]}>
        {cell.displayChar}
      </Text>
    </View>
  );
}

export const PillOtpInput = forwardRef<OtpInputRef, UseOtpInputOptions>(
  function PillOtpInput(options, ref) {
    const otp = useOtpInput({ placeholder: '·', ...options });
    const { focus, blur, clear, setValue, getValue, isFocused } = otp;
    const inputRef = otp.inputProps.ref;
    useImperativeHandle(
      ref,
      () => ({
        focus,
        blur,
        clear,
        setValue,
        getValue,
        isFocused,
        // A getter: the native input is attached after this runs and detached on unmount.
        get input() {
          return inputRef.current;
        },
      }),
      [focus, blur, clear, setValue, getValue, isFocused, inputRef],
    );

    return (
      <View style={[otp.rowStyle, styles.pill, otp.snapshot.isFocused && styles.pillFocused]}>
        <View {...otp.decorationProps} style={styles.cells}>
          {otp.cells.map((cell) => (
            <PillCell key={cell.index} cell={cell} last={cell.index === otp.cells.length - 1} />
          ))}
        </View>
        <TextInput {...otp.inputProps} />
      </View>
    );
  },
);

const styles = StyleSheet.create({
  pill: { borderRadius: 16, borderWidth: 1, borderColor: '#C7C7CC', overflow: 'hidden' },
  pillFocused: { borderColor: '#0A84FF' },
  cells: { flexDirection: 'row' },
  cell: { width: 44, height: 56, alignItems: 'center', justifyContent: 'center' },
  divider: { borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: '#C7C7CC' },
  active: { backgroundColor: '#E5F0FF' },
  text: { fontSize: 24, fontWeight: '600' },
  placeholder: { color: '#AEAEB2' },
});
```

Use it like `OtpInput`:

```tsx
import { useRef } from 'react';
import type { OtpInputRef } from 'react-native-otp-inputs';
import { verifyCode } from './api';
import { PillOtpInput } from './pill-otp-input';

export function PillScreen() {
  const ref = useRef<OtpInputRef>(null);
  return (
    <PillOtpInput
      ref={ref}
      length={6}
      autoFocus
      onComplete={async (code) => {
        if (!(await verifyCode(code))) ref.current?.clear();
      }}
    />
  );
}
```

`otp.snapshot.isFocused` gives the focus state for the container style. The ref methods are
stable (they change only if React replaces the controller), so the `useImperativeHandle`
dependencies above do not cause extra work.

`otp.input` is the hidden native `TextInput` (`OtpTextInputRef | null`) once `inputProps` is
rendered, the same instance as `inputProps.ref.current`, and `null` before mount and after
unmount. Expose it as a getter, as above, rather than copying `otp.input` or spreading `otp` into
the handle: a copy keeps the value from the moment it was made, which is `null` during the first
render.

## When the input cannot cover the cells

If the hidden input must live elsewhere (for example the cells are inside a scroll view and the
input is not), wrap the cells in a `Pressable` with `pressableProps`. A press then focuses the
input; it is a no-op while `disabled`, and the `Pressable` stays out of the accessibility tree.

```tsx
import { Pressable, Text, TextInput, View } from 'react-native';
import { useOtpInput } from 'react-native-otp-inputs';

export function DetachedInput() {
  const otp = useOtpInput({ length: 4 });
  return (
    <View>
      <Pressable {...otp.pressableProps}>
        <View {...otp.decorationProps} style={{ flexDirection: 'row', gap: 8 }}>
          {otp.cells.map((cell) => (
            <Text key={cell.index}>{cell.displayChar || '_'}</Text>
          ))}
        </View>
      </Pressable>
      <View style={{ height: 1 }}>
        <TextInput {...otp.inputProps} />
      </View>
    </View>
  );
}
```

You lose the long-press Paste menu on the cells, because the system menu belongs to the native
field. Prefer the covering layout whenever possible.

## Reading the state

| Field                 | Use                                                                   |
| --------------------- | --------------------------------------------------------------------- |
| `cells`               | one [`OtpInputCellState`](api.md#otpinputcellstate) per cell          |
| `decorationProps`     | `OtpDecorationProps` to spread on cells and separators                |
| `snapshot.value`      | the current code                                                      |
| `snapshot.isComplete` | the code has `length` characters                                      |
| `snapshot.isFocused`  | the hidden input has focus                                            |
| `snapshot.selection`  | caret or range, in characters                                         |
| `controller`          | the [core controller](../core/api.md#otpcontroller), for advanced use |
| `input`               | the hidden native `TextInput`, `null` before mount                    |

The full list is in the [API reference](api.md#useotpinput).
