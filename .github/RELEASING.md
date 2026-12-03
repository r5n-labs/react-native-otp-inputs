# Releasing

Releases are automated with [Changesets](https://github.com/changesets/changesets) and
[`.github/workflows/release.yml`](./workflows/release.yml). Each published package has its own
version. Which packages exist is read from the workspace (`packages/*`) and from the `r5n` block of
each `package.json` (see [Package metadata](#package-metadata-that-drives-the-tooling)); no
workflow or script names a package. Today they are `react-native-otp-inputs`, `@r5n/otp-core` and
`@r5n/otp-react`. How the repository is laid out and how to add a package:
[`docs/monorepo.md`](../docs/monorepo.md).

## How a release happens

1. Every pull request that changes a published package adds a changeset (`bun run changeset`).
2. On each push to `master` with pending changesets, the workflow opens or updates the
   **"chore(release): version packages"** pull request from `changeset-release/master`. It runs
   [`tools/version.ts`](../tools/version.ts): `changeset version`, then
   `bun install --lockfile-only` (Changesets does not refresh the workspace versions in
   `bun.lock`), then Biome on the generated files. It then dispatches CI on that branch, because
   commits pushed with `GITHUB_TOKEN` start no workflows.
3. Merging that pull request publishes. The `pack` job builds, runs publint and Are the Types Wrong?
   on every package (`bun run check:packages`), packs each package whose version is not on npm with
   `bun pm pack`, checks every tarball ([`tools/check-tarballs.ts`](../tools/check-tarballs.ts)
   rules), and uploads them. Everything up to here runs on Bun. The `publish` job is the one job
   that needs Node.js (`npm publish` is the only publish path with provenance and trusted
   publishing), and it installs no dependencies and has no Bun; it runs
   [`tools/publish.ts`](../tools/publish.ts). For each package, dependencies first, it calls
   `npm publish <tarball> --provenance` and then creates the `<name>@<version>` tag and GitHub
   release from the changelog entry. Only stable releases of a package whose `r5n` block says
   `"flagship": true` are marked "Latest" (today `react-native-otp-inputs`); a repository has one
   "Latest" badge, so give the flagship flag to one package per product at most, and expect the
   most recent flagship release to hold it. A prerelease, a maintenance release or a package
   without the flag never takes it.

A package that is not on npm and still has the placeholder version `0.0.0` has had no release
prepared (the usual cause is a missing changeset: the generator creates packages at `0.0.0` and
writes one, but a package added by hand may not have it). `pack` skips it with a warning ("add a
changeset for `<name>`"), skips the packages that install it, because npm could not install them
either, and packs everything else, so one forgotten changeset does not hold back a security fix for
another package. `publish` never sends `0.0.0` to npm, whatever the plan says.

Do not run `changeset publish`, `changeset pack` or `npm publish` inside a package folder.
Changesets 3.1 does not detect Bun and packs with npm, which leaves `"@r5n/otp-core":
"workspace:^"` in the published manifest. Only `bun pm pack` rewrites it to a real range.

A package that fails to publish does not stop the others: packages that do not depend on it are
still published and released, its dependants are skipped, and the job fails at the end with a list
of every failure. A package is held back only by the workspace packages it installs
(`dependencies`, `peerDependencies`, `optionalDependencies`): for example, a failed
`@r5n/otp-react` does not hold back `react-native-otp-inputs`, but a failed `@r5n/otp-core` holds
back both.

Every step can be repeated safely: versions already on npm and releases that already exist are
skipped. After a partial failure (for example, npm succeeded but a GitHub release was not
created), fix the cause and use "Re-run failed jobs" on that run in the
[release workflow runs](https://github.com/r5n-labs/react-native-otp-inputs/actions/workflows/release.yml)
within the 7 days the tarball artefact is kept. A new run (`workflow_dispatch` on `master`) only
publishes versions that are missing from npm; it does not recreate missing GitHub releases.

## Package metadata that drives the tooling

Each published package declares what it is in an `r5n` block of its `package.json` (npm ignores
unknown fields):

```json
"r5n": {
  "product": "otp-inputs",
  "kind": "react-native",
  "flagship": true,
  "tarball": { "allow": [{ "path": "src/**", "reason": "..." }] }
}
```

| Field      | Meaning                                                                                                                        |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `product`  | Required. Groups the packages of one product (`docs/<product>/`, one flagship at most).                                        |
| `kind`     | Required. `headless`, `react` or `react-native`: selects the compatibility jobs, the tarball rules and the generator template. |
| `flagship` | Optional. Its stable releases get GitHub's "Latest" badge (`tools/publish.ts`).                                                |
| `tarball`  | Optional. Documented exceptions to the tarball rules (below). Each needs a `reason`.                                           |

A package without the block, or with an unknown key, fails every script that reads the workspace
with a message that names the package. The tooling that reads it:

- [`tools/ci-matrix.ts`](../tools/ci-matrix.ts) turns `kind` and the peer ranges into the
  compatibility jobs of [`ci.yml`](./workflows/ci.yml): a `react` package gets the React floor and
  latest jobs, a `react-native` package the React Native ones, a `headless` package none. Adding a
  package of a known kind needs no change to `ci.yml`. Print the result with
  `bun run ci:matrix`.
- [`tools/check-tarballs.ts`](../tools/check-tarballs.ts) and `tools/publish.ts pack` derive
  the tarball rules from the package itself (below).
- [`tools/publish.ts`](../tools/publish.ts) publishes every public workspace package in
  dependency order and reads `flagship`.
- [`tools/new-package.ts`](../tools/new-package.ts) writes the block for a new package.

### Tarball rules

`bun run check:tarballs` (and the `pack` step of the release) packs each package with
`bun pm pack` and checks the tarball against rules derived from the packed `package.json`; there is
no per-package table to maintain:

- What may ship is what `files` lists (a negated entry excludes), plus `package.json`, the README,
  the licence and `CHANGELOG.md`, and the targets of `main`, `module`, `types`, `bin` and
  `exports`. A package without `files` is rejected, and so is a `files` entry that matches nothing
  (an unbuilt package).
- Every target of `main`, `module`, `types`, `bin`, the other entry fields and every `exports`
  condition must be in the tarball, also in nested `package.json` stubs such as `dom/package.json`.
  `exports` must define `"."`.
- Never in a tarball, whatever `files` says: test and type-test files, `__tests__`-style folders,
  coverage, `tsconfig*.json`, tool configuration, editor and CI folders, lockfiles, build caches,
  logs, and credentials (`.env*`, `.npmrc`, keys and certificates).
- The `kind` adds rules. A `headless` or `react` package ships its build output only: no `src/` and
  no source maps. A `react-native` package may ship `src/` (Metro resolves the `source` condition)
  and then its source maps. Peer dependencies must match the kind: `headless` has no `react` or
  `react-native` peer, `react` has `react` and no `react-native`, `react-native` has both.
- The packed manifest must be the workspace package (name and version), not `"private"`, and have
  no `workspace:`, `catalog:`, `link:`, `file:`, `portal:` or `patch:` range. A range for another
  workspace package must accept its version, and that package must be public: a private workspace
  package is never published, so `dependencies`, `peerDependencies` and `optionalDependencies` may
  not name one (also reported when the workspace is read, by every script and by the `plan` job;
  `devDependencies` may, for example a shared test helper). `repository` must point to the GitHub repository of
  the root `package.json`, with `repository.directory` equal to the package folder, because npm
  provenance compares it.

A package that really needs something else documents it in `r5n.tarball.allow`:

```json
"tarball": {
  "allow": [{ "path": "templates/**", "reason": "read by the CLI at runtime" }]
}
```

`path` is a `files`-style glob relative to the package (`*` stays within a folder, `**` crosses
folders). Files it matches are exempt from the allow-list, kind and source-map rules and the
forbidden-file patterns, but never from the credentials rule. An exception that matches no file in
the tarball is itself reported: remove it when it is no longer needed.

## Adding a package

```sh
bun run new-package -- --product calendar --kind react-native --name calendar-react-native --scope @r5n
```

creates `packages/calendar-react-native/` from `templates/react-native/` (manifest with its `r5n`
block, build, TypeScript and test configuration, a smoke test, a README and a size budget in
`r5n.size`),
`docs/calendar/README.md` and the changeset of the first release
(`.changeset/calendar-react-native-initial-release.md`, a minor bump; edit its line when the first
release has more to say), refuses to overwrite anything, and prints the steps below that it cannot
do. `--dry-run` shows what it would do. The package then passes `bun run verify` and the CI
compatibility jobs with no change to `ci.yml`, `release.yml`, `publish.ts` or `tarball.ts`.

What stays manual, and why it matters for releases:

1. `bun install`, and commit the updated `bun.lock` (CI installs with a frozen lockfile).
2. A `.github/CODEOWNERS` entry, once the repository has that file (see
   [GitHub](#github) step 5).
3. The npm name and scope: confirm that the name is free and that you own the scope.
4. After the first publish, a trusted publisher for the package on npm (see [npm](#npm)); the first
   publish of a package needs the token fallback or a manual publish, because trusted publishing
   can only be configured for a package that exists.
5. The package in the "Package" dropdown of the issue forms in
   [`ISSUE_TEMPLATE`](./ISSUE_TEMPLATE).

The `--name` is checked against the rules npm applies to new packages (lower case, no
`node_modules`, `favicon.ico` or core module name, at most one `/`), and `--description` may not
contain placeholder text. A package that depends on another one lists it as `"workspace:^"` in
`dependencies` and `bun install` links it; the other package must be public (see
[Tarball rules](#tarball-rules)).

## Setup that requires the repository owner

These cannot be done from a pull request. Status as read through the GitHub API on
2 December 2026 is in brackets.

### npm

1. **Scope.** Create or confirm ownership of the npm organisation `r5n`
   ([create an organisation](https://www.npmjs.com/org/create)) and give the publishing
   maintainers access. The `@r5n` scope is an unverified assumption of the v8 plan. If it changes,
   rename the packages before the first release.
2. **Trusted publishing, per package.** Every published package needs its own trusted publisher.
   Today `react-native-otp-inputs` is the one that already exists on npm. After this release
   pipeline is on `master` (npm expects the workflow file in the repository) and no more than two
   days before merging the version pull request (a new configuration expires unless it publishes
   within two days), open the package's
   [settings](https://www.npmjs.com/package/react-native-otp-inputs/access) and add a trusted
   publisher: GitHub Actions, organisation `r5n-labs`, repository `react-native-otp-inputs`,
   workflow filename `release.yml`, environment `npm`. Every field must match exactly. Under
   **Allowed actions**, tick **`npm publish`**: new configurations allow only `npm stage publish`
   by default, and the release job runs `npm publish`, which would then be refused. The CLI
   equivalent (npm 11.15.0 or newer, two-factor authentication on your account, signed in
   interactively rather than with a token):

   ```sh
   npm trust github react-native-otp-inputs --file release.yml \
     --repo r5n-labs/react-native-otp-inputs --env npm --allow-publish
   ```

   A connection's fields cannot be edited later; if one exists without `npm publish`, delete it
   and add a new one.
3. **First publish of a new package** (today `@r5n/otp-core` and `@r5n/otp-react`). Trusted
   publishing can only be configured for a package that already exists, so the first version
   needs a token:
   1. On npm, open **Access Tokens** from your profile picture and generate a new granular access
      token ([how](https://docs.npmjs.com/creating-and-viewing-access-tokens)). Under **Packages
      and scopes**, choose **Read and write (publish and stage)**, then **Only
      select packages and scopes**, and select the scope `@r5n` only. Leave **Organizations** at
      **No access**: organisation access manages members and teams, and does not allow
      publishing. Tick **Bypass two-factor authentication**; without it npm asks for a one-time
      password, which fails in CI (`EOTP`). Choose the shortest expiry that covers the release.
   2. Store it as the **environment secret** `NPM_TOKEN` of the `npm` environment (see GitHub
      step 2 below), not as a repository secret. Only the publish job runs in that environment,
      and only from `master`; a repository secret would be readable by every workflow. npm tries
      OIDC first and uses the token only as a fallback, and the script never prints it.
   3. Right after the first release, add a trusted publisher for each new package as in step 2
      (`npm trust github <package> ... --allow-publish`).

   Alternatively, publish the first versions by hand, with your own two-factor prompt: run
   `bun tools/publish.ts pack --out-dir <dir>` on the merged version commit, then
   `npm publish <dir>/<tarball> --access public --tag <dist-tag>` for each new package in the
   order of `<dir>/release-plan.json`, with the dist-tags it records. Then re-run the release
   workflow, which skips them and publishes the rest.
4. **Lock down tokens.** Once every package has published through trusted publishing, delete
   the token on npm and the `NPM_TOKEN` environment secret, and set each package's publishing
   access to "Require two-factor authentication and disallow tokens".

Trusted publishing needs npm 11.5.1 or newer on a GitHub-hosted runner. Node.js 24 from
[`.nvmrc`](../.nvmrc) bundles a newer npm, and `tools/publish.ts` checks the version.
Provenance is generated only when publishing from a public repository.

### GitHub

1. [Actions settings](https://github.com/r5n-labs/react-native-otp-inputs/settings/actions):
   keep "Allow GitHub Actions to create and approve pull requests" enabled; the version pull
   request needs it [enabled]. Set the default workflow permissions to read-only [currently
read and write]. Every workflow declares its own permissions.
2. [Environments](https://github.com/r5n-labs/react-native-otp-inputs/settings/environments):
   create the `npm` environment before the first release, so that it can hold the `NPM_TOKEN`
   secret [none yet]. Restrict its deployment branches to `master`, and optionally add required
   reviewers so that each publish waits for approval.
3. [Rules](https://github.com/r5n-labs/react-native-otp-inputs/settings/rules): protect `master`
   [not protected]. Require pull requests, block force pushes and deletion, and require one status
   check: **`CI passed`**. It is the last job of [`ci.yml`](./workflows/ci.yml) and fails when
   `Check, build, test`, `Package checks`, `Workflow lint`, the planning job or any
   floor compatibility job did not pass (it is skipped when the whole run is cancelled by a newer
   push), so it covers every package, present and future. Do not require the compatibility jobs by name: they are named after the packages they
   test (`React floor`, `React Native floor`, and `React floor: <package>` once a second package
   has that kind), so their names change when a package is added; and the `latest` jobs test
   whatever the registry serves that day (see the comment in [`ci.yml`](./workflows/ci.yml)). If
   you have already required the individual job names, replace them by `CI passed` before adding a
   second package of a kind. Optionally restrict creation of tags matching `*@*` to
   administrators and GitHub Actions, and require review from code owners (step 5).
4. [Security settings](https://github.com/r5n-labs/react-native-otp-inputs/settings/security_analysis):
   enable private vulnerability reporting **before merging the v8 branch**: [`SECURITY.md`](../SECURITY.md),
   the issue template chooser and the security-contact template all send reporters there
   [disabled]. Enable Dependabot alerts. Dependabot does not support security updates for Bun,
   so the weekly version updates in [`dependabot.yml`](./dependabot.yml) are what keep
   dependencies current.
5. **Code owners (owner decision).** There is no `CODEOWNERS` file, because the repository belongs
   to an organisation and no maintainer handle or team has been confirmed. To make the release
   pipeline, the publishing scripts and the manifests reviewable only by maintainers, add
   `.github/CODEOWNERS` with a real team (`@r5n-labs/<team>`) or user handles that have write
   access in place of `<owners>`, and turn on "Require review from Code Owners" in the rule set:

   ```text
   # Changes here can publish to npm or change what is published.
   /.github/                <owners>
   /tools/                  <owners>
   /templates/              <owners>
   /.changeset/config.json  <owners>
   /package.json            <owners>
   /bun.lock                <owners>
   /packages/*/package.json <owners>
   ```

## What the compatibility jobs prove

The workspace tests each package with one pinned React (and React Native) version. The
compatibility jobs back the peer ranges by running the package's own test suite, sources and tests
unchanged, in an isolated install with other versions, with the package's workspace dependencies
built and packed from the workspace. They are generated from the manifests (see
[Package metadata](#package-metadata-that-drives-the-tooling)): every public package of kind
`react` or `react-native` gets a `floor` and a `latest` job, named `React floor`,
`React Native latest` and so on (`React floor: <package>` when several packages share the kind).
The floor jobs gate pull requests through `CI passed`; the `latest` jobs are not required, and
fail a run only on `master` and on the weekly schedule (see the comment in
[`ci.yml`](./workflows/ci.yml)).

**`react-native` kind** ([`tools/compat-rn.ts`](../tools/compat-rn.ts), `bun test`):

| Target | React Native                                                           | React                                                     | Test renderer                                           |
| ------ | ---------------------------------------------------------------------- | --------------------------------------------------------- | ------------------------------------------------------- |
| floor  | newest patch of the `react-native` peer minimum's minor (0.86.3 today) | newest patch of the `react` peer minimum's minor (19.2.x) | `@testing-library/react-native` 14 with `test-renderer` |
| latest | the `latest` dist-tag                                                  | the version its renderer pins                             | `@testing-library/react-native` 14 with `test-renderer` |

Both run the same tests, and nothing is skipped on a supported version.

React Native cannot load under Bun (Flow-typed sources, native module start-up), so the suite runs
against the shared `react-native` test double in
[`packages/test-react-native`](../packages/test-react-native) (`@r5n/test-react-native`, private,
never published), which the fixture installs from a tarball like any other workspace dependency.
The React Native version therefore reaches the suite through a type check: `tsc` compiles the
package's sources, its tests and the double's conformance file against the real React Native types
of the target, and the check fails when the double provides a member that those types lack or
declare differently. The script refuses a type check that does not compile the conformance file.

A green floor job means the JavaScript works with those versions of React Native and React. It does
not build the iOS or Android app, run the real `TextInput` bridge, exercise a real keyboard, SMS
autofill, the clipboard or a screen reader on a device, or the native renderer of the New
Architecture. The built `lib` (ES modules and CommonJS) is checked by the `Package checks` job
instead (publint, Are the Types Wrong, tarball contents, and the built entries loaded under Bun and
Node). Check device behaviour by hand before a
major release, and raise the floor (with a changeset) rather than let it fail.

**`react` kind** ([`tools/compat-react.ts`](../tools/compat-react.ts), `bun test` with happy-dom):

| Target | React and React DOM                            | Types                               |
| ------ | ---------------------------------------------- | ----------------------------------- |
| floor  | newest patch of the peer minimum's minor       | newest `@types/react` of that minor |
| latest | the `latest` dist-tag (Dependabot skips React) | newest `@types/react` of that minor |

The job type-checks the library sources against those types, then runs the package's tests (for
`@r5n/otp-react`: client, server rendering and hydration). It does not run a real browser. A test
that needs a newer React than the floor has can skip itself there; `@r5n/otp-react` does so for
`<Activity>`, which starts in React 19.2, on its 19.0 floor. To try a different version before
changing the peer range, pass one: `bun tools/compat-react.ts --target floor --react 19.2.9`.

The floor is the lowest version the peer range accepts: `>=X.Y[.Z]`, `^X.Y[.Z]`, `~X.Y[.Z]` and
`||` alternatives (`^19.0 || ^20` has the floor 19.0.0) all work, with or without an upper bound
(`>=19.0 <21`). A range with no lower bound (`*`, `<21`), an exclusive one (`>19.0.0`) or a
prerelease cannot give a floor: the plan job then fails for every pull request, with the package,
the field and the file to edit named, and it also fails when a kind's peers are missing. Run a
target locally with
`bun tools/compat-rn.ts --target floor` or `bun tools/compat-react.ts --target floor` (or
`latest`); add `--package-dir packages/<folder>` to choose a package (without it the script tests
the only package of its kind, and fails asking for the option when there are several) and `--keep`
to inspect the install. The type checks and tests of both scripts run on Bun, so they need no
Node.js.

The scripts build and pack the workspace packages the package references, because none of them is
on npm at this version, and install them from the tarballs: every workspace package named in
`dependencies`, `devDependencies`, `peerDependencies` or `optionalDependencies` (a shared test
helper, a peer on the core), and what those packages install in turn. A workspace peer is installed
as a dependency of the fixture. A `workspace:` reference to a package that is not in the workspace
fails early, naming the package, the field and the dependency.

## Support floors

The lowest React and React Native versions a package accepts are stated once, in
[`tools/lib/floors.ts`](../tools/lib/floors.ts): React 19 (`>=19`) for the web packages, and React
Native 0.86 with React 19.2.3 (`react-native >=0.86`, `react >=19.2.3`) for the React Native
packages. The package generator renders them into new packages, and a test fails when a template or
a package in the repository claims less. The compatibility jobs derive their floor jobs from each
package's own peer ranges, not from that file.

Policy: the React Native floor of an adapter is the lowest version that
[reactnative.dev/releases](https://reactnative.dev/releases/overview) lists as Active or End of Cycle
when the major version is released (the project supports the latest stable release and the previous
two), with the React version that release itself accepts. The React floor of a web package follows
React, not React Native. Floors are raised only in a major release, with the reason in the
changeset; the lower bound of every peer range must stay a version the compatibility floor job can
install.

## Checking a release locally

Nothing here writes to npm or GitHub.

```sh
bun run build
bun run check:tarballs                               # tarball rules, derived from each package
bun tools/publish.ts plan                          # what is unpublished or has no release
bun tools/publish.ts pack --out-dir <empty dir>    # pack and check what would be published (warns about packages at 0.0.0)
bun tools/publish.ts publish --from <empty dir>    # npm publish --dry-run, prints gh commands
```

`publish --execute` refuses to run outside GitHub Actions on the base branch of the repository in
the root `package.json`.

## Prereleases and maintenance releases

- **Prereleases:** run `bun run changeset pre enter next` in a pull request. Versions such as
  `8.1.0-next.0` are published under their prerelease identifier as the npm dist-tag (`next`)
  and marked as GitHub prereleases. Leave with `bun run changeset pre exit`. A prerelease never
  takes `latest`: an identifier that npm or this tooling reserves (`latest`, `latest-<n>`, `x`) or
  a number (`1.0.0-0`) is published under `next`, and a prerelease never takes GitHub's "Latest"
  either.
- **Older stable lines:** a stable version below the registry's `latest` is published under
  `latest-<major>` (for example `7.4.1` while 8.x is current), never under `latest`.
- **Security fixes for an older line** (for example `react-native-otp-inputs` 7.x, supported until
  30 June 2027, see [`SECURITY.md`](../SECURITY.md)): the
  workflow only publishes from `master`. Branch from the release tag (`react-native-otp-inputs@7.4.0`),
  fix and bump there, and publish manually with two-factor authentication using
  `npm publish --tag latest-7`, so that `latest` keeps pointing to 8.x. Then tag and create the
  GitHub release by hand.

## One-off: releasing react-native-otp-inputs 8

This section is the plan for one release and is not part of the generic release flow above.

`react-native-otp-inputs` 8 is smoke-tested on the iOS Simulator (iOS 27.1) and on an Android
emulator (API 35, Pixel 7), both in Expo Go debug builds, and in unit tests; release builds,
physical devices, Samsung/SwiftKey keyboards, VoiceOver, TalkBack gestures, TalkBack speech
inside a secure field, the Android notification-shade clipboard pickup and real SMS autofill are
unverified; please report device results.
The v8 branch does not enter prerelease mode by itself. The recommended plan is to ship
`8.0.0-next.0` under the `next` dist-tag first, check it on devices, then release 8.0.0 to
`latest`.

**Timing.** From the moment the v8 branch is merged, the README on GitHub documents v8, while
`npm install react-native-otp-inputs` still gives 7.4.0, which has no `OtpInput` export, so the
quick start fails. Merge the branch and the version pull request it opens on the same day, and
until 8.0.0 is on `latest`, make the README's install line `react-native-otp-inputs@next`.

1. **Before merging the v8 branch**, finish the owner setup above (npm scope, `npm` environment
   and token, private vulnerability reporting, rules), then enter prerelease mode on the branch:

   ```sh
   bun run changeset pre enter next
   git add .changeset/pre.json
   git commit -m "chore(release): enter next prerelease mode"
   git push
   ```

2. **Merge the v8 branch.** The release workflow opens
   **"chore(release): version packages (next)"**. Its description starts with a pre-mode warning,
   and it sets `react-native-otp-inputs` to `8.0.0-next.0` and both `@r5n` packages to
   `0.1.0-next.0`, with changelog entries. The changeset files stay in `.changeset/`
   (`pre.json` records them as used) so that the final release lists them again.
3. **Add the trusted publisher for `react-native-otp-inputs`** (npm step 2), then **merge the
   version pull request** within two days. The packages are published under the `next`
   dist-tag and the GitHub releases are marked as prereleases; `latest` stays 7.4.0. Check with
   `npm view react-native-otp-inputs dist-tags` and `npm view @r5n/otp-core dist-tags`.
4. **Check on devices** with `npm install react-native-otp-inputs@next`. The Simulator and
   emulator runs covered typing, deletion, paste, the caret, fast typing in debug builds,
   controlled transforms, dark mode, large text, Gboard, rotation on Android and the TalkBack
   reading of the field. What remains:
   - **Release builds**, typing fast (React Native issue 58904), on both platforms.
   - **Physical devices:** a standard iPhone and an iPad, Android phones on API levels other than
     35, tablets and foldables. On a physical iPhone, the paste permission alert and how often it
     appears (#250), and clipboard autofill of a code copied in another app (empty in the
     Simulator). On Android, the default export's `secureTextEntry` as a secure field with a
     number pad.
   - **Keyboards:** Samsung Keyboard and SwiftKey, hardware keyboards and IME languages.
   - **TalkBack gestures and focus order:** double-tap to activate, swipe navigation, and the focus
     order across the screen's other controls; what TalkBack speaks inside a secure field (the
     default export's `secureTextEntry` on Android).
   - **Android notification-shade clipboard pickup:** with the field focused, copy a code from an
     SMS notification and close the shade; the code should be applied once. Check it in a
     development build, not Expo Go, which does not deliver React Native's `AppState` `focus`
     event.
   - **VoiceOver:** one stop on the field with its label and progress, the "Code complete" and
     "Incorrect code" announcements, and the typing echo with `mask`.
   - **Real SMS autofill:** the iOS QuickType "From Messages" code, domain-bound codes and a code
     inserted twice; Android's SMS suggestions ("Autofill with Google") and the SMS User Consent
     recipe.
   - **The default export's `isRTL`** in a right-to-left app, all four combinations of `isRTL` and
     `I18nManager.isRTL`.
   - **Props not exercised yet:** `autoFocus` during a navigation transition, `disabled`,
     `blurOnComplete`, `renderCell` and custom layouts with `useOtpInput`.

   Fixes found here go in as ordinary pull requests with changesets; each merge produces
   `8.0.0-next.1`, `8.0.0-next.2` and so on, through the same version pull request.
5. **Leave prerelease mode** in a pull request:

   ```sh
   git switch -c release/exit-next origin/master
   bun run changeset pre exit
   git add .changeset/pre.json
   git commit -m "chore(release): leave next prerelease mode"
   git push -u origin release/exit-next
   ```

   After it is merged, the version pull request is titled **"chore(release): version packages"**
   (no suffix). It sets `8.0.0`, `0.1.0` and `0.1.0`, writes the final changelog entries, and
   deletes the changeset files and `pre.json`. Merging it publishes to `latest` and marks the
   `react-native-otp-inputs@8.0.0` GitHub release as "Latest". Then switch the README's install
   line back to the plain package name.

Without prerelease mode, merging the v8 branch opens that final version pull request directly,
and merging it puts 8.0.0 on `latest` at once.
