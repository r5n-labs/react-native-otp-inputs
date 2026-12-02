# Forms and validation (React Native)

How to verify a code, react to a wrong one, offer a resend, and connect the input to form
libraries. The callback rules come from the core controller; the full statement is in
[callbacks](../core/concepts.md#callbacks-onchange-and-oncomplete).

## `onComplete` or a submit button

`onComplete(code)` fires right after `onChange` whenever the value becomes a different complete
code: the last digit typed, a whole code pasted or autofilled, `ref.setValue(code)`, clipboard
autofill, or a correction of a complete code. It does not fire for `defaultValue`, for the
values the parent sets by itself on a controlled `value`, or when the same complete code is entered
again. When the input is controlled, it waits for the next render: it fires once the parent has
accepted the code, as is or normalised (with the parent's value), and not if the parent keeps its
previous value (see [controlled or imperative](#controlled-or-imperative)).

- **Verify on complete** when the code is the only thing on the screen. Autofill then needs no tap
  at all.
- **Use a submit button** when the screen has other fields, or when verification costs something
  (rate limits, lockouts). Enable it when `value.length === length`.
- **Both** is common: verify on complete, and keep a button for users who dismissed an error.

Whichever you choose, guard against a second request while one is running. `onComplete` can fire
again while a request is pending, for example when the user corrects the last digit.

```tsx
import { useRef, useState } from 'react';
import { Button, View } from 'react-native';
import { OtpInput } from 'react-native-otp-inputs';
import { verifyCode } from './api';

export function VerifyWithButton() {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);

  const submit = async (value: string) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      await verifyCode(value);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  return (
    <View>
      <OtpInput length={6} value={code} onChange={setCode} onComplete={submit} disabled={busy} />
      <Button title="Verify" disabled={busy || code.length < 6} onPress={() => submit(code)} />
    </View>
  );
}
```

`disabled` makes the input non-editable while the request runs. It does not blur it; the keyboard
stays where it was.

## Controlled or imperative

There are two ways to change the value from outside, and they differ in whether callbacks fire:

| Change                       | `onChange` | `onComplete` | Use it for                                           |
| ---------------------------- | ---------- | ------------ | ---------------------------------------------------- |
| controlled `value` prop      | no         | no           | state you own: clearing, restoring, form libraries   |
| `ref.current.setValue(text)` | yes        | yes          | codes from outside sources: SMS APIs, a paste button |
| `ref.current.clear()`        | yes (`''`) | no           | clearing an uncontrolled input                       |
| `defaultValue`               | no         | no           | the initial value only                               |

A controlled parent that sets `value` itself (for example from an SMS API) must run its own
submit logic, because no callback fires. `ref.setValue()` on a controlled input fires `onChange`,
and `onComplete` once the parent accepts the code, as is or normalised.

A controlled input is **optimistic**: a user edit shows at once and fires `onChange`, and the next
render answers it. The parent can pass the new value back (accepted), pass a normalised version of
it (for example `next.toUpperCase()`, or the code without spaces), or keep its old value (rejected,
and the cells revert). `onComplete` waits for that answer: it fires once for an accepted or
normalised complete code, with the parent's value, and never for a rejected or incomplete one.
Hence:

- Update the state **synchronously inside `onChange`**: `onChange={setCode}`,
  `onChange={(next) => setCode(next.toUpperCase())}`, a reducer dispatch, or a form library's
  synchronous setter (react-hook-form's `field.onChange`, Formik's `setFieldValue`). For case
  alone, prefer the `casing` option, which needs no controlled parent.
- If the value reaches your state later (in `startTransition`, after an `await`, in a timer, or in a
  store that notifies asynchronously), the edit is reverted on screen and then re-applied, and
  `onComplete` can be lost. Keep such inputs **uncontrolled**: read the code in `onChange` and
  `onComplete`, and call `ref.setValue()` or `ref.clear()` when your asynchronous work is done.

```tsx
import { useRef } from 'react';
import { OtpInput, type OtpInputRef } from 'react-native-otp-inputs';
import { verifyCode } from './api';

export function UncontrolledWithAsyncState({ save }: { save: (code: string) => Promise<void> }) {
  const ref = useRef<OtpInputRef>(null);
  return (
    <OtpInput
      ref={ref}
      length={6}
      onChange={(code) => void save(code)}
      onComplete={async (code) => {
        if (!(await verifyCode(code))) ref.current?.clear();
      }}
    />
  );
}
```

## Clearing after a wrong code

Clear the value and set `error`. The input keeps focus and the keyboard stays open, so the user
can type again at once; `onComplete` fires again for the next complete code, even the same one.

```tsx
import { useState } from 'react';
import { Text, View } from 'react-native';
import { OtpInput } from 'react-native-otp-inputs';
import { verifyCode } from './api';

export function ClearOnWrongCode() {
  const [code, setCode] = useState('');
  const [error, setError] = useState(false);

  return (
    <View>
      <OtpInput
        length={6}
        value={code}
        error={error}
        accessibilityTexts={{ error: 'Wrong code. Try again.' }}
        onChange={(next) => {
          setCode(next);
          if (next !== '') setError(false);
        }}
        onComplete={async (complete) => {
          if (await verifyCode(complete)) return;
          setError(true);
          setCode('');
        }}
      />
      {error ? <Text accessibilityLiveRegion="polite">Wrong code. Try again.</Text> : null}
    </View>
  );
}
```

`error` turning on is announced to VoiceOver and TalkBack with `accessibilityTexts.error`
(default "Incorrect code"). The visible message carries `accessibilityLiveRegion` for Android
users who navigate away from the field.

With an uncontrolled input, call `ref.current?.clear()` instead of `setCode('')`. It fires
`onChange('')`, so keep that in mind if `onChange` clears your error state.

## Resending a code

```tsx
import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { OtpInput, type OtpInputRef } from 'react-native-otp-inputs';
import { resendCode, verifyCode } from './api';

const RESEND_AFTER_SECONDS = 30;

export function VerifyWithResend() {
  const ref = useRef<OtpInputRef>(null);
  const [secondsLeft, setSecondsLeft] = useState(RESEND_AFTER_SECONDS);

  useEffect(() => {
    if (secondsLeft === 0) return;
    const timer = setTimeout(() => setSecondsLeft((seconds) => seconds - 1), 1000);
    return () => clearTimeout(timer);
  }, [secondsLeft]);

  const resend = async () => {
    await resendCode();
    ref.current?.clear();
    ref.current?.focus();
    setSecondsLeft(RESEND_AFTER_SECONDS);
  };

  return (
    <View>
      <OtpInput ref={ref} length={6} autoFocus onComplete={verifyCode} />
      <Pressable accessibilityRole="button" disabled={secondsLeft > 0} onPress={resend}>
        <Text>{secondsLeft > 0 ? `Resend code in ${secondsLeft} s` : 'Resend code'}</Text>
      </Pressable>
    </View>
  );
}
```

If you use [clipboard autofill](autofill-and-clipboard.md#clipboard-autofill), a code copied
before the resend is not applied again: each clipboard text is considered once.

## react-hook-form

Wrap the input in a `Controller`. `field.onChange` updates the form value synchronously, so
`handleSubmit` in `onComplete` sees the complete code.

```tsx
import { Controller, useForm } from 'react-hook-form';
import { Button, Text, View } from 'react-native';
import { OtpInput } from 'react-native-otp-inputs';
import { verifyCode } from './api';

interface CodeForm {
  code: string;
}

export function HookFormCode() {
  const { control, handleSubmit, setError, resetField } = useForm<CodeForm>({
    defaultValues: { code: '' },
  });

  const onSubmit = handleSubmit(async ({ code }) => {
    if (await verifyCode(code)) return;
    resetField('code');
    setError('code', { message: 'Wrong code. Try again.' });
  });

  return (
    <View>
      <Controller
        control={control}
        name="code"
        rules={{ required: true, minLength: 6 }}
        render={({ field, fieldState }) => (
          <>
            <OtpInput
              ref={field.ref}
              length={6}
              value={field.value}
              onChange={field.onChange}
              onBlur={field.onBlur}
              onComplete={() => onSubmit()}
              error={fieldState.error !== undefined}
            />
            {fieldState.error?.message ? <Text>{fieldState.error.message}</Text> : null}
          </>
        )}
      />
      <Button title="Verify" onPress={() => onSubmit()} />
    </View>
  );
}
```

`ref={field.ref}` lets react-hook-form focus the input when validation fails: `OtpInputRef` has
`focus()`.

## Formik

`setFieldValue` updates Formik's state synchronously, so `onComplete` fires. But `submitForm()`
reads the values from a reference that Formik updates in an effect, after `onComplete` has run:
called inside `onComplete`, it validates the code without its last digit, and a length rule rejects
it (checked with Formik 2.4). Submit from an effect once the rendered value is complete, or from a
button:

```tsx
import { useFormik } from 'formik';
import { useEffect } from 'react';
import { Button, Text, View } from 'react-native';
import { OtpInput } from 'react-native-otp-inputs';
import { verifyCode } from './api';

export function FormikCode() {
  const formik = useFormik({
    initialValues: { code: '' },
    validate: ({ code }) => (code.length === 6 ? {} : { code: 'Enter all 6 digits' }),
    onSubmit: async ({ code }, helpers) => {
      if (await verifyCode(code)) return;
      helpers.setFieldValue('code', '', false);
      helpers.setFieldError('code', 'Wrong code. Try again.');
    },
  });
  const { values, errors, touched, submitForm, setFieldValue, setFieldTouched } = formik;

  useEffect(() => {
    if (values.code.length === 6) void submitForm();
  }, [values.code, submitForm]);

  return (
    <View>
      <OtpInput
        length={6}
        value={values.code}
        onChange={(code) => void setFieldValue('code', code)}
        onBlur={() => void setFieldTouched('code')}
        error={touched.code === true && errors.code !== undefined}
      />
      {touched.code && errors.code ? <Text>{errors.code}</Text> : null}
      <Button title="Verify" onPress={() => void submitForm()} />
    </View>
  );
}
```

The effect runs once per change of `values.code`, so a complete code is submitted once.

## Validation rules

The input never holds invalid characters: `charset` filters every path (typing, paste, autofill,
`setValue`, `value`, `defaultValue`), so the only rule left to validate is completeness,
`value.length === length`. Server-side, validate the code again: the client filter is a
convenience, not a security boundary.
