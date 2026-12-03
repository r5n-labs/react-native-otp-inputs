# The monorepo

This guide is for contributors to the repository itself: how it is laid out, how packages are
named, what the shared tooling reads from a package, and how to add one. For set-up, scripts and
code style, read [CONTRIBUTING.md](../CONTRIBUTING.md) first. The maintainer's side (releases,
npm and GitHub set-up) is in the [release guide](../.github/RELEASING.md).

## Purpose

The repository holds R5N's open-source frontend packages for React Native and the web. Packages are
grouped by **product** (today: OTP inputs). A product usually has a headless core with no framework
dependency and one adapter per framework, and each package is versioned and published to npm on its
own. Everything that is not product code is shared: Biome, the TypeScript base configuration, the
Git hooks, CI, size budgets, the tarball checks and the release pipeline, and all of it runs on Bun. No script or workflow
names a package: they discover the packages from the workspace and read each manifest, so adding a
package of a known kind means adding the package and its documentation, not changing the tooling.

## Layout

```text
packages/
  otp-core/              @r5n/otp-core             headless
  otp-react/             @r5n/otp-react            react
  otp-react-native/      @r5n/otp-react-native   react-native
  test-react-native/     @r5n/test-react-native    private: the `react-native` test double
docs/
  README.md              index of products and repository pages
  monorepo.md            this guide
  otp-inputs/            OTP inputs documentation (one folder per product)
  API.md                 v7 pointer, linked from the npm pages of react-native-otp-inputs 7.x
tools/                   build, size, check and compatibility scripts, the generator, their tests
templates/               the generator's templates, one per kind, and the product docs stub
.sisyphus/               the release configuration and the pending stones (release notes)
.github/                 CI and release workflows, the setup action, issue forms, RELEASING.md
```

The root `package.json` is private (`r5n-frontend`) and holds the workspace (`packages/*`), the
shared development tools and the scripts that run across packages
([CONTRIBUTING.md](../CONTRIBUTING.md#scripts) lists them). Its `repository` field is the one place
the scripts read the GitHub repository from. `tsconfig.base.json` holds the shared compiler options,
`biome.json` the formatting and lint rules and `lefthook.yml` the pre-commit hook. The size budgets
are in each package's own manifest (`r5n.size`), and each package's `bunfig.toml` holds its test
set-up and coverage thresholds. The [templates](../templates/README.md) are not packages: nothing in
`templates/` is built, tested or published, but Biome lints and formats it.

## Toolchain

The repository runs on [Bun](https://bun.sh) 1.4.5 (the `packageManager` field): install, build,
tests, the scripts in `tools/`, and every tool below. A contributor needs no Node.js. Bun has
neither a linter nor a type checker, so Biome and TypeScript stay, run through Bun. Many tools start
with a `#!/usr/bin/env node` line, which Bun obeys unless told otherwise, so the scripts start them
with Bun's `--bun` flag; that runs them on Bun and fails when the tool is not installed, where
`bunx` would fetch a package of that name from the registry. The repository never uses `bunx`.

| Task            | Command                                          | Tool                                                                                      | Runtime                                                  | Exception and reason                                                                                                                                                                                   |
| --------------- | ------------------------------------------------ | ----------------------------------------------------------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Install         | `bun install --frozen-lockfile`                  | Bun, hoisted linker                                                                       | Bun                                                      | None. The hoisted layout keeps one copy of React across the packages and lets the test preloads resolve the shared test double.                                                                        |
| Lint and format | `bun run check:lint`, `bun run fmt`              | Biome 2.6.9                                                                               | Bun (`--bun`)                                            | Bun has no linter or formatter.                                                                                                                                                                        |
| Type check      | `bun run check:types`                            | TypeScript 7.0.2 (the native compiler)                                                    | Bun (`--bun`)                                            | Bun does not check types.                                                                                                                                                                              |
| Build           | `bun run build`                                  | [`tools/build.ts`](../tools/build.ts): `Bun.build` for JavaScript, `tsc` for declarations | Bun                                                      | Bun does not emit declarations, so `tsc` writes them.                                                                                                                                                  |
| Test            | `bun run test`                                   | `bun test`                                                                                | Bun                                                      | The React Native suites run against `@r5n/test-react-native`, a `react-native` test double, because React Native's Flow-typed sources do not load under Bun.                                           |
| Coverage        | `bun run test:coverage`                          | `bun test --coverage`                                                                     | Bun                                                      | Bun reports lines and functions only; see [Conventions](#conventions).                                                                                                                                 |
| Size budgets    | `bun run size`                                   | [`tools/size.ts`](../tools/size.ts), budgets in `r5n.size`                                | Bun                                                      | None.                                                                                                                                                                                                  |
| Package lint    | `bun run check:packages`                         | publint `--strict` and Are the Types Wrong? on the tarball from `bun pm pack`             | Bun                                                      | `attw --pack` would run `npm pack`, so the Bun tarball is passed instead.                                                                                                                              |
| Tarball rules   | `bun run check:tarballs`                         | [`tools/check-tarballs.ts`](../tools/check-tarballs.ts)                                   | Bun                                                      | None.                                                                                                                                                                                                  |
| Entry points    | `bun run check:entries`; CI also runs it on Node | [`tools/check-entries.ts`](../tools/check-entries.ts)                                     | Bun; Bun and Node in CI                                  | The published entries must load for Node users, so the `Package checks` job sets Node up as a consumer runtime and loads each built entry in ESM and CommonJS. It checks the product, not the tooling. |
| Release notes   | `bun run stone`, `bun run release:preview`       | Sisyphus 0.15 (`sis`), configured in `.sisyphus/config.json`                              | Bun                                                      | `changeset publish` is never used: it would publish `workspace:` ranges.                                                                                                                               |
| Git hooks       | installed by `bun install`                       | Lefthook 2.2, running Biome on staged files                                               | Bun (the hook is a shell script calling a native binary) | None.                                                                                                                                                                                                  |
| Compatibility   | `tools/compat-react.ts`, `tools/compat-rn.ts`    | Bun install, `bun test` and `tsc` in an isolated project                                  | Bun                                                      | For React Native the real runtime is not loaded, only the real types (see below).                                                                                                                      |
| Workflow lint   | the `Workflow lint` CI job                       | actionlint, as a pinned Docker image                                                      | Docker                                                   | Not a JavaScript tool.                                                                                                                                                                                 |
| Publish         | `release.yml`                                    | `sis roll --publish-only`, which packs and runs `npm publish` with provenance             | **Node 24**                                              | Provenance and trusted publishing exist only in npm. This is the one job that has Node and no Bun.                                                                                                     |

So Node.js appears in exactly two places, both in CI: the release job (Sisyphus packs and publishes
with npm), and the package-check job as the runtime that loads the built entries. `.nvmrc` (24) feeds only those two.

**What the build produces.** `tools/build.ts` reads the entries from each manifest's `exports` and
dispatches on `r5n.kind`; nothing in it names a package. For `headless` and `react` packages it
writes one ESM and one CommonJS bundle per entry, plus per-file declarations (`.d.ts` and `.d.cts`)
from `tsc`, using the package's `tsconfig.build.json` (declarations only, tests excluded). The
ESM build of `@r5n/otp-core` shares code between its entries in a `chunk-<hash>.js` file, so a
recipe that copies files by hand must copy the chunk too. Bun cannot split CommonJS, so each CommonJS
entry carries its own copy of the shared pure code; the one piece of module state, the WeakMap of
the `./dom` entry, exists only in that entry. A `react-native` package gets one file per source
module in `lib/module` and `lib/commonjs`, declarations in `lib/typescript`, and linked source maps.
Bun does not lower syntax, so the published JavaScript is as new as the sources: ES2021 (it uses
logical assignment operators; Bun's own CommonJS helper does too).

**React Native tests and the double.** `@r5n/test-react-native`
([`packages/test-react-native`](../packages/test-react-native)) provides the `react-native` module
that the suites of the React Native packages import, plus a Testing Library wrapper and the matchers.
It implements what the library uses and nothing more. A conformance file, compiled with each
package's type check, fails when the double provides a member that the real `react-native` types
lack or declare differently; the compatibility jobs compile it against the real types at the
floor and at the latest release. What the double does not cover is native `TextInput` behaviour
and event order, the real `AppState` and `useColorScheme` as the native layer emits them, platform
defaults of the real components, and Metro and Babel compiling a consumer's app. Device smoke tests
cover those, not CI (see the
[platform notes](otp-inputs/platform-notes/react-native.md) for what has been verified).

### Dependency versions

Every third-party version lives once, in the `catalog` of the root `package.json`; the root and the
packages list their `devDependencies` as `"catalog:"`. To bump one, edit the catalog entry and run
`bun install` (`bun update <name>` and `bun add <name> --catalog` edit the catalog too). A new
development dependency joins the catalog first. `peerDependencies` stay literal ranges, because
they are what consumers see, and `workspace:` ranges stay as they are. `bun pm pack` and
`bun publish` write the resolved ranges into the packed manifest, and `check:tarballs` rejects a
`catalog:` that survives. A script that copies a range out of a manifest into a project outside
the workspace, as the compatibility fixtures do, resolves it with `resolveCatalogRange` in
[`tools/lib/workspace.ts`](../tools/lib/workspace.ts).

## Naming

- **Folders** are flat and named `packages/<product>-<role>`. The role follows the kind: `core`
  for `headless`, `react` for `react`, `react-native` for `react-native`. A calendar would add
  `packages/calendar-core`, `packages/calendar-react` and `packages/calendar-react-native`.
- **Kinds** are what the tooling understands. `headless` has no framework; `react` targets React
  DOM and tests in happy-dom; `react-native` tests against the shared `react-native` test double.
  All three build with `tools/build.ts` and test with `bun test`. The kind selects the build
  layout, the CI compatibility jobs, the tarball rules and the generator template.
- **npm names** are chosen when a package is created and do not follow the folder. The OTP
  packages are `@r5n/otp-core`, `@r5n/otp-react` and `@r5n/otp-react-native` (v7 was
  published as `react-native-otp-inputs`, which stays at 7.4.0). Renaming a folder never renames a package; renaming a package is a breaking change
  for its users and needs a major release and a migration note.
- **Product ids** are lower-case kebab-case. They group packages in the metadata and name the
  documentation folder: `otp-inputs`, so the OTP guides are in
  [`docs/otp-inputs/`](otp-inputs/README.md). The generator derives the folder from the product id
  (`calendar` gives `calendar-*`) and has no override. The OTP folders use the shorter `otp-`
  prefix, so a further OTP package would have to be created by hand from a template.
- **Shared code.** Code that two products need becomes its own package, published as
  `@r5n/<name>`. Products depend on its public exports as on any other dependency; a product never
  imports from another product's package, deeply or otherwise.

## Package metadata

Each public workspace package declares what it is in an `r5n` block of its `package.json`. npm
ignores the block; the scripts read it instead of keeping a list of packages:

```json
{
  "r5n": {
    "product": "otp-inputs",
    "kind": "react-native",
    "tarball": { "allow": [{ "path": "src/**", "reason": "why this file must ship" }] }
  }
}
```

| Field     | Required | Meaning                                                                                                |
| --------- | -------- | ------------------------------------------------------------------------------------------------------ |
| `product` | yes      | The product id, lower-case kebab-case. Groups the packages of one product and names `docs/<product>/`. |
| `kind`    | yes      | `headless`, `react` or `react-native`.                                                                 |
| `tarball` | no       | Documented exceptions to the [tarball rules](#tarball-rules), each with a `reason`.                    |

Today `@r5n/otp-core` is `headless`, `@r5n/otp-react` is `react` and `@r5n/otp-react-native` is
`react-native`; all three have `"product": "otp-inputs"`. A public package without the
block, an unknown key (including the retired `flagship`), an unknown `kind` or a malformed
`product` make every script that reads the workspace fail with a `WorkspaceInvalid` error that names
the package. Private workspace packages may leave the block out; if they have one, it is checked
too.

Peer dependencies must match the kind: `headless` has no `react` or `react-native` peer, `react`
has `react` and no `react-native`, `react-native` has both. The compatibility floor is read from
the peer ranges, so write them as `>=X.Y` or `>=X.Y.Z` (for example `react >=19`,
`react-native >=0.86`). The floors themselves are stated once, in
[`tools/lib/floors.ts`](../tools/lib/floors.ts), and the generator writes them into new packages;
see [Support floors](#conventions) below.

## Continuous integration

[`ci.yml`](../.github/workflows/ci.yml) runs these jobs:

| Job                                   | What it does                                                                                                     |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `Check, build, test`                  | `check:lint`, `build`, `check:types` (packages and `tools/`), then `test:coverage` (every package and `tools/`). |
| `Package checks`                      | `check:packages` (publint, Are the Types Wrong), `check:tarballs`, the entry points under Bun and Node, `size`.  |
| `Plan compatibility jobs`             | `bun tools/ci-matrix.ts --github-output`: turns the manifests into a `floor` and a `latest` matrix.              |
| `React floor`, `React Native floor`   | The `compatibility-floor` job: each package's tests against the oldest versions its peer ranges allow.           |
| `React latest`, `React Native latest` | The `compatibility-latest` job: the same against the `latest` dist-tags. Not a gate on pull requests.            |
| `Workflow lint`                       | actionlint.                                                                                                      |
| `CI passed`                           | Fails when any job above, other than the `latest` ones, failed or was cancelled.                                 |

Every public package of kind `react` gets a React floor and a React latest job, every `react-native`
package the React Native ones, and a `headless` package none. Each job runs
`bun <script> --target <floor|latest> --package-dir <packages/folder>` with
`tools/compat-react.ts` or `tools/compat-rn.ts`; the script builds and packs the package's
workspace dependencies itself. `bun run ci:matrix` prints the matrices locally.

While a kind has one package the jobs are called `React floor`, `React Native latest` and so on;
once several packages share a kind they are called `React floor: <npm name>`. Because those names
change when a package is added, **branch protection should require the single `CI passed` check**
and none of the compatibility jobs by name ([release guide](../.github/RELEASING.md#github),
step 3). The `latest` jobs are never required: they test whatever the registry serves that day,
run with `continue-on-error` on pull requests, and fail a run only on `develop` and on the weekly
schedule.

Adding a package of a known kind needs no edit of `ci.yml`. A new kind needs an entry in
`tools/lib/matrix.ts`, a compatibility script, a template and the `KINDS` list in
`tools/lib/r5n.ts`.

**Running a compatibility job locally.** `--target floor` or `--target latest` is required. With
one package of a kind, the scripts test that package; **once several packages share a kind, pass
`--package-dir`**, or the script stops and asks for it:

```sh
bun tools/compat-rn.ts --target floor --package-dir packages/otp-react-native
bun tools/compat-react.ts --target latest --package-dir packages/otp-react
```

`--keep` leaves the isolated install for inspection, `--work-dir <dir>` chooses where it goes, and
`compat-react.ts` also takes `--react <version>` to try a lower floor before changing the peer
range. What the jobs prove, and what they do not, is in the
[release guide](../.github/RELEASING.md#what-the-compatibility-jobs-prove).

## Tarball rules

`bun run check:tarballs` (and the `pack` step of the release) packs each package with
`bun pm pack` and checks the tarball against rules derived from the packed `package.json` and the
`kind`; there is no per-package table:

- Only what `files` lists may ship, plus `package.json`, the README, the licence, `CHANGELOG.md`
  and the entry points (`main`, `module`, `types`, `exports` and the other entry fields). `files`
  is required, an entry that matches nothing is reported, and every entry point must be in the
  tarball. `exports` must define `"."`.
- Tests, tool configuration, `tsconfig*.json`, lockfiles, editor and CI folders and credentials
  never ship.
- `headless` and `react` packages ship no `src/` and no source maps; a `react-native` package may
  ship `src/`, and source maps only with it.
- The packed manifest has no `workspace:`, `catalog:`, `link:`, `file:`, `portal:` or `patch:`
  range, its peers match the kind, and its `repository` points to the root's GitHub repository with
  `repository.directory` set to the package folder, because npm provenance compares them.

A package that really needs to ship something else adds an exception to `r5n.tarball.allow`: a
`path` glob relative to the package (`*` stays within a folder, `**` crosses folders) and a
`reason`. Exceptions never cover credentials, and one that matches no file is reported, so stale
ones get removed. The full rules and the names of the findings are in the
[release guide](../.github/RELEASING.md#tarball-rules).

## Adding a package

```sh
bun run new-package -- --product <id> --kind headless|react|react-native --name <npm name> \
  [--scope @scope] [--description "<one line>"] [--dry-run]
```

| Flag            | Required | Meaning                                                                                                       |
| --------------- | -------- | ------------------------------------------------------------------------------------------------------------- |
| `--product`     | yes      | The product id, lower-case kebab-case. The folder is `packages/<product>-<role>`, the docs `docs/<product>/`. |
| `--kind`        | yes      | `headless`, `react` or `react-native`; selects `templates/<kind>/`.                                           |
| `--name`        | yes      | The npm name without the scope (`calendar-core`), or a full `@scope/name`.                                    |
| `--scope`       | no       | An npm scope such as `@r5n`; the name becomes `<scope>/<name>`. Must not contradict a scope in `--name`.      |
| `--description` | no       | One line (at most 200 characters) for `package.json`, the README and the source. Default: from the kind.      |
| `--dry-run`     | no       | Prints the files it would create and the manual steps; writes nothing.                                        |

**Worked example: a calendar product.** Try each command with `--dry-run` first:

```sh
bun run new-package -- --product calendar --kind headless --name calendar-core --scope @r5n
bun run new-package -- --product calendar --kind react --name calendar-react --scope @r5n
bun run new-package -- --product calendar --kind react-native --name calendar-react-native \
  --scope @r5n --description "Calendar and date-range picker for React Native."
bun install
bun run verify
```

This creates `packages/calendar-core`, `packages/calendar-react` and
`packages/calendar-react-native` (`@r5n/calendar-core`, `@r5n/calendar-react` and
`@r5n/calendar-react-native`). Each gets `package.json` with its `r5n` block, `README.md`,
`LICENSE` (a copy of the root `LICENCE`), `tsconfig.json` and `tsconfig.build.json` (declarations
only, tests excluded: the contract of `tools/build.ts`), `bunfig.toml` (the test set-up and a
coverage threshold of 95% for lines and functions), `src/index.ts` with one placeholder export, one
smoke test that covers it, and the four scripts `build`, `check`, `test` and `test:coverage`. The
manifest carries a size budget of 1 kB in `r5n.size`, and the peer ranges come from
[`tools/lib/floors.ts`](../tools/lib/floors.ts). A React Native package also depends on
`@r5n/test-react-native` (`workspace:*`): its `bunfig.toml` preloads the shared `react-native`
double, its tests import `@r5n/test-react-native/testing-library`, and `test/conformance.ts`
re-exports the double's conformance file, so its type check compares the double with the real
React Native types. The first command also creates `docs/calendar/README.md` from
`templates/product-docs/`; later ones leave an existing `docs/<product>/` alone. The packages pass
`bun run verify` as generated, with no edit. After `bun install`, CI runs `React floor: @r5n/calendar-react`,
`React Native floor: @r5n/calendar-react-native` and the matching `latest` jobs with no workflow
edit. To make a package depend on the core, add `"@r5n/calendar-core": "workspace:^"` to its
`dependencies` and run `bun install` again.

The generator refuses when the folder exists or a workspace package already has the npm name, never
overwrites a file, and removes what it wrote if a write fails; to regenerate, delete the folder
first. The new manifest copies `license` from the root, `author` and `contributors` from the first
public package that has them, and the `devDependencies` the workspace already uses (a `catalog:`
reference is copied as it is, so the new package shares the root catalog). The
[templates README](../templates/README.md) lists the templates and their `{{token}}` placeholders;
a leftover token, or `TODO`, `FIXME` or `CHANGEME` in the output, stops the generator before it
writes anything.

**What stays manual.** The generator prints the steps it cannot do; with the documentation
details added, they are:

1. Run `bun install` and commit the updated `bun.lock` (CI installs with a frozen lockfile).
2. Add dependencies on other workspace packages as `workspace:^`, then run `bun install` again.
3. The generator already wrote the stone of the first release
   (`.sisyphus/stones/<folder>-initial-release.json`, a minor bump); edit its message when the
   first release has more to say ([CONTRIBUTING.md](../CONTRIBUTING.md#release-notes)).
4. Add the package to `.github/CODEOWNERS` once the repository has one
   ([release guide](../.github/RELEASING.md#github), step 5).
5. Check that the npm name is free and, for a scoped name, that you own the scope (an npm
   organisation).
6. After the first publish, configure npm trusted publishing for the package (workflow
   `release.yml`, environment `npm`). The first publish needs the token fallback or a manual
   publish, because trusted publishing can only be configured for a package that exists
   ([release guide](../.github/RELEASING.md#npm)).
7. Add the package to the "Package" dropdown of `.github/ISSUE_TEMPLATE/bug_report.yml` and
   `feature_request.yml`.
8. Write the documentation in `docs/<product>/` (see
   [adding a product's documentation](README.md#adding-a-products-documentation)), link it from the
   [documentation index](README.md) and the root [README](../README.md), and add the package to the
   layout in [CONTRIBUTING.md](../CONTRIBUTING.md#repository-layout).
9. Tighten the 1 kB size limit in `r5n.size` once the package has real code (`bun run size` prints
   the headroom).
10. Run `bun run verify`.

## Release flow

Releases are automated with [Sisyphus](https://www.npmjs.com/package/@r5n/sisyphus); the
[release guide](../.github/RELEASING.md) has the details and the owner set-up. In short:

1. A change that reaches users becomes a stone: a release note with a bump per package, read from
   the conventional-commit title of the merged pull request or written by hand
   ([CONTRIBUTING.md](../CONTRIBUTING.md#release-notes)).
2. On `develop`, the release workflow opens or updates a release pull request that applies the
   pending stones to each package's version and changelog.
3. Merging it publishes the packages it versions, dependencies first. Each package is built and
   packed by `sis roll` (which turns `workspace:` ranges into real ones) and published with
   provenance; each release gets a `<name>@<version>` tag and a GitHub release.

Never run `npm publish` inside a package folder: it would publish `workspace:` ranges.

## Conventions

- **British English** in documentation, comments, messages and commit messages (behaviour, colour,
  licence).
- **Support floors.** Each adapter declares the oldest versions it supports in its peer ranges, and
  the [floor jobs](#continuous-integration) test it against them: the newest patch of the minor
  each peer range starts at (for `@r5n/otp-react-native`, React Native 0.86.x with React 19.2.x;
  for `@r5n/otp-react`, React 19.0.x). One constant, [`tools/lib/floors.ts`](../tools/lib/floors.ts),
  states them for the generator and its templates, and a test fails when a template or a package
  claims less. The policy: the React Native floor of an adapter is the lowest version that
  [reactnative.dev/releases](https://reactnative.dev/releases/overview) lists as Active or End of
  Cycle when the major version is released (on 2026-12-02: 0.86 End of Cycle, 0.87 and 0.88 Active),
  with the React version that
  release itself accepts; the React floor of a web package follows React, not React Native. A floor
  is raised only in a major release, with the reason in the stone. Headless packages have no
  peers; they state their language target (ES2021 for `@r5n/otp-core`, because Bun does not lower
  syntax). Raising a floor changes the manifest, so it needs a stone that says so.
- **Size budgets.** Every package lists its budgets in `r5n.size` in its manifest (gzipped size of
  the minified entry, peers external), set about 10% above the size measured when the limit was
  set, and `bun run size` enforces them. Raise a limit only on purpose, in the change that grows
  the code.
- **Coverage.** Bun reports line and function coverage only, so each package enforces 100 per cent
  of lines and functions (`bun run test:coverage`) and has no statement or branch figure. Before the
  suites moved from Vitest and Jest, core and react measured 100 per cent of branches. Branch logic
  is guarded by mutation runs instead: one mutation at a time applied to the sources, the suite run,
  the file restored (84 mutants in core, 43 in react, 102 in react-native). Each survivor was
  either killed by a new test or shown to be equivalent. That record is not a gate: the mutant
  lists and the harness are not in the repository, and CI cannot see an unguarded branch. The
  defence is the rule that every change comes with a test that fails without it.
- **Script tests** live next to the scripts (`tools/**/*.test.ts`), use `node:test` and
  `node:assert/strict`, and run with `bun test ./tools`, which `bun run test` and
  `bun run test:coverage` include. A bare `bun test` at the root would start the package suites
  without their `bunfig.toml` preloads.
- **Documentation is verified.** Code blocks must compile against the packed package, test
  examples must pass, and links and anchors must resolve; a block that is only illustrative says
  so. Pages that report platform behaviour say at the top what was verified, how and when, and
  list what was not.
- **Commits** follow [Conventional Commits](https://www.conventionalcommits.org): `feat`, `fix`,
  `docs`, `refactor`, `test`, `build`, `ci` or `chore`, with the package folder or area as the
  scope, for example `fix(otp-react-native): …` or `docs(otp-inputs): …`, and `!` for a breaking
  change. Keep each commit focused on one change.
- Code style, error messages and tests: see [CONTRIBUTING.md](../CONTRIBUTING.md#code-style).

## If the GitHub repository is renamed

The repository is still called `r5n-labs/react-native-otp-inputs`. The scripts read it from the
root `package.json`, so the release guard and the release plan follow that field, and new packages
inherit it from the generator. Update by hand, in one change, before the next release:

- **Manifests.** `repository.url`, `homepage` and `bugs.url` in the root `package.json` and in
  every `packages/*/package.json`. The tarball check and npm provenance compare `repository` with
  the repository that publishes.
- **Release notes.** Nothing: Sisyphus reads the repository from `origin`.
- **Workflows.** `release.yml` checks only the organisation (`github.repository_owner`), so it
  changes only if the organisation does; `ci.yml` and the setup action do not name the repository.
- **Links.** Absolute GitHub links in the issue forms (`.github/ISSUE_TEMPLATE/*.yml`),
  `.github/RELEASING.md`, the root `README.md`, `CONTRIBUTING.md` (the clone command),
  `SECURITY.md`, the package READMEs (npm shows them without the rest of the
  repository), `docs/**`, the first lines of `packages/otp-react-native/CHANGELOG.md` and the
  stones. Find them with
  `grep -rn "r5n-labs" --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=.claude .`.
- **Outside the repository.** The npm trusted publisher of every package: its repository and
  workflow fields must match exactly, and a connection cannot be edited, so delete it and add a new
  one ([release guide](../.github/RELEASING.md#npm)). Check the `npm` GitHub environment, branch
  protection, Dependabot and private vulnerability reporting after the rename. Local clones need
  `git remote set-url origin <new URL>`.

The npm badges and package names do not depend on the repository name.
