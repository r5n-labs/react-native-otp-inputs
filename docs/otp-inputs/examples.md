# Examples

The four recordings in the READMEs, with the code that produced them. The React Native ones were
recorded in Expo Go on the iOS Simulator, the web one in Chromium; the code below is the whole
component, so you can paste it into a screen and see the same thing. Colours and sizes come from
the style sheets shown with each example.

| Example                                                   | Package                         | Shows                                           |
| --------------------------------------------------------- | ------------------------------- | ----------------------------------------------- |
| [Verify a phone](#verify-a-phone)                         | [`react-native-otp-inputs`][rn] | typing, the active cell, `onComplete`           |
| [A wrong code clears itself](#a-wrong-code-clears-itself) | [`react-native-otp-inputs`][rn] | the `error` state, `ref.clear()`                |
| [A masked PIN in groups](#a-masked-pin-in-groups)         | [`react-native-otp-inputs`][rn] | `groups`, `renderSeparator`, `mask`             |
| [Verify an email](#verify-an-email)                       | [`@r5n/otp-react`][react]       | the same field on the web, styled with `data-*` |

## React Native

The three screens share one style sheet and one set of cell styles. Put them in a module next to
the screens.

```tsx
import { StyleSheet } from 'react-native';

export const styles = StyleSheet.create({
  card: {
    width: '90%',
    backgroundColor: '#FFFFFF',
    borderRadius: 28,
    paddingVertical: 32,
    paddingHorizontal: 18,
    alignItems: 'center',
  },
  title: { fontSize: 24, fontWeight: '700', color: '#18181B' },
  subtitle: { marginTop: 6, fontSize: 15, color: '#71717A' },
  field: { marginTop: 28, marginBottom: 18 },
  status: { height: 22, fontSize: 16, fontWeight: '600', color: '#71717A' },
  ok: { color: '#16A34A' },
  bad: { color: '#DC2626' },
  dash: { width: 12, height: 3, borderRadius: 2, backgroundColor: '#A1A1AA', marginHorizontal: 8 },
  cell: {
    width: 44,
    height: 56,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: '#E4E4E7',
    backgroundColor: '#FAFAFA',
    marginHorizontal: 3,
  },
  filled: { backgroundColor: '#FFFFFF', borderColor: '#A1A1AA' },
  focused: { borderColor: '#2563EB', backgroundColor: '#EFF6FF' },
  error: { borderColor: '#DC2626', backgroundColor: '#FEF2F2' },
  cellText: { fontSize: 26, fontWeight: '600', color: '#18181B' },
});

export const cellStyles = {
  cellStyle: styles.cell,
  filledCellStyle: styles.filled,
  focusedCellStyle: styles.focused,
  errorCellStyle: styles.error,
  cellTextStyle: styles.cellText,
};
```

### Verify a phone

![Six cells fill one by one as digits are typed, then "Verified" appears](../assets/rn-basic.gif)

The input is uncontrolled. `onChange` fires for every edit, `onComplete` once when the code is
full, and the keyboard stays open.

```tsx
import { useState } from 'react';
import { Text, View } from 'react-native';
import { OtpInput } from 'react-native-otp-inputs';
import { cellStyles, styles } from './styles';

export function VerifyPhone() {
  const [verified, setVerified] = useState(false);
  return (
    <View style={styles.card}>
      <Text style={styles.title}>Verify your phone</Text>
      <Text style={styles.subtitle}>Enter the 6-digit code we texted you.</Text>
      <View style={styles.field}>
        <OtpInput
          length={6}
          autoFocus
          onChange={() => setVerified(false)}
          onComplete={() => setVerified(true)}
          {...cellStyles}
        />
      </View>
      <Text style={[styles.status, verified && styles.ok]}>{verified ? 'Verified' : ' '}</Text>
    </View>
  );
}
```

### A wrong code clears itself

![A wrong code turns the cells red with a message, the field clears, and the right code is accepted](../assets/rn-error.gif)

`error` colours the cells through `errorCellStyle`. The input stays uncontrolled, so `ref.clear()`
empties it; that fires `onChange('')` but never `onComplete`, which is why `onChange` leaves the
`wrong` status alone until the timer has run. The timer is cleared if the screen goes away first.

```tsx
import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { OtpInput, type OtpInputRef } from 'react-native-otp-inputs';
import { cellStyles, styles } from './styles';

type Status = 'idle' | 'wrong' | 'verified';

export function WrongCodeClears({ isRightCode }: { isRightCode: (code: string) => boolean }) {
  const ref = useRef<OtpInputRef>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [status, setStatus] = useState<Status>('idle');

  useEffect(() => () => clearTimeout(timer.current), []);

  function onComplete(code: string): void {
    if (isRightCode(code)) {
      setStatus('verified');
      return;
    }
    setStatus('wrong');
    timer.current = setTimeout(() => {
      ref.current?.clear();
      setStatus('idle');
    }, 1400);
  }

  return (
    <View style={styles.card}>
      <Text style={styles.title}>Verify your phone</Text>
      <Text style={styles.subtitle}>Enter the 6-digit code we texted you.</Text>
      <View style={styles.field}>
        <OtpInput
          ref={ref}
          length={6}
          autoFocus
          error={status === 'wrong'}
          onChange={() => setStatus((current) => (current === 'wrong' ? current : 'idle'))}
          onComplete={onComplete}
          {...cellStyles}
        />
      </View>
      <Text
        style={[
          styles.status,
          status === 'verified' && styles.ok,
          status === 'wrong' && styles.bad,
        ]}
      >
        {status === 'verified' ? 'Verified' : status === 'wrong' ? "That code isn't right" : ' '}
      </Text>
    </View>
  );
}
```

### A masked PIN in groups

![Six masked cells in two groups of three, filled one by one, then "PIN accepted"](../assets/rn-grouped.gif)

`groups={[3, 3]}` splits the row and `renderSeparator` draws what sits between the groups. `mask`
hides the characters in the cells and nothing else; add `textInputProps={{ secureTextEntry: true }}`
to keep the code from screen readers as well (see
[accessibility](react-native/accessibility.md)). The recording used `mask` alone.

```tsx
import { useState } from 'react';
import { Text, View } from 'react-native';
import { OtpInput } from 'react-native-otp-inputs';
import { cellStyles, styles } from './styles';

export function MaskedPin() {
  const [accepted, setAccepted] = useState(false);
  return (
    <View style={styles.card}>
      <Text style={styles.title}>Enter your PIN</Text>
      <Text style={styles.subtitle}>Six digits, hidden as you type.</Text>
      <View style={styles.field}>
        <OtpInput
          length={6}
          groups={[3, 3]}
          mask
          autoFocus
          renderSeparator={() => <View style={styles.dash} />}
          onChange={() => setAccepted(false)}
          onComplete={() => setAccepted(true)}
          {...cellStyles}
        />
      </View>
      <Text style={[styles.status, accepted && styles.ok]}>{accepted ? 'PIN accepted' : ' '}</Text>
    </View>
  );
}
```

## Web

### Verify an email

![Six slots in two groups of three fill one by one in a browser, then "Verified" appears](../assets/react-web.gif)

`@r5n/otp-react` ships no CSS: the slots carry `data-active`, `data-filled` and other attributes,
and the stylesheet below turns them into the look in the recording. One real `<input>` sits over
the slots, named by the `<label>`, so the browser keeps typing, paste and one-time-code autofill.

```tsx
import { OtpInput } from '@r5n/otp-react';
import { useState } from 'react';

export function VerifyEmail() {
  const [verified, setVerified] = useState(false);
  return (
    <main className="card">
      <h1>Verify your email</h1>
      <p>Enter the 6-digit code we sent you.</p>
      <label htmlFor="code" className="sr-only">
        Verification code
      </label>
      <OtpInput
        id="code"
        length={6}
        groups={[3, 3]}
        renderSeparator={() => <span className="dash" />}
        autoFocus
        onChange={() => setVerified(false)}
        onComplete={() => setVerified(true)}
      />
      <div role="status" className={verified ? 'status ok' : 'status'}>
        {verified ? 'Verified' : ' '}
      </div>
    </main>
  );
}
```

```css
.card {
  width: 440px;
  background: #fff;
  border-radius: 28px;
  padding: 36px 20px 28px;
  text-align: center;
}
.card h1 {
  margin: 0;
  font-size: 24px;
  color: #18181b;
}
.card p {
  margin: 6px 0 28px;
  font-size: 15px;
  color: #71717a;
}
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
}
[data-otp-root] {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
[data-otp-slot] {
  display: grid;
  place-items: center;
  box-sizing: border-box;
  width: 44px;
  height: 56px;
  border: 1.5px solid #e4e4e7;
  border-radius: 14px;
  background: #fafafa;
  font:
    600 26px / 1 system-ui,
    sans-serif;
  color: #18181b;
}
[data-otp-slot][data-filled] {
  background: #fff;
  border-color: #a1a1aa;
}
[data-otp-slot][data-active] {
  background: #eff6ff;
  border-color: #2563eb;
}
[data-otp-input]::selection {
  background: transparent;
}
.dash {
  display: block;
  width: 12px;
  height: 3px;
  margin: 0 4px;
  border-radius: 2px;
  background: #a1a1aa;
}
.status {
  height: 22px;
  margin-top: 20px;
  font-weight: 600;
  color: #71717a;
}
.status.ok {
  color: #16a34a;
}
```

Not recorded: Android, because the emulator used for the earlier smoke tests is gone. The
[React Native platform notes](platform-notes/react-native.md) list what has been checked on
Android and what has not.

[rn]: ../../packages/otp-react-native/README.md
[react]: ../../packages/otp-react/README.md
