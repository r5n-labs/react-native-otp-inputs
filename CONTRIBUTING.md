# Contributing

Thank you for helping. Bug reports, results from real devices and keyboards, documentation fixes
and pull requests are all welcome. By taking part you agree to the
[code of conduct](CODE_OF_CONDUCT.md). Report security issues privately, as described in
[SECURITY.md](SECURITY.md).

## Set-up

You need [Bun](https://bun.sh) 1.4.5 (the version in `package.json`'s `packageManager` field) and
Node.js 24 (from [`.nvmrc`](.nvmrc); `engines` allows `^22.22.2`, `^24.15.0` or 26 and later).

```sh
git clone https://github.com/r5n-labs/react-native-otp-inputs.git
cd react-native-otp-inputs
bun install
bun run build
bun run test
```

`bun install` also installs the Git hooks ([lefthook](https://lefthook.dev)): Biome checks the
staged files before each commit. `bun run build` comes before the tests: the React adapter's tests
and both adapters' type checks import `@r5n/otp-core` from its build output. The React Native Jest
suite maps `@r5n/otp-core` to core's sources instead, so a stale core build cannot hide there.

## Repository layout

The repository holds R5N's frontend packages, grouped by product. Package folders are named
`packages/<product>-<role>`; the folder name is not the npm name. The
[monorepo guide](docs/monorepo.md) explains the naming, the package kinds and the metadata the
tooling reads.

**OTP inputs** ([documentation](docs/otp-inputs/README.md),
[architecture](docs/otp-inputs/architecture.md)):

| Path                        | npm name                  | Contents                                                                                                                                        |
| --------------------------- | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/otp-core`         | `@r5n/otp-core`           | The headless logic and the DOM binder (`src/dom.ts`). Built with tsdown, tested with Vitest.                                                    |
| `packages/otp-react`        | `@r5n/otp-react`          | The React DOM adapter. Built with tsdown, tested with Vitest and Testing Library in happy-dom.                                                  |
| `packages/otp-react-native` | `react-native-otp-inputs` | The React Native adapter and the deprecated v7 wrapper. Built with react-native-builder-bob, tested with Jest and React Native Testing Library. |
| `docs/otp-inputs/`          |                           | The product's user documentation.                                                                                                               |

**Shared by every product:**

| Path          | Contents                                                                                                      |
| ------------- | ------------------------------------------------------------------------------------------------------------- |
| `docs/`       | The [documentation index](docs/README.md), the [monorepo guide](docs/monorepo.md) and one folder per product. |
| `scripts/`    | Release and check scripts: compatibility runs, tarball checks, versioning, publishing, the package generator. |
| `templates/`  | The package generator's [templates](templates/README.md), one per kind. Never published.                      |
| `.changeset/` | Pending changesets.                                                                                           |
| `.github/`    | CI and release workflows, issue forms, the [release guide](.github/RELEASING.md).                             |

## Adding a package

Generate it with `bun run new-package`, then add a changeset, the docs folder, a code owner entry
and the npm set-up. The [monorepo guide](docs/monorepo.md#adding-a-package) lists every step. Code
that two products need becomes its own `@r5n/<name>` package; never import from another product's
package internals.

## Scripts

Run from the repository root:

| Command                     | Does                                                                                                                          |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `bun run build`             | Builds every package.                                                                                                         |
| `bun run test`              | Runs every package's tests.                                                                                                   |
| `bun run test:coverage`     | Tests with coverage; each package enforces its thresholds.                                                                    |
| `bun run typecheck`         | Type-checks every package.                                                                                                    |
| `bun run typecheck:scripts` | Type-checks `scripts/`.                                                                                                       |
| `bun run test:scripts`      | Runs the tests of `scripts/` (`bun test ./scripts`).                                                                          |
| `bun run lint`              | Biome lint and format check (`bun run lint:fix` applies fixes, `bun run format` formats).                                     |
| `bun run check:packages`    | publint and Are the Types Wrong for each package (build first).                                                               |
| `bun run check:tarballs`    | Packs each package and checks the files that would be published.                                                              |
| `bun run size`              | Bundle size budgets (size-limit).                                                                                             |
| `bun run changeset`         | Adds a changeset.                                                                                                             |
| `bun run new-package`       | Creates a package from `templates/` ([monorepo guide](docs/monorepo.md#adding-a-package)).                                    |
| `bun run ci:matrix`         | Prints the compatibility jobs CI derives from the manifests.                                                                  |
| `bun run verify`            | Everything CI's main jobs run: lint, build, type checks, script tests, tests with coverage, package, tarball and size checks. |

## Running one package's tests

```sh
bun run --filter @r5n/otp-core test
bun run --filter @r5n/otp-react test
bun run --filter react-native-otp-inputs test
```

Inside a package folder, `bun run test` works too, and extra arguments go to the test runner, for
example `bun run test -- --watch` (Vitest) or `bun run test -- -t "paste"` (Jest).

Each adapter's suite also runs against the oldest supported versions and the latest ones, in
isolated projects outside the workspace. The scripts build and pack the package's workspace
dependencies themselves. `--package-dir` chooses the package; it is required once several packages
share a kind ([monorepo guide](docs/monorepo.md#continuous-integration)):

```sh
bun scripts/compat-rn.ts --target floor --package-dir packages/otp-react-native
bun scripts/compat-rn.ts --target latest --package-dir packages/otp-react-native
bun scripts/compat-react.ts --target floor --package-dir packages/otp-react
bun scripts/compat-react.ts --target latest --package-dir packages/otp-react
```

For React Native, the floor is the newest 0.76.x with React 18.3.x, the `react-native` Jest preset
(the repository's Jest 30) and React Native Testing Library 13 with `react-test-renderer`; the
latest is `react-native@latest` with the React version it expects. For React, the floor is the
newest patch of the lowest minor in the peer range (today 18.2.0) with its `react-dom` and type
packages, and the latest is `react@latest`. All four download packages from npm.

## Changesets

Every pull request that changes the behaviour, API or published files of a package adds a
changeset:

```sh
bun run changeset
```

Pick the packages, the bump (patch for fixes, minor for features, major for breaking changes) and
write a summary for users: what changed and what they need to do. Documentation, test and tooling
changes need no changeset. Do not run `changeset version` or `changeset publish` yourself; the
release workflow does that ([release guide](.github/RELEASING.md)).

## Code style

- Biome formats and lints everything (`bun run lint`); the pre-commit hook runs it on staged files.
- TypeScript in strict mode with `exactOptionalPropertyTypes`. No `any`: Biome rejects it.
- Named exports only. The deprecated v7 default export of `react-native-otp-inputs` is the one
  exception, kept for compatibility.
- Behaviour belongs in the product's headless core (for OTP inputs, `@r5n/otp-core`); adapters
  wire events and render state. A change to what an edit means is a core change, with core tests.
- Errors name the function, the option and the received value, for example
  `createOtpController: "length" must be an integer from 1 to 32, received 0`.
- Tests are integration-style: real controllers, real events, real component trees. Add a test
  that fails without your change.
- British English in documentation, comments and messages (behaviour, colour, licence).
- Public API changes need documentation: the package README and the pages under `docs/<product>/`.

## Pull request checklist

- [ ] The pull request links the issue it resolves.
- [ ] A changeset, if a published package changes for users.
- [ ] Tests that fail without the change.
- [ ] Documentation updated for changed behaviour or API.
- [ ] `bun run verify` passes locally.
- [ ] For platform behaviour: what you tested on which device, OS version and keyboard.

## Reporting platform bugs

Use the [bug report form](https://github.com/r5n-labs/react-native-otp-inputs/issues/new/choose).
It asks for the package and version, the platform, the React Native or Expo version, whether the
New Architecture is on, the device, OS version and **keyboard app** (Gboard, Samsung Keyboard and
SwiftKey behave differently), a minimal reproduction and the steps. Remove real one-time codes and
personal data from logs and recordings.

Device results are valuable even when nothing is broken: v8 has not been verified on physical
devices yet. The
[device checklist](docs/otp-inputs/platform-notes/react-native.md#device-checklist) lists what to
try; report your results in an issue.
