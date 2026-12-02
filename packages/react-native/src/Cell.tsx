import { createContext, memo, type ReactElement, type ReactNode, useContext } from 'react';
import {
  type ColorValue,
  type StyleProp,
  StyleSheet,
  Text,
  type TextStyle,
  View,
  type ViewStyle,
} from 'react-native';
import type { OtpCellProps, OtpDecorationProps, OtpInputCellState } from './types';

/**
 * Cells and separators are decoration: the hidden input on top owns every touch and is the only
 * accessibility element (P4), so this layer ignores touches (a custom cell with `elevation` must
 * not steal taps on Android) and is hidden from VoiceOver and TalkBack.
 */
export const DECORATION_PROPS: OtpDecorationProps = Object.freeze({
  pointerEvents: 'none',
  accessibilityElementsHidden: true,
  importantForAccessibility: 'no-hide-descendants',
});

/**
 * Whether cells get the built-in look. Internal: the v7 wrapper turns it off under v7 style props,
 * which styled unstyled cells (C:S3-7).
 */
export const CellAppearance = createContext<'default' | 'none'>('default');

const styles = StyleSheet.create({
  cell: {
    // A preferred width that shrinks when the row is narrower: 8 cells and their gaps need 408 pt
    // at 44 pt, more than a 375 pt screen offers (C:S3-8). A `width` or `flex` in `cellStyle` wins.
    width: 44,
    flexShrink: 1,
    minHeight: 52,
    // The text is centred, so this only sets how much room a shrinking cell leaves its text.
    paddingHorizontal: 4,
    borderWidth: 1,
    borderRadius: 8,
    // Mid grey: at least 3:1 against both white and black (WCAG 1.4.11), as are the focus and error
    // colours below.
    borderColor: '#8E8E93',
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabled: { opacity: 0.5 },
  focused: { borderColor: '#007AFF' },
  error: { borderColor: '#FF3B30' },
  // React Native's default text colour is black in both colour schemes, so the built-in look sets
  // one that follows the scheme (D:#1); `cellTextStyle.color` wins.
  text: { fontSize: 24, fontWeight: '600', fontVariant: ['tabular-nums'], color: '#1C1C1E' },
  textDark: { color: '#FFFFFF' },
  separator: { minWidth: 8, alignItems: 'center', justifyContent: 'center' },
});

export interface CellProps extends OtpInputCellState {
  testID: string | undefined;
  cellStyle: StyleProp<ViewStyle>;
  filledCellStyle: StyleProp<ViewStyle>;
  focusedCellStyle: StyleProp<ViewStyle>;
  errorCellStyle: StyleProp<ViewStyle>;
  cellTextStyle: StyleProp<TextStyle>;
  placeholderTextColor: ColorValue;
  maxFontSizeMultiplier: number;
  /** The colour scheme is dark: the built-in text colour is white. */
  dark: boolean;
  renderCell: ((state: OtpInputCellState) => ReactNode) | undefined;
  cellProps: OtpCellProps | undefined;
}

/** One visual cell. Memoised on primitives, so typing re-renders only the cells that changed. */
export const Cell = memo(function Cell({
  testID,
  cellStyle,
  filledCellStyle,
  focusedCellStyle,
  errorCellStyle,
  cellTextStyle,
  placeholderTextColor,
  maxFontSizeMultiplier,
  dark,
  renderCell,
  cellProps,
  ...state
}: CellProps): ReactElement {
  const styled = useContext(CellAppearance) === 'default';
  if (renderCell) {
    return (
      <View {...cellProps} {...DECORATION_PROPS} testID={testID}>
        {renderCell(state)}
      </View>
    );
  }
  return (
    <View
      {...cellProps}
      {...DECORATION_PROPS}
      testID={testID}
      style={[
        styled && styles.cell,
        styled && state.isDisabled && styles.disabled,
        cellStyle,
        state.isFilled && filledCellStyle,
        state.isActive && [styled && styles.focused, focusedCellStyle],
        state.isError && [styled && styles.error, errorCellStyle],
      ]}
    >
      <Text
        style={[
          styled && styles.text,
          styled && dark && styles.textDark,
          cellTextStyle,
          state.isPlaceholder && { color: placeholderTextColor },
        ]}
        maxFontSizeMultiplier={maxFontSizeMultiplier}
        // Long codes at the largest text sizes: shrink the glyph to the cell instead of clipping it
        // (D:#4). `minimumFontScale` is iOS-only; Android uses its own minimum size.
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.5}
      >
        {state.displayChar}
      </Text>
    </View>
  );
});

interface SeparatorProps {
  groupIndex: number;
  style: StyleProp<ViewStyle>;
  renderSeparator: ((groupIndex: number) => ReactNode) | undefined;
}

/** Spacer between two groups; `groupIndex` is the group before it. */
export const Separator = memo(function Separator({
  groupIndex,
  style,
  renderSeparator,
}: SeparatorProps): ReactElement {
  return (
    <View {...DECORATION_PROPS} style={[styles.separator, style]}>
      {renderSeparator?.(groupIndex)}
    </View>
  );
});
