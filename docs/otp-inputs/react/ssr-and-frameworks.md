# Server rendering and frameworks (React web)

`@r5n/otp-react` renders on the server without a DOM and hydrates without a mismatch. Its entry
point starts with `'use client'`, so React Server Components treat it as a client component.

## What the server renders

For `<OtpInput length={6} name="code" defaultValue="1" />`:

```html
<div data-otp-root="" dir="ltr" style="position:relative">
  <div data-otp-slot="" data-index="0" data-filled="" data-first-in-group="" aria-hidden="true" style="pointer-events:none">1</div>
  <!-- more slots -->
  <input type="text" autoComplete="one-time-code" inputMode="numeric" data-otp-input="" style="..." aria-label="One-time code, 6 digits" name="code" value="1" />
</div>
```

- Slots show `defaultValue` or `value` already, so the first paint is correct.
- The input has `autocomplete`, `inputmode`, `name` and a label before hydration, so a form that
  is submitted before JavaScript loads still posts `code`.
- The `value` attribute is the first render's `defaultValue` (none without one), which a form
  reset restores. A controlled `value` is not rendered: the DOM binder writes the value after
  hydration, and adds `pattern`, `spellcheck`, `autocorrect`, `autocapitalize` and `enterkeyhint`
  at that point.
- The default `aria-label` is in the server markup even when a `<label>` names the input; it is
  removed after hydration, once the component has found the label.
- Text typed or autofilled into the input before hydration is kept: the binder applies it when it
  attaches, and `onChange` reports it. Before hydration it is invisible, because the input's text
  is transparent and the slots are not updated yet, so keep the code screen's JavaScript small.
- Rendering on the server logs no warnings: the layout effects fall back to `useEffect` when there
  is no `document`.

These points are covered by the package's tests (`renderToString` in a Node environment, then
`hydrateRoot` under `StrictMode` with no recoverable errors).

## Content Security Policy

With a strict policy (`style-src` without `'unsafe-inline'`), browsers ignore the `style`
attributes in server-rendered markup, so before hydration the input is not stacked over the slots.
React does not re-apply styles when it hydrates. The component does: after hydration, it writes its
functional styles through the CSSOM, which the policy does not block, to the root, the input, the
slots and the separators. It leaves alone any element that already has inline declarations, so your
own overrides are never replaced. Your own `style` and `inputProps.style` remain subject to the
policy: use classes for them. Pages rendered only on the client are not affected, because React
sets styles through the CSSOM there too.

## Next.js App Router

Props that are plain data can be passed from a Server Component directly:

```tsx
// app/verify/page.tsx
import { OtpInput } from '@r5n/otp-react';

export default function VerifyPage() {
  return (
    <form method="post" action="/api/verify">
      <OtpInput length={6} name="code" autoSubmit />
      <button type="submit">Verify</button>
    </form>
  );
}
```

Callbacks (`onChange`, `onComplete`, `render`, `renderSeparator`, `renderCaret`) are functions,
which a Server Component cannot pass to a client component. Put them in a client component of your
own:

```tsx
// app/verify/code-field.tsx
'use client';

import { OtpInput } from '@r5n/otp-react';

export function CodeField() {
  return (
    <OtpInput
      length={6}
      groups={[3, 3]}
      renderSeparator={() => '-'}
      onComplete={async (code) => {
        const response = await fetch('/api/verify', {
          method: 'POST',
          body: JSON.stringify({ code }),
        });
        if (response.ok) window.location.assign('/account');
      }}
    />
  );
}
```

Then render `<CodeField />` from the page. For client-side navigation, use `useRouter()` from
`next/navigation` inside `CodeField`.

Server actions work with `autoSubmit`; see [forms](forms.md#server-actions-react-19). The Pages
Router needs nothing special.

## Remix and React Router

Render the component in a route module; server rendering and hydration work as above. With a
`<Form>` from React Router, `autoSubmit` calls `requestSubmit()`, which React Router handles like a
click on the submit button:

```tsx
// illustrative: app/routes/verify.tsx (React Router 7)
import { OtpInput } from '@r5n/otp-react';
import { Form } from 'react-router';

export default function Verify() {
  return (
    <Form method="post">
      <OtpInput length={6} name="code" autoSubmit />
      <button type="submit">Verify</button>
    </Form>
  );
}
```

## Vite and other client-only apps

Nothing to configure. The package ships ES modules and CommonJS, with types for both.

## Astro and other islands

Render the component inside a React island that hydrates on the client
(`client:load` in Astro). Without hydration, the input is a plain text field: no slots update and
no code extraction happens.

## Hydration

- Server and client must render the same props. `defaultValue` is safe; a value that only exists on
  the client (from `localStorage`, for example) belongs in an effect that sets a controlled `value`
  after mount.
- The first snapshot is derived from the props alone, so the server render and the hydration
  render match, with no flash of different content.
- Labels that use ids should get them from `useId()`, so the server and client ids match. The
  `errorMessage` element gets its id from `useId()` as well.

```tsx
import { OtpInput } from '@r5n/otp-react';
import { useId } from 'react';

export function LabelledCode() {
  const id = useId();
  return (
    <>
      <label htmlFor={id}>Verification code</label>
      <OtpInput id={id} length={6} />
    </>
  );
}
```

## React versions

| Version              | Status                                                                                                                                                                                                                                                        |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| React 19.3           | The package's test suite runs on React 19.3 (happy-dom), including SSR, hydration and StrictMode, and CI's `React latest` job runs it on the latest React.                                                                                                    |
| React 19.0 and later | Supported (the peer range is `react >=19`). CI's `React floor` job runs the test suite (client, server rendering, hydration) and a type check of the sources on the newest React 19.0.x; tests of React 19.2 features such as `<Activity>` are skipped there. |
| React 18             | Not supported: the peer range excludes it and nothing tests it.                                                                                                                                                                                               |

`ref` works as on any React 19 component: the component uses `forwardRef`, which React 19 still
supports, so callback refs and object refs both work. The component reads the controller's snapshot
with `useSyncExternalStore`, so an edit and a controlled parent's state update made outside a
browser event (a timer or a promise) render together.

## StrictMode and `<Activity>`

In development, StrictMode runs every effect twice, and `<Activity mode="hidden">` cleans up the
effects of a hidden subtree. The component destroys its controller when its effects are cleaned
up and, when React runs them again for the same component, creates a fresh controller seeded with
the last value. Nothing is lost, and callbacks never fire twice. `onChange` may set parent state:
it runs from the input event, never during render.

## Several inputs on one page

Each `OtpInput` owns its own controller; instances never share state. Give each one its own `name`
(and `id` if you label it), and its own `onComplete`.
