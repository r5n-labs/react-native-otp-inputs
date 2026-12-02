import type { OtpCellManagedProp, OtpTextInputManagedProp } from './types';

/** Runtime list of `OtpTextInputManagedProp` (kept equal by the public API type test). */
export const TEXT_INPUT_MANAGED_PROPS = [
  'value',
  'defaultValue',
  'maxLength',
  'selection',
  'editable',
  'readOnly',
  'caretHidden',
  'contextMenuHidden',
  'pointerEvents',
  'selectTextOnFocus',
  'clearTextOnFocus',
  'inputMode',
] as const satisfies readonly OtpTextInputManagedProp[];

/** Runtime list of `OtpCellManagedProp` (kept equal by the public API type test). */
export const CELL_MANAGED_PROPS = [
  'children',
  'style',
  'testID',
  'pointerEvents',
  'aria-hidden',
  'accessible',
  'accessibilityElementsHidden',
  'importantForAccessibility',
] as const satisfies readonly OtpCellManagedProp[];
