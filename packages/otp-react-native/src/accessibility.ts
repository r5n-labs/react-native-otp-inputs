import type { ResolvedOtpOptions } from '@r5n/otp-core';
import { useEffect, useRef } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';
import type { OtpInputAccessibilityTexts } from './types';

const DEFAULT_COMPLETE = 'Code complete';
const DEFAULT_ERROR = 'Incorrect code';

/** Resolves an announcement text: `undefined` falls back to the default, `false`/`''` disable it. */
export const announcementText = (
  text: string | false | undefined,
  fallback: 'complete' | 'error',
): string => {
  if (text === undefined) return fallback === 'complete' ? DEFAULT_COMPLETE : DEFAULT_ERROR;
  return text === false ? '' : text;
};

/**
 * Default accessible name of the hidden input, for example "One-time code, 6 digits" (scenario 31;
 * the same wording as `@r5n/otp-react`, W:#20). Never the test ID (v7 used it, so screen readers
 * said "otpInput-0", G10).
 */
export const defaultLabel = ({ length, charset }: ResolvedOtpOptions): string => {
  const unit = charset === 'numeric' ? 'digit' : charset === 'alphabetic' ? 'letter' : 'character';
  return `One-time code, ${length} ${unit}${length === 1 ? '' : 's'}`;
};

/**
 * Accessibility value of the hidden input. React Native has no "invalid" state (`rn-platform.md`
 * Q7), so the error is part of the text. Characters are separated by spaces so they are read one
 * by one; a masked value only reports progress, never the characters.
 */
export const valueText = (
  value: string,
  length: number,
  masked: boolean,
  error: string,
  texts: OtpInputAccessibilityTexts | undefined,
): string => {
  const chars = Array.from(value);
  const progress =
    texts?.progress?.(chars.length, length) ?? `${chars.length} of ${length} entered`;
  const spoken = masked || chars.length === 0 ? progress : `${chars.join(' ')}, ${progress}`;
  return error === '' ? spoken : `${error}, ${spoken}`;
};

/**
 * The hidden input's `accessibilityValue`.
 *
 * - iOS: VoiceOver reads it in place of the field's text, so a masked code reports only progress.
 * - Android: React Native appends the value text to the field's `contentDescription`, which
 *   TalkBack reads together with the field's own text. Progress there would be read twice and
 *   rewritten on every keystroke (W:#8), so only the error is reported. The value is always an
 *   object: when it went from `{ text: error }` back to `undefined` as the error cleared, React
 *   Native left the content description empty and TalkBack lost the field's name (a plain
 *   `TextInput` does the same, on React Native 0.86 and 0.88). `{ text: '' }` keeps the name.
 */
export const accessibilityValue = (
  value: string,
  length: number,
  masked: boolean,
  error: string,
  texts: OtpInputAccessibilityTexts | undefined,
): { text: string } => {
  if (Platform.OS !== 'android') return { text: valueText(value, length, masked, error, texts) };
  return { text: error };
};

/**
 * Announces `text` to VoiceOver/TalkBack; a no-op for an empty text. Queued on iOS, so it follows
 * the echo of the last typed character instead of cutting it off or being dropped (W:#17). `queue`
 * is iOS-only: on Android React Native ignores the options and announces the text.
 */
export const announce = (text: string): void => {
  if (text === '') return;
  AccessibilityInfo.announceForAccessibilityWithOptions(text, { queue: true });
};

/** Announces `text` when `active` turns on after mount (not on mount, not while it stays on). */
export const useAnnounceOnRise = (active: boolean, text: string): void => {
  const previous = useRef(active);
  useEffect(() => {
    if (active && !previous.current) announce(text);
    previous.current = active;
  }, [active, text]);
};
