# Styling (React Native)

The cells are plain `View`s with a `Text` inside, drawn under an invisible `TextInput`. You style
them with props for each state, or replace their content with `renderCell`. The hidden input's
own style cannot be changed (it would stop receiving touches or autofill); see
[hidden input](api.md#hidden-input).

## States and precedence

| State   | Prop               | When                                               |
| ------- | ------------------ | -------------------------------------------------- |
| any     | `cellStyle`        | always                                             |
| filled  | `filledCellStyle`  | the cell holds a character                         |
| focused | `focusedCellStyle` | the input is focused and the caret is on this cell |
| error   | `errorCellStyle`   | `error` is set (every cell)                        |

Later rows win: an active, filled cell with `error` shows the error style. The built-in look is a
grey 1 pt border, a blue border on the active cell, a red border with `error`, and half opacity
with `disabled`; exact values are in the [API reference](api.md#styling). Your styles are merged
over it, so you only override what you need.

```tsx
import { StyleSheet } from 'react-native';
import { OtpInput } from 'react-native-otp-inputs';

export function StyledCode() {
  return (
    <OtpInput
      length={6}
      cellStyle={styles.cell}
      filledCellStyle={styles.filled}
      focusedCellStyle={styles.focused}
      errorCellStyle={styles.error}
      cellTextStyle={styles.text}
    />
  );
}

const styles = StyleSheet.create({
  cell: { width: 48, height: 56, borderRadius: 12, borderColor: '#C7C7CC', borderWidth: 1 },
  filled: { borderColor: '#3A3A3C' },
  focused: { borderColor: '#0A84FF', borderWidth: 2 },
  error: { borderColor: '#FF453A', backgroundColor: '#FFF2F1' },
  text: { fontSize: 28, color: '#1C1C1E' },
});
```

### The focused cell

`focusedCellStyle` applies to the active cell only, and only while the input has focus. The active
cell is the one after the last character; once the code is complete it is the last cell, so a
complete, focused code keeps one highlighted cell. To highlight the whole row while focused, use
`renderCell` and `isActive`, or track focus with `onFocus` and `onBlur` and change `style`.

A layout-changing focused style (for example a thicker border) is safe: the input never moves
focus between cells, so the keyboard does not flicker as in v7.

### Underlined cells

```tsx
import { StyleSheet } from 'react-native';
import { OtpInput } from 'react-native-otp-inputs';

export function UnderlinedCode() {
  return (
    <OtpInput
      length={4}
      cellStyle={styles.cell}
      filledCellStyle={styles.filled}
      focusedCellStyle={styles.focused}
    />
  );
}

const styles = StyleSheet.create({
  cell: { borderWidth: 0, borderBottomWidth: 2, borderRadius: 0, borderColor: '#C7C7CC' },
  filled: { borderColor: '#1C1C1E' },
  focused: { borderColor: '#0A84FF' },
});
```

## Size and layout

By default cells are 44 pt wide and at least 52 pt high, and the row has `gap: 8`. The width is a
preference: cells shrink (`flexShrink: 1`) when the row is narrower, so a code of 8 fits a 375 pt
screen. A `width` or `flex` in `cellStyle` replaces it. For a row that fills the available width,
let the cells flex:

```tsx
import { StyleSheet } from 'react-native';
import { OtpInput } from 'react-native-otp-inputs';

export function FullWidthCode() {
  return <OtpInput length={6} style={styles.row} cellStyle={styles.cell} />;
}

const styles = StyleSheet.create({
  row: { alignSelf: 'stretch', gap: 6 },
  cell: { flex: 1, aspectRatio: 0.8 },
});
```

Long codes need room for large text too: the cell text scales up to 200% by default, and at that
size 7 or more cells on a narrow screen get narrow. The text then shrinks to fit its cell
(`adjustsFontSizeToFit`, down to half size on iOS) instead of being clipped, so it gets smaller
than the user asked for. Test with the largest text setting, then lower `maxFontSizeMultiplier` or
reduce `cellTextStyle`'s `fontSize` if needed (see [font scaling](#font-scaling)).

The hidden input always covers the whole row (cells, gaps and padding), so any press on the row
focuses it and a long press opens the Paste menu there. Rotation and width changes need no extra
code because the input is laid out with the row.

## Placeholder and mask

```tsx
import { OtpInput } from 'react-native-otp-inputs';

export function PlaceholderAndMask() {
  return (
    <>
      <OtpInput length={6} placeholder="000000" placeholderTextColor="#AEAEB2" />
      <OtpInput length={4} placeholder="-" />
      <OtpInput length={4} mask />
      <OtpInput length={4} mask="*" />
    </>
  );
}
```

A placeholder with exactly `length` characters is spread over the cells; any other string is shown
in each empty cell. `placeholderTextColor` takes any `ColorValue`, including `PlatformColor`.
`mask` only changes what the cells show (`mask=""` shows the characters); see
[masked codes](accessibility.md#masked-codes) for what screen readers hear.

## Custom cells with `renderCell`

`renderCell` replaces what is inside each cell. It receives an
[`OtpInputCellState`](api.md#otpinputcellstate) of primitives, and the cell styles are no longer
applied, so your content sizes itself. Render `displayChar` (not `char`) to keep `mask` and
`placeholder` working. Define the function outside the component, or with `useCallback`, so the
memoised cells skip re-rendering.

```tsx
import { useEffect, useRef } from 'react';
import { AccessibilityInfo, Animated, StyleSheet, Text, View } from 'react-native';
import { OtpInput, type OtpInputCellState } from 'react-native-otp-inputs';

function Caret() {
  const opacity = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    let blink: Animated.CompositeAnimation | undefined;
    let cancelled = false;
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (reduce || cancelled) return;
      blink = Animated.loop(
        Animated.sequence([
          Animated.timing(opacity, { toValue: 0, duration: 500, useNativeDriver: true }),
          Animated.timing(opacity, { toValue: 1, duration: 500, useNativeDriver: true }),
        ]),
      );
      blink.start();
    });
    return () => {
      cancelled = true;
      blink?.stop();
    };
  }, [opacity]);
  return <Animated.View style={[styles.caret, { opacity }]} />;
}

function renderCell(cell: OtpInputCellState) {
  return (
    <View style={[styles.cell, cell.isActive && styles.active, cell.isError && styles.error]}>
      {cell.isActive && !cell.isFilled ? (
        <Caret />
      ) : (
        <Text style={[styles.text, cell.isPlaceholder && styles.placeholder]}>
          {cell.displayChar}
        </Text>
      )}
    </View>
  );
}

export function CustomCells() {
  return <OtpInput length={6} renderCell={renderCell} />;
}

const styles = StyleSheet.create({
  cell: {
    width: 44,
    height: 56,
    borderRadius: 10,
    backgroundColor: '#F2F2F7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  active: { backgroundColor: '#E5F0FF' },
  error: { backgroundColor: '#FFE5E3' },
  text: { fontSize: 26, fontWeight: '600' },
  placeholder: { color: '#AEAEB2' },
  caret: { width: 2, height: 28, backgroundColor: '#0A84FF' },
});
```

Cells never receive touches (`pointerEvents="none"`) and are hidden from screen readers, so a
custom cell cannot steal a tap from the input, also not with `elevation` on Android. Set
`maxFontSizeMultiplier` on your own `Text` elements; the `maxFontSizeMultiplier` prop applies only
to default cells. If you need a different structure altogether (cells in two rows, a keypad of
your own), use the [headless hook](headless-hook.md).

## Groups and separators

`groups` splits the cells into visual groups; a spacer is rendered between groups. Style it with
`separatorStyle` and fill it with `renderSeparator`, which receives the index of the group before
it.

```tsx
import { StyleSheet, Text } from 'react-native';
import { OtpInput } from 'react-native-otp-inputs';

export function GroupedCode() {
  return (
    <OtpInput
      length={6}
      groups={[3, 3]}
      separatorStyle={styles.separator}
      renderSeparator={() => <Text style={styles.dash}>-</Text>}
    />
  );
}

const styles = StyleSheet.create({
  separator: { minWidth: 16 },
  dash: { fontSize: 24, color: '#8E8E93' },
});
```

`groups` must add up to `length`. When both change at runtime, change them in the same render.

## Direction and right-to-left apps

Codes read left to right, also in Arabic, Hebrew or Persian interfaces, so the row defaults to
`direction="ltr"` even when `I18nManager.isRTL` is true. The value is always stored in reading
order and nothing is reversed.

| `direction`       | Row layout                                   |
| ----------------- | -------------------------------------------- |
| `'ltr'` (default) | first character on the left, in every locale |
| `'rtl'`           | first character on the right                 |
| `'auto'`          | follows `I18nManager.isRTL`                  |

`direction` sets the Yoga `direction` style of the row, which only mirrors the cells. Arabic-Indic
and Extended Arabic-Indic digits typed on an Arabic or Persian keyboard are converted to ASCII
digits. On the iOS Simulator and the Android emulator, `direction="rtl"` put the first character
in the right-most cell and kept the value in reading order; right-to-left apps
(`I18nManager.isRTL`) were not checked on a device.

## Font scaling

Default cells scale their text with the system font size up to `maxFontSizeMultiplier` (default `2`,
the 200% that WCAG 1.4.4 asks for). Their height grows with the text (`minHeight: 52`); their width
stays at 44 pt or less. With 7 or more cells on a narrow screen, the largest sizes no longer fit,
and each cell shrinks its text to fit (`adjustsFontSizeToFit` with one line; on iOS down to half
size, on Android to the platform's minimum). On the iOS Simulator, before that change, 6 cells were
readable at the largest accessibility size and 8 clipped their digits. With the change, on the
Android emulator at 2x font scale, 8 cells fit and 10 cells shrank their digits and stayed legible.
Give long codes more room in `cellStyle`, use a smaller `fontSize`, or lower the multiplier. If you
set a fixed `height`, leave room for the largest scale. The hidden input does not scale its
(invisible) text.

## Theming and dark mode

The default cells use a mid grey border that is visible on light and dark backgrounds, and a text
colour that follows the system colour scheme: `#1C1C1E` in light mode, white in dark mode. React
Native's own default text colour is black in both, which made the digits invisible on dark
backgrounds; the scheme-aware colour showed white digits in dark mode on the Android emulator. The
placeholder (`#8E8E93`) reads on both.

If your app's theme does not follow the system scheme (a dark app on a phone set to light mode, or
the reverse), set the colours yourself; `cellTextStyle` wins over the built-in colour:

```tsx
import { StyleSheet } from 'react-native';
import { OtpInput } from 'react-native-otp-inputs';

// An app that is always dark, whatever the system setting.
export function AlwaysDarkCode() {
  return (
    <OtpInput
      length={6}
      cellStyle={styles.cell}
      cellTextStyle={styles.text}
      placeholderTextColor="#636366"
    />
  );
}

const styles = StyleSheet.create({
  cell: { borderColor: '#48484A', backgroundColor: '#1C1C1E' },
  text: { color: '#F2F2F7' },
});
```

For a theme that switches, derive the styles from `useColorScheme` (or your theme provider) and
pass them in:

```tsx
import { useMemo } from 'react';
import { StyleSheet, useColorScheme } from 'react-native';
import { OtpInput, type OtpInputProps } from 'react-native-otp-inputs';

const palettes = {
  light: {
    text: '#1C1C1E',
    border: '#C7C7CC',
    accent: '#007AFF',
    danger: '#FF3B30',
    muted: '#AEAEB2',
  },
  dark: {
    text: '#F2F2F7',
    border: '#48484A',
    accent: '#0A84FF',
    danger: '#FF453A',
    muted: '#636366',
  },
} as const;

export function ThemedOtpInput(props: OtpInputProps) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const styles = useMemo(() => {
    const colours = palettes[scheme];
    return {
      sheet: StyleSheet.create({
        cell: { borderColor: colours.border },
        focused: { borderColor: colours.accent },
        error: { borderColor: colours.danger },
        text: { color: colours.text },
      }),
      placeholder: colours.muted,
    };
  }, [scheme]);

  return (
    <OtpInput
      cellStyle={styles.sheet.cell}
      focusedCellStyle={styles.sheet.focused}
      errorCellStyle={styles.sheet.error}
      cellTextStyle={styles.sheet.text}
      placeholderTextColor={styles.placeholder}
      {...props}
    />
  );
}
```

On Android, the system may draw its autofill highlight over an autofilled field. The hidden input
is nearly transparent, so the tint should be practically invisible; this has not been checked on a
device. Only the app theme (`android:autofilledHighlight`) can change it.
