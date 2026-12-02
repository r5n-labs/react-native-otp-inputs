# Security policy

## Supported versions

| Package                   | Version          | Supported                               |
| ------------------------- | ---------------- | --------------------------------------- |
| `react-native-otp-inputs` | 8.x              | Yes                                     |
| `react-native-otp-inputs` | 7.x              | Security fixes only, until 30 June 2027 |
| `react-native-otp-inputs` | < 7              | No                                      |
| `@r5n/otp-core`           | latest 0.x minor | Yes                                     |
| `@r5n/otp-react`          | latest 0.x minor | Yes                                     |

## Reporting a vulnerability

Report vulnerabilities privately through
[GitHub private vulnerability reporting](https://github.com/r5n-labs/react-native-otp-inputs/security/advisories/new).
Do not open a public issue, discussion or pull request.

If private reporting is unavailable (the link does not offer a form), open a
[public issue](https://github.com/r5n-labs/react-native-otp-inputs/issues/new?template=security_contact.yml)
titled "Security contact requested" that says only that: no package, version, symptom or other
detail. A maintainer will reply in the issue once a private channel is open, and you can then
report there.

Please include:

- the affected package and version;
- the platform (iOS, Android or web) and the React Native, Expo or browser version;
- what an attacker can do, and the conditions they need;
- a minimal reproduction or proof of concept.

The maintainers will reply in the advisory, agree a fix and a disclosure date with you, and
publish the fix as a patch release together with a GitHub security advisory. Reporters are
credited in the advisory unless they ask not to be.

## Scope

These packages handle one-time codes in memory only. Examples of issues in scope:

- a code leaking outside the input, for example to logs or the clipboard, or to the accessibility
  tree while `mask` is set together with `secureTextEntry` (React Native) or `type="password"`
  (web). `mask` alone only changes what the cells show;
- input that makes `extractCode` or `sanitize` slow (denial of service) or accept characters
  outside the configured `charset`;
- a published package whose contents differ from this repository's sources.

Out of scope: how your application sends, stores or verifies codes, and vulnerabilities in
dependencies of your application.
