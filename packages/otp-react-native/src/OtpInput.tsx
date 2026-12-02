import {
  Fragment,
  forwardRef,
  type ReactElement,
  useEffect,
  useImperativeHandle,
  useMemo,
} from 'react';
import { StyleSheet, TextInput, useColorScheme, View } from 'react-native';
import { Cell, Separator } from './Cell';
import { forbiddenKeys, warnOnce, withoutKeys } from './dev';
import { CELL_MANAGED_PROPS } from './managedProps';
import type { OtpInputProps, OtpInputRef } from './types';
import { useOtpInput } from './useOtpInput';

const styles = StyleSheet.create({
  row: { alignItems: 'center', gap: 8 },
});

const DEFAULT_PLACEHOLDER_COLOUR = '#8E8E93';

/**
 * One-time code input: one hidden native `TextInput` over a row of visual cells, so the OS owns
 * typing, paste, SMS autofill and screen-reader focus, and the whole row is one touch target.
 *
 * @example
 * ```tsx
 * <OtpInput length={6} onComplete={(code) => verify(code)} autoFocus />
 * ```
 */
export const OtpInput = forwardRef<OtpInputRef, OtpInputProps>(function OtpInput(
  {
    style,
    cellStyle,
    focusedCellStyle,
    filledCellStyle,
    errorCellStyle,
    cellTextStyle,
    placeholderTextColor = DEFAULT_PLACEHOLDER_COLOUR,
    separatorStyle,
    renderCell,
    renderSeparator,
    cellProps,
    maxFontSizeMultiplier = 2,
    ...options
  },
  ref,
): ReactElement {
  const otp = useOtpInput(options);
  const { focus, blur, clear, setValue, getValue, isFocused } = otp;
  // The hidden input's own ref object, read on every access: no second ref to keep in sync (W:#22).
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
      get input() {
        return inputRef.current;
      },
    }),
    [focus, blur, clear, setValue, getValue, isFocused, inputRef],
  );
  const testID = otp.inputProps.testID;
  // Read once per input and passed down as a primitive, so the memoised cells re-render only when
  // the scheme changes (D:#1).
  const dark = useColorScheme() === 'dark';

  // Cells stay hidden from touches and screen readers whatever `cellProps` says (C:S3-6). Memoised,
  // so a stable `cellProps` keeps the cells memoised.
  const blocked = forbiddenKeys(cellProps, CELL_MANAGED_PROPS).join(', ');
  const safeCellProps = useMemo(
    () => withoutKeys(cellProps, blocked === '' ? [] : blocked.split(', ')),
    [cellProps, blocked],
  );
  useEffect(() => {
    if (!__DEV__ || blocked === '') return;
    warnOnce(
      `cellProps:${blocked}`,
      `cellProps.${blocked.split(', ').join(', cellProps.')} ignored: cells must stay hidden from ` +
        'touches and screen readers (C:S3-6).',
    );
  }, [blocked]);

  return (
    <View style={[styles.row, otp.rowStyle, style]}>
      {otp.cells.map((cell) => (
        <Fragment key={cell.index}>
          {cell.isFirstInGroup && cell.groupIndex > 0 ? (
            <Separator
              groupIndex={cell.groupIndex - 1}
              style={separatorStyle}
              renderSeparator={renderSeparator}
            />
          ) : null}
          <Cell
            {...cell}
            testID={testID === undefined ? undefined : `${testID}-cell-${cell.index}`}
            cellStyle={cellStyle}
            filledCellStyle={filledCellStyle}
            focusedCellStyle={focusedCellStyle}
            errorCellStyle={errorCellStyle}
            cellTextStyle={cellTextStyle}
            placeholderTextColor={placeholderTextColor}
            maxFontSizeMultiplier={maxFontSizeMultiplier}
            dark={dark}
            renderCell={renderCell}
            cellProps={safeCellProps}
          />
        </Fragment>
      ))}
      {/* Rendered last so it lies on top of the cells and receives every touch (#306, P1). */}
      <TextInput {...otp.inputProps} />
    </View>
  );
});
