# Forms (React web)

The component renders a real `<input>`, so it takes part in forms like any other field: it is
submitted under `name`, validated with `required` and `pattern`, reset with the form, and Enter
submits. The same rules for any DOM binding are in the core
[web forms recipe](../recipes/web-forms.md).

## Native forms

```tsx
import { OtpInput } from '@r5n/otp-react';

export function NativeForm() {
  return (
    <form method="post" action="/verify">
      <label htmlFor="otp">Verification code</label>
      <OtpInput id="otp" length={6} name="code" required autoSubmit />
      <button type="submit">Verify</button>
    </form>
  );
}
```

| Feature      | How it works                                                                                                                                                                                                                                                                                |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`       | The code is posted as `code=123456`.                                                                                                                                                                                                                                                        |
| `required`   | An empty field blocks submission. With a built-in charset, the binder also sets `pattern` (for example `[0-9]{6}`), so an incomplete code is invalid as well.                                                                                                                               |
| `autoSubmit` | After `onComplete`, `input.form.requestSubmit()` runs: native validation, `submit` handlers and React form actions run as for a click on the submit button. Where `requestSubmit` is missing (Safari before 16), a temporary hidden submit button is clicked instead, with the same effect. |
| `form`       | `form="checkout"` attaches the input to a form elsewhere on the page; `autoSubmit` submits that form.                                                                                                                                                                                       |
| Enter        | Submits the form natively, as in any text field. Right after `autoSubmit` has submitted a code, Enter does nothing until the value changes, so the code is not submitted twice. No other key is intercepted.                                                                                |
| Form reset   | A reset (a reset button, `form.reset()`, React 19 after an action) restores the first render's `defaultValue` (empty without one) through `setValue`, so `onChange` fires when the value changes.                                                                                           |

`autoSubmit` submits once per completion: correcting the last digit completes, and submits, again.
With a controlled `value`, it submits only once your `value` holds the complete code (see
[controlled values](api.md#controlled-values)). Keep the submit button for users who turn autofill
off or who dismissed an error.

## `onComplete` or `autoSubmit`

| Use          | When                                                                                      |
| ------------ | ----------------------------------------------------------------------------------------- |
| `autoSubmit` | The code is part of a form, with server-side handling or a form library's submit handler. |
| `onComplete` | You verify in JavaScript (a `fetch`, a mutation) without a form.                          |
| both         | `onComplete` runs first, then the form is submitted.                                      |

Verify in one place only: with both, an `onComplete` that sends the code and a `submit` handler
that sends it again make two requests. Allow one request at a time, because a corrected code
completes again while the first request is still running; the
[web forms recipe](../recipes/web-forms.md#the-rules) has the same rule for any binding.

## Clearing after a wrong code

With a controlled value, set it to `''` and set `error`. Changes the parent makes fire no
callbacks, and the input keeps focus:

```tsx
import { OtpInput } from '@r5n/otp-react';
import { useRef, useState } from 'react';
import { verifyCode } from './api';

export function ClearOnError() {
  const [code, setCode] = useState('');
  const [error, setError] = useState(false);
  const pending = useRef(false);

  return (
    <OtpInput
      length={6}
      value={code}
      error={error}
      errorMessage="That code is not right. Try again."
      onChange={(next) => {
        setCode(next);
        if (next !== '') setError(false);
      }}
      onComplete={async (complete) => {
        if (pending.current) return; // one request at a time
        pending.current = true;
        try {
          if (await verifyCode(complete)) return;
          setError(true);
          setCode('');
        } finally {
          pending.current = false;
        }
      }}
    />
  );
}
```

`error` sets `aria-invalid` on the input. `errorMessage` renders a `role="alert"` element after the
input that holds the message while `error` is set, and links it to the input with
`aria-describedby`. Turning `error` off when the user types again lets the next wrong code be
announced again. Pass `errorMessage` on every render (an empty string when you have no message), so
the alert element already exists when the message appears.

`setCode` runs synchronously in `onChange`; that is what lets `onComplete` fire. Uncontrolled,
call `ref.current?.clear()` instead, which fires `onChange('')`.

## Server actions (React 19)

`autoSubmit` calls `requestSubmit()`, which runs a React form action like a click on the submit
button. With Next.js App Router:

```ts
// actions.ts
'use server';

export interface VerifyState {
  readonly error?: string;
}

export async function verify(_previous: VerifyState, formData: FormData): Promise<VerifyState> {
  const code = formData.get('code');
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return { error: 'Enter all 6 digits.' };
  const valid = code === '123456'; // replace with your verification
  return valid ? {} : { error: 'That code is not right. Try again.' };
}
```

```tsx
// verify-form.tsx
'use client';

import { OtpInput } from '@r5n/otp-react';
import { useActionState, useState } from 'react';
import { type VerifyState, verify } from './actions';

const initialState: VerifyState = {};

export function VerifyForm() {
  const [state, formAction, isPending] = useActionState(verify, initialState);
  // The result whose error the user has started to correct.
  const [corrected, setCorrected] = useState<VerifyState>();
  return (
    <form action={formAction}>
      <label htmlFor="code">Verification code</label>
      <OtpInput
        id="code"
        length={6}
        name="code"
        autoSubmit
        readOnly={isPending}
        error={state.error !== undefined && corrected !== state}
        errorMessage={state.error ?? ''}
        onChange={(value) => {
          if (value !== '') setCorrected(state);
        }}
      />
      <button type="submit" disabled={isPending}>
        Verify
      </button>
    </form>
  );
}
```

When the action returns without throwing, React 19 resets the form's uncontrolled fields, and the
binder applies the reset: the code is empty again (`onChange('')` fires), ready for the next
attempt. The error stays until the user types; every result is a new object, so a second wrong code
shows, and announces, the message again. `readOnly` (not `disabled`) during the request keeps the
input focusable.

In tests with happy-dom 21, `requestSubmit()` reports the form itself as the submitter, so React
does not run the action; submit with a click on the submit button there. Browsers are not
affected.

## react-hook-form

```tsx
import { OtpInput } from '@r5n/otp-react';
import { Controller, useForm } from 'react-hook-form';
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
    setError('code', { message: 'That code is not right. Try again.' });
  });

  return (
    <form onSubmit={onSubmit}>
      <Controller
        control={control}
        name="code"
        rules={{
          required: 'Enter the code.',
          minLength: { value: 6, message: 'Enter all 6 digits.' },
        }}
        render={({ field, fieldState }) => (
          <OtpInput
            ref={field.ref}
            length={6}
            name={field.name}
            value={field.value}
            onChange={field.onChange}
            onBlur={field.onBlur}
            autoSubmit
            error={fieldState.error !== undefined}
            errorMessage={fieldState.error?.message ?? ''}
          />
        )}
      />
      <button type="submit">Verify</button>
    </form>
  );
}
```

`field.onChange` updates the form state synchronously, which confirms the controlled value, so
`autoSubmit` fires and the submission already sees the complete code. `ref={field.ref}` lets
react-hook-form focus the input after a failed validation.

## Formik

Formik validates the values of the last render. A submission triggered from `onComplete` (or by
`autoSubmit`) therefore validates the code without its last character, and a length rule rejects
it. Submit from an effect once the rendered value is complete instead:

```tsx
import { OtpInput } from '@r5n/otp-react';
import { useFormik } from 'formik';
import { useEffect } from 'react';
import { verifyCode } from './api';

export function FormikCode() {
  const formik = useFormik({
    initialValues: { code: '' },
    validate: ({ code }) => (code.length === 6 ? {} : { code: 'Enter all 6 digits.' }),
    onSubmit: async ({ code }, helpers) => {
      if (await verifyCode(code)) return;
      helpers.setFieldValue('code', '', false);
      helpers.setFieldError('code', 'That code is not right. Try again.');
    },
  });
  const { values, errors, touched, handleSubmit, submitForm, setFieldValue, setFieldTouched } =
    formik;

  useEffect(() => {
    if (values.code.length === 6) void submitForm();
  }, [values.code, submitForm]);

  return (
    <form onSubmit={handleSubmit}>
      <OtpInput
        length={6}
        name="code"
        value={values.code}
        onChange={(code) => void setFieldValue('code', code)}
        onBlur={() => void setFieldTouched('code')}
        error={touched.code === true && errors.code !== undefined}
        errorMessage={errors.code ?? ''}
      />
      <button type="submit">Verify</button>
    </form>
  );
}
```

## Password managers

By default (`passwordManagers="allow"`) password managers may offer to fill the field. That is
right for TOTP codes stored in 1Password, Bitwarden and others. For codes sent by SMS or email,
`passwordManagers="ignore"` adds the attributes that 1Password, LastPass, Bitwarden and Dashlane
read to skip the field. Browser SMS autofill (`autocomplete="one-time-code"`) is unaffected.
