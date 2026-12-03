# Contributing

Thank you for helping. Bug reports, results from real devices and keyboards, documentation fixes
and pull requests are all welcome. By taking part you agree to the
[code of conduct](CODE_OF_CONDUCT.md). Report security issues privately, as described in
[SECURITY.md](SECURITY.md).

## Set-up

You need [Bun](https://bun.sh) 1.4.5 (the version in `package.json`'s `packageManager` field).
Nothing else: Biome, TypeScript, the tests, the build and the package checks all run on Bun, so you
need no Node.js to work in the repository. Node.js 24 ([`.nvmrc`](.nvmrc)) appears only in CI, in
the job that publishes to npm and in the job that loads the built entries as a consumer would; the
[toolchain table](docs/monorepo.md#toolchain) lists every tool and the reason for each exception.

```sh
git clone https://github.com/r5n-labs/react-native-otp-inputs.git
cd react-native-otp-inputs
bun install
bun run build
bun run test
```

`bun install` also installs the Git hooks ([lefthook](https://lefthook.dev)): Biome checks the
staged files before each commit. `bun run build` comes before the tests: the React adapter's tests
and both adapters' type checks import `@r5n/otp-core` from its build output. The React Native
suite maps `@r5n/otp-core` to core's sources through its test preload instead, so a stale core
build cannot hide there.

## Repository layout

The repository holds R5N's frontend packages, grouped by product. Package folders are named
`packages/<product>-<role>`; the folder name is not the npm name. The
[monorepo guide](docs/monorepo.md) explains the naming, the package kinds and the metadata the
tooling reads.

**OTP inputs** ([documentation](docs/otp-inputs/README.md),
[architecture](docs/otp-inputs/architecture.md)):

| Path                        | npm name                  | Contents                                                                                                                                       |
| --------------------------- | ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/otp-core`         | `@r5n/otp-core`           | The headless logic and the DOM binder (`src/dom.ts`). Built by `tools/build.ts`, tested with `bun test`.                                       |
| `packages/otp-react`        | `@r5n/otp-react`          | The React DOM adapter. Built by `tools/build.ts`, tested with `bun test` and Testing Library in happy-dom.                                     |
| `packages/otp-react-native` | `react-native-otp-inputs` | The React Native adapter and the deprecated v7 wrapper. Built by `tools/build.ts`, tested with `bun test` and React Native Testing Library 14. |
| `docs/otp-inputs/`          |                           | The product's user documentation.                                                                                                              |

**Shared by every product:**

| Path         | Contents                                                                                                      |
| ------------ | ------------------------------------------------------------------------------------------------------------- |
| `docs/`      | The [documentation index](docs/README.md), the [monorepo guide](docs/monorepo.md) and one folder per product. |
| `tools/`     | The build, size, check and compatibility scripts, and the package generator.                                  |
| `templates/` | The package generator's [templates](templates/README.md), one per kind. Never published.                      |
| `.sisyphus/` | The release configuration and the pending stones (release notes) of unreleased changes.                       |
| `.github/`   | CI and release workflows, issue forms, the [release guide](.github/RELEASING.md).                             |

`packages/test-react-native` is a private workspace package (`@r5n/test-react-native`, never
published): the `react-native` test double that the React Native suites run against, with a
type-level check that keeps it faithful to the real types.

## Adding a package

Generate it with `bun run new-package`, which writes its first-release stone, then fill in the docs
folder, a code owner entry and the npm set-up. The [monorepo guide](docs/monorepo.md#adding-a-package) lists every step. Code
that two products need becomes its own `@r5n/<name>` package; never import from another product's
package internals.

## Scripts

Run from the repository root:

| Command                   | Does                                                                                                                                    |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `bun run build`           | Builds every package, dependencies first ([`tools/build.ts`](tools/build.ts)).                                                          |
| `bun run check`           | The static checks, no build and no tests: `check:lint` then `check:types`.                                                              |
| `bun run check:lint`      | Biome lint and format check, read-only.                                                                                                 |
| `bun run check:types`     | Type-checks every package and `tools/` (build first: the adapters read core's declarations from its build).                             |
| `bun run fmt`             | Biome formatting and safe fixes, written to the files.                                                                                  |
| `bun run test`            | Runs every package's tests with `bun test`, then the tests of `tools/`.                                                                 |
| `bun run test:coverage`   | The same with coverage; each package enforces 100% of lines and functions.                                                              |
| `bun run check:packages`  | publint and Are the Types Wrong on the packed tarball of each package (build first).                                                    |
| `bun run check:tarballs`  | Packs each package and checks the files that would be published.                                                                        |
| `bun run check:entries`   | Loads every built entry point as a consumer would, under Bun, and compares the ESM and CommonJS exports (build first).                  |
| `bun run size`            | Gzipped bundle size budgets, from `r5n.size` in each package manifest ([`tools/size.ts`](tools/size.ts); build first).                  |
| `bun run stone`           | Records a stone: a release note and a bump for the packages a change touches (`sis version`).                                           |
| `bun run release:preview` | Previews the release the pending stones would make (`sis roll --dry-run`; run it in a fresh clone).                                     |
| `bun run new-package`     | Creates a package from `templates/` ([monorepo guide](docs/monorepo.md#adding-a-package)).                                              |
| `bun run ci:matrix`       | Prints the compatibility jobs CI derives from the manifests.                                                                            |
| `bun run verify`          | What CI's main jobs run: lint, build, type checks, tests with coverage, package lint, tarball and entry-point checks, and size budgets. |

Run `bun run build` once on a clean checkout before `bun run check:types`, `bun run test` or
`bun run size`. Do not run a bare `bun test` at the root: it would start the package suites without
their `bunfig.toml` preloads. `bun run test` runs each package from its own folder.

## Running one package's tests

```sh
bun --filter @r5n/otp-core test
bun --filter @r5n/otp-react test
bun --filter react-native-otp-inputs test
```

Inside a package folder, `bun run test` works too, and extra arguments go to the test runner, for
example `bun run test -- --watch` or `bun run test -- -t "paste"` (both are `bun test` flags).

Each adapter's suite also runs against the oldest supported versions and the latest ones, in
isolated projects outside the workspace. The scripts build and pack the package's workspace
dependencies themselves. `--package-dir` chooses the package; it is required once several packages
share a kind ([monorepo guide](docs/monorepo.md#continuous-integration)):

```sh
bun tools/compat-rn.ts --target floor --package-dir packages/otp-react-native
bun tools/compat-rn.ts --target latest --package-dir packages/otp-react-native
bun tools/compat-react.ts --target floor --package-dir packages/otp-react
bun tools/compat-react.ts --target latest --package-dir packages/otp-react
```

For React Native, the floor is the newest 0.86.x with the newest React 19.2.x that React Native
accepts; the suite runs on `bun test` against the shared `react-native` test double, and `tsc` also
compiles the package and the double's conformance file against that version's real types. The latest
is `react-native@latest` with the React version it expects. For React, the floor is the newest patch
of the lowest minor in the peer range (today 19.0.x) with its `react-dom` and type packages, and the
latest is `react@latest`. All four download packages from npm.

## Release notes

A release is made from **stones**: release notes with a bump per package. Most of the time you
write none, because the title of your pull request becomes one. Pull requests are squash merged, so
the title is the commit subject; write it as a conventional commit:

- `feat: ...` is a minor release of the packages whose files you changed, `fix: ...` and
  `perf: ...` a patch, and `feat!: ...` (or `fix!: ...`) a major one. The scope (`fix(core): ...`)
  is for readers; the packages come from the files.
- `docs:`, `test:`, `ci:`, `chore:`, `style:`, `build:` and `refactor:` release nothing, and
  neither does a change that touches no package (`tools/`, `.github/`, `docs/`). Add `!` to one of
  those types when it breaks users anyway.
- The title is read by users in the changelog: say what changed for them, not what you did.

When a change needs more than a title (a breaking change with the steps to migrate, a raised
support floor), record a stone by hand and commit the file:

```sh
bun run stone
```

Pick the packages, the bump (patch for fixes, minor for features, major for breaking changes), and
write the note: what changed and what users need to do. Do not run `sis roll` yourself; the
release workflows do that ([release guide](.github/RELEASING.md)), and `bun run release:preview`
shows what the pending stones would release.

## Code style

- Biome formats and lints everything (`bun run check` reports, `bun run fmt` fixes); the pre-commit
  hook runs it on staged files.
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
- [ ] A conventional-commit title (`feat:`, `fix:`, ...) that reads as a release note, and a stone
      when the change needs more than a title.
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
