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
Git hooks, CI, size budgets, the tarball checks and the release pipeline. No script or workflow
names a package: they discover the packages from the workspace and read each manifest, so adding a
package of a known kind means adding the package and its documentation, not changing the tooling.

## Layout

```text
packages/
  otp-core/              @r5n/otp-core             headless
  otp-react/             @r5n/otp-react            react
  otp-react-native/      react-native-otp-inputs   react-native
docs/
  README.md              index of products and repository pages
  monorepo.md            this guide
  otp-inputs/            OTP inputs documentation (one folder per product)
  API.md                 v7 pointer, linked from the npm pages of react-native-otp-inputs 7.x
scripts/                 release, compatibility and check scripts, the generator, their tests
templates/               the generator's templates, one per kind, and the product docs stub
.changeset/              pending changesets
.github/                 CI and release workflows, the setup action, issue forms, RELEASING.md
```

The root `package.json` is private (`r5n-frontend`) and holds the workspace (`packages/*`), the
shared development tools and the scripts that run across packages
([CONTRIBUTING.md](../CONTRIBUTING.md#scripts) lists them). Its `repository` field is the one place
the scripts read the GitHub repository from. `tsconfig.base.json` holds the shared compiler options,
`biome.json` the formatting and lint rules, `.size-limit.mjs` the size budgets and `lefthook.yml`
the pre-commit hook. The [templates](../templates/README.md) are not packages: nothing in
`templates/` is built, tested or published, but Biome lints and formats it.

## Naming

- **Folders** are flat and named `packages/<product>-<role>`. The role follows the kind: `core`
  for `headless`, `react` for `react`, `react-native` for `react-native`. A calendar would add
  `packages/calendar-core`, `packages/calendar-react` and `packages/calendar-react-native`.
- **Kinds** are what the tooling understands. `headless` has no framework and builds with tsdown;
  `react` targets React DOM, builds with tsdown and tests with Vitest in happy-dom; `react-native`
  builds with react-native-builder-bob and tests with Jest. The kind selects the CI compatibility
  jobs, the tarball rules and the generator template.
- **npm names** are chosen when a package is created and do not follow the folder. The OTP
  packages are `@r5n/otp-core`, `@r5n/otp-react` and `react-native-otp-inputs` (the name v7
  already had). Renaming a folder never renames a package; renaming a package is a breaking change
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
    "flagship": true,
    "tarball": { "allow": [{ "path": "src/**", "reason": "why this file must ship" }] }
  }
}
```

| Field      | Required | Meaning                                                                                                                                                           |
| ---------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `product`  | yes      | The product id, lower-case kebab-case. Groups the packages of one product and names `docs/<product>/`.                                                            |
| `kind`     | yes      | `headless`, `react` or `react-native`.                                                                                                                            |
| `flagship` | no       | `true` on the package whose stable releases get GitHub's "Latest" badge (read by `scripts/publish.ts`). At most one per product: today `react-native-otp-inputs`. |
| `tarball`  | no       | Documented exceptions to the [tarball rules](#tarball-rules), each with a `reason`.                                                                               |

Today `@r5n/otp-core` is `headless`, `@r5n/otp-react` is `react` and `react-native-otp-inputs` is
`react-native` with `"flagship": true`; all three have `"product": "otp-inputs"`. A public package
without the block, an unknown key, an unknown `kind`, a malformed `product` or two flagships in one
product make every script that reads the workspace fail with a `WorkspaceInvalid` error that names
the package. Private workspace packages may leave the block out; if they have one, it is checked
too.

Peer dependencies must match the kind: `headless` has no `react` or `react-native` peer, `react`
has `react` and no `react-native`, `react-native` has both. The compatibility floor is read from
the peer ranges, so write them as `>=X.Y` or `>=X.Y.Z` (for example `react >=18.2`,
`react-native >=0.76`).

## Continuous integration

[`ci.yml`](../.github/workflows/ci.yml) runs these jobs:

| Job                                   | What it does                                                                                           |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `Lint, build, typecheck, test`        | Biome, build, type checks (packages and scripts), script tests, every package's tests with coverage.   |
| `Package checks`                      | publint and Are the Types Wrong, tarball contents, size budgets.                                       |
| `Plan compatibility jobs`             | `bun scripts/ci-matrix.ts --github-output`: turns the manifests into a `floor` and a `latest` matrix.  |
| `React floor`, `React Native floor`   | The `compatibility-floor` job: each package's tests against the oldest versions its peer ranges allow. |
| `React latest`, `React Native latest` | The `compatibility-latest` job: the same against the `latest` dist-tags. Not a gate on pull requests.  |
| `Workflow lint`                       | actionlint.                                                                                            |
| `CI passed`                           | Fails when any job above, other than the `latest` ones, failed or was cancelled.                       |

Every public package of kind `react` gets a React floor and a React latest job, every `react-native`
package the React Native ones, and a `headless` package none. Each job runs
`bun <script> --target <floor|latest> --package-dir <packages/folder>` with
`scripts/compat-react.ts` or `scripts/compat-rn.ts`; the script builds and packs the package's
workspace dependencies itself. `bun run ci:matrix` prints the matrices locally.

While a kind has one package the jobs are called `React floor`, `React Native latest` and so on;
once several packages share a kind they are called `React floor: <npm name>`. Because those names
change when a package is added, **branch protection should require the single `CI passed` check**
and none of the compatibility jobs by name ([release guide](../.github/RELEASING.md#github),
step 3). The `latest` jobs are never required: they test whatever the registry serves that day,
run with `continue-on-error` on pull requests, and fail a run only on `master` and on the weekly
schedule.

Adding a package of a known kind needs no edit of `ci.yml`. A new kind needs an entry in
`scripts/lib/matrix.ts`, a compatibility script, a template and the `KINDS` list in
`scripts/lib/r5n.ts`.

**Running a compatibility job locally.** `--target floor` or `--target latest` is required. With
one package of a kind, the scripts test that package; **once several packages share a kind, pass
`--package-dir`**, or the script stops and asks for it:

```sh
bun scripts/compat-rn.ts --target floor --package-dir packages/otp-react-native
bun scripts/compat-react.ts --target latest --package-dir packages/otp-react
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
| `--dry-run`     | no       | Prints the files it would create, the size-limit change and the manual steps; writes nothing.                 |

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
`LICENSE` (a copy of the root `LICENCE`), `tsconfig.json`, its build configuration (tsdown, or
react-native-builder-bob with `babel.config.cjs` and `tsconfig.build.json`), its test
configuration with a coverage threshold (Vitest 95%, Jest 90%), `src/index.ts` with one
placeholder export, and one smoke test that covers it. The first command also creates
`docs/calendar/README.md` from `templates/product-docs/`; later ones leave an existing
`docs/<product>/` alone. Each appends a size budget of 1 kB to `.size-limit.mjs`, or prints the
entry if it cannot. After `bun install`, CI runs `React floor: @r5n/calendar-react`,
`React Native floor: @r5n/calendar-react-native` and the matching `latest` jobs with no workflow
edit. To make a package depend on the core, add `"@r5n/calendar-core": "workspace:^"` to its
`dependencies` and run `bun install` again.

The generator refuses when the folder exists or a workspace package already has the npm name, never
overwrites a file, and removes what it wrote if a write fails; to regenerate, delete the folder
first. The new manifest copies `license` from the root, `author` and `contributors` from the first
public package that has them, and the `devDependencies` ranges the workspace already uses. The
[templates README](../templates/README.md) lists the templates and their `{{token}}` placeholders;
a leftover token, or `TODO`, `FIXME` or `CHANGEME` in the output, stops the generator before it
writes anything.

**What stays manual.** The generator prints the steps it cannot do; with the documentation
details added, they are:

1. Run `bun install` and commit the updated `bun.lock` (CI installs with a frozen lockfile).
2. Add dependencies on other workspace packages as `workspace:^`, then run `bun install` again.
3. Add a changeset for the first release (`bun run changeset`, a minor bump); see
   [CONTRIBUTING.md](../CONTRIBUTING.md#changesets).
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
9. Tighten the 1 kB size limit once the package has real code.
10. Run `bun run verify`.

## Release flow

Releases are automated with [Changesets](https://github.com/changesets/changesets); the
[release guide](../.github/RELEASING.md) has the details and the owner set-up. In short:

1. A pull request that changes a published package adds a changeset.
2. On `master`, the release workflow opens or updates a "version packages" pull request that
   applies the pending changesets to each package's version and changelog.
3. Merging it publishes every package whose version is not yet on npm, dependencies first. Each
   tarball is packed with `bun pm pack` (which turns `workspace:` ranges into real ones), checked
   against the [tarball rules](#tarball-rules) and published with provenance; each release gets a
   `<name>@<version>` tag and a GitHub release. Stable releases of a `flagship` package get the
   "Latest" badge.

Never run `changeset publish`, `changeset pack` or `npm publish` inside a package folder: they
would publish `workspace:` ranges.

## Conventions

- **British English** in documentation, comments, messages and commit messages (behaviour, colour,
  licence).
- **Support floors.** Each adapter declares the oldest versions it supports in its peer ranges, and
  the [floor jobs](#continuous-integration) test it against them: the newest patch of the minor
  each peer range starts at (for `react-native-otp-inputs`, React Native 0.76.x with React 18.3.x;
  for `@r5n/otp-react`, React 18.2.x). Headless packages have no peers;
  they state their language target (ES2020 for `@r5n/otp-core`). Raising a floor changes the
  manifest, so it needs a changeset that says so.
- **Size budgets.** Every package has entries in `.size-limit.mjs`, set about 10% above the size
  measured when the limit was set. Raise a limit only on purpose, in the change that grows the
  code.
- **Script tests** live next to the scripts (`scripts/**/*.test.ts`), use `node:test` and
  `node:assert/strict`, and run with `bun run test:scripts` (`bun test ./scripts`; a bare
  `bun test` would also pick up the packages' Vitest and Jest suites).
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
- **Changesets.** The `repo` option of `@changesets/changelog-github` in `.changeset/config.json`.
- **Workflows.** `release.yml` checks only the organisation (`github.repository_owner`), so it
  changes only if the organisation does; `ci.yml` and the setup action do not name the repository.
- **Links.** Absolute GitHub links in the issue forms (`.github/ISSUE_TEMPLATE/*.yml`),
  `.github/RELEASING.md`, the root `README.md`, `CONTRIBUTING.md` (the clone command),
  `SECURITY.md`, `CODE_OF_CONDUCT.md`, the package READMEs (npm shows them without the rest of the
  repository), `docs/**`, the first lines of `packages/otp-react-native/CHANGELOG.md` and the
  changesets. Find them with
  `grep -rn "r5n-labs" --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=.claude .`.
- **Outside the repository.** The npm trusted publisher of every package: its repository and
  workflow fields must match exactly, and a connection cannot be edited, so delete it and add a new
  one ([release guide](../.github/RELEASING.md#npm)). Check the `npm` GitHub environment, branch
  protection, Dependabot and private vulnerability reporting after the rename. Local clones need
  `git remote set-url origin <new URL>`.

The npm badges and package names do not depend on the repository name.
