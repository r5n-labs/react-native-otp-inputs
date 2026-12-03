# Releasing

Releases are automated with [Sisyphus](https://www.npmjs.com/package/@r5n/sisyphus) (`sis`, a
development dependency) and two workflows: [`release-pr.yml`](./workflows/release-pr.yml) prepares
a release pull request and [`release.yml`](./workflows/release.yml) publishes it. Each published
package has its own version. Which packages exist is read from the workspace (`packages/*`) and
from the `r5n` block of each `package.json` (see
[Package metadata](#package-metadata-that-drives-the-tooling)); no workflow or script names a
package. Today they are `react-native-otp-inputs`, `@r5n/otp-core` and `@r5n/otp-react`. How the
repository is laid out and how to add a package: [`docs/monorepo.md`](../docs/monorepo.md).

## How a release happens

1. **A change is recorded as a stone**: a small JSON file in
   [`.sisyphus/stones/`](../.sisyphus/stones) with a message and a bump (`major`, `minor`, `patch`)
   per package. There are two ways to get one.
   - **From the commit.** Every commit on `develop` since the last release is read. `feat` is a
     minor bump, `fix` and `perf` a patch, and `!` after the type (or a `BREAKING CHANGE` footer) a
     major. The packages are the ones whose files the commit touches; the scope in the subject
     plays no part. A squash merge takes the pull request title as the commit subject, so the title
     is the release note: write it as a conventional commit. `docs`, `test`, `ci`, `chore`, `style`,
     `build` and `refactor` commits are skipped (`commits.skip` in
     [`.sisyphus/config.json`](../.sisyphus/config.json)), so they release nothing, and so does a
     commit that touches no package (`tools/`, `.github/`, `docs/`). Mark a breaking change of one
     of those types with `!`: the filter only matches them without it.
   - **By hand**, with `bun run stone` (`sis version`), when the note needs more than a title: a
     breaking change with its migration paragraph, a raised support floor, or a release of a
     package that no commit touched.
2. **Release pull request.** On each push to `develop`, `release-pr.yml` runs
   `sis actions release-pr`. It turns the pending stones and the new commits into one pull request,
   **"chore(release): ..."**, from the branch `sisyphus/release` with the label
   `sisyphus-release`. The branch holds one commit with every version bump, the changelogs, the
   archived stones (`.sisyphus/released/<timestamp>/`) and the release plan under `currentRelease`
   in `.sisyphus/config.json`, so its diff and its description show exactly what will be published.
   The branch is rebuilt and force-pushed on every run: edit the stones or the commits that feed it,
   never the branch. The workflow then dispatches CI on the branch, because commits pushed with
   `GITHUB_TOKEN` start no workflows.
3. **Merging that pull request publishes.** The squash merge is a commit
   `chore(release): ...` on `develop`, which starts `release.yml` (and not `release-pr.yml`). One
   job checks out that commit, installs, sets up Node.js, lints and tests it, and runs
   `sis roll --publish-only`. That command refuses to run unless the checkout, every package
   version and the archived stones are what the pull request recorded. It then builds
   (`release.build` in the config: `bun run build`), packs each package with `npm pack` (it
   resolves `workspace:` ranges and drops `devDependencies`), and publishes the packages,
   dependencies first, with `npm publish` and provenance. Last it pushes the
   `<name>@<version>` tags and creates one GitHub release per package. Nothing is bumped at merge
   time.

A package with no pending stone is never released. A package that is not on npm yet and still has
the placeholder version `0.0.0` stays at `0.0.0` until a stone releases it: the generator writes
that stone (`bun run new-package`), but a package added by hand needs one.

Not to be run by hand: `npm publish` inside a package folder (it would leave `"@r5n/otp-core":
"workspace:^"` in the published manifest). The `release` section of `.sisyphus/config.json` keeps
npm, tags, push and GitHub releases switched off, so a `sis roll` on a developer machine only
prepares a local release commit; `release.yml` passes `--npm --tags --create-release` itself.

**What this setup trades.** `sis roll` builds and publishes in one job, because it refuses a
checkout that holds build output it did not make itself. The earlier pipeline built and packed in a
job without publish rights and published in a job with no dependencies installed; this one cannot.
What limits the exposure instead: the job runs only for a commit on `develop` that carries the
prepared release; the install is frozen to `bun.lock`; Bun does not run the install scripts of
dependencies (only `lefthook` is trusted, and `LEFTHOOK=0` turns it off); third-party actions are
pinned to a commit; and the `npm` environment can require a reviewer for every publish (see
[GitHub](#github), step 2).

**Tarballs.** The tarballs that are published are packed by `sis roll` with `npm pack`.
`bun run check:tarballs` packs with `bun pm pack` and applies the rules below to that result. Both
packers resolve `workspace:` ranges and drop `devDependencies`, but the check is not the published
artefact. Inspect the first release (`npm pack <package>@<version>`, then list the tarball) before
relying on the check alone.

**GitHub's "Latest" badge.** `sis roll` creates the releases with `gh release create` and no
`--latest` option, so GitHub gives the badge to the release created last in a run. A prerelease
never takes it. Nothing in this repository chooses which package holds it.

**When a run fails.** A release stops where it failed and keeps what it knows about npm, the tags
and the GitHub releases in a ledger. The workflow saves that ledger as the artifact
`sisyphus-release-state` (30 days). Use **Re-run failed jobs** on the run, within that time:
`sis roll --resume` restores the ledger, verifies what is on npm by SHA-512 and what is on GitHub
by tag and notes, and carries on, so nothing is published twice. A new run of the workflow
(`workflow_dispatch` on `develop`) has no ledger and starts a fresh `--publish-only`: use it only
for a failure that stopped the release before anything was published, such as a missing trusted
publisher.

## Package metadata that drives the tooling

Each published package declares what it is in an `r5n` block of its `package.json` (npm ignores
unknown fields):

```json
"r5n": {
  "product": "otp-inputs",
  "kind": "react-native",
  "tarball": { "allow": [{ "path": "src/**", "reason": "..." }] }
}
```

| Field     | Meaning                                                                                                                        |
| --------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `product` | Required. Groups the packages of one product (`docs/<product>/`).                                                              |
| `kind`    | Required. `headless`, `react` or `react-native`: selects the compatibility jobs, the tarball rules and the generator template. |
| `tarball` | Optional. Documented exceptions to the tarball rules (below). Each needs a `reason`.                                           |

A package without the block, or with an unknown key, fails every script that reads the workspace
with a message that names the package. The tooling that reads it:

- [`tools/ci-matrix.ts`](../tools/ci-matrix.ts) turns `kind` and the peer ranges into the
  compatibility jobs of [`ci.yml`](./workflows/ci.yml): a `react` package gets the React floor and
  latest jobs, a `react-native` package the React Native ones, a `headless` package none. Adding a
  package of a known kind needs no change to `ci.yml`. Print the result with
  `bun run ci:matrix`.
- [`tools/check-tarballs.ts`](../tools/check-tarballs.ts) derives the tarball rules from the
  package itself (below).
- [`tools/new-package.ts`](../tools/new-package.ts) writes the block for a new package.

### Tarball rules

`bun run check:tarballs` (a step of the `Package checks` job) packs each package with `bun pm pack`
and checks the tarball against rules derived from the packed `package.json`; there is no
per-package table to maintain:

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
`docs/calendar/README.md` and the stone of the first release
(`.sisyphus/stones/calendar-react-native-initial-release.json`, a minor bump: it takes the package
from the generator's `0.0.0` to `0.1.0`; edit its message when the first release has more to say),
refuses to overwrite anything, and prints the steps below that it cannot do. `--dry-run` shows what
it would do. The package then passes `bun run verify` and the CI compatibility jobs with no change
to `ci.yml`, `release.yml`, `release-pr.yml` or `.sisyphus/config.json`.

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
   pipeline is on `develop` (npm expects the workflow file in the repository) and no more than two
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
      and only from `develop`; a repository secret would be readable by every workflow. npm tries
      OIDC first and uses the token only as a fallback.
   3. Right after the first release, add a trusted publisher for each new package as in step 2
      (`npm trust github <package> ... --allow-publish`).

4. **Lock down tokens.** Once every package has published through trusted publishing, delete
   the token on npm and the `NPM_TOKEN` environment secret, and set each package's publishing
   access to "Require two-factor authentication and disallow tokens".

Trusted publishing needs npm 11.5.1 or newer on a GitHub-hosted runner. Node.js 24 from
[`.nvmrc`](../.nvmrc) bundles a newer npm, and `release.yml` checks the version before it
publishes. `release.yml` sets `NPM_CONFIG_PROVENANCE=true`; provenance is generated only when
publishing from a public repository.

### GitHub

1. [Actions settings](https://github.com/r5n-labs/react-native-otp-inputs/settings/actions):
   turn **on** "Allow GitHub Actions to create and approve pull requests": the release pull
   request needs it [disabled: the first run of the release workflow on `develop`, on
3 December 2026, stopped at "GitHub Actions is not permitted to create or approve pull
requests"]. Set the default workflow permissions to read-only [currently read-only]. Every
   workflow declares its own permissions.
2. [Environments](https://github.com/r5n-labs/react-native-otp-inputs/settings/environments):
   create the `npm` environment before the first release, so that it can hold the `NPM_TOKEN`
   secret [none yet]. Restrict its deployment branches to `develop` (the publish job runs only for
   a push to `develop`), and optionally add required reviewers so that each publish waits for
   approval: with Sisyphus the job that publishes also builds, so this is the gate that stands
   between a merged release pull request and npm.
3. [Rules](https://github.com/r5n-labs/react-native-otp-inputs/settings/rules): protect `develop`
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
   /.sisyphus/config.json   <owners>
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
fail a run only on `develop` and on the weekly schedule (see the comment in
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
major release, and raise the floor (with a stone) rather than let it fail.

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
stone; the lower bound of every peer range must stay a version the compatibility floor job can
install.

## Checking a release locally

Nothing here writes to npm or GitHub.

```sh
bun run build
bun run check:tarballs        # the tarball rules, derived from each package
bun sis check                 # the pending stones and the versions they would produce
bun sis version --from-commits --dry-run   # the stones the commits since the last release give
bun run release:preview       # sis roll --dry-run: every preflight check and the plan
bun sis roll --preview        # writes the changelogs, prints them, then reverts them
```

`release:preview` refuses a checkout that has uncommitted release files or ignored files outside
`node_modules` and the declared build output (local notes, caches), so run it in a fresh clone of
the branch. It needs `npm` on the path, which resolves the registry. The release workflow itself
(`--publish-only`) can only run on the release pull request's commit.

## Prereleases and maintenance releases

- **Prereleases:** give the stones a `tag`: `bun sis version --tag next ...`, or `"tag": "next"` in
  a stone file. Versions such as `8.1.0-next.0` are published under their tag as the npm dist-tag
  (`next`) and marked as GitHub prereleases; they never take `latest`. Every pending stone must
  agree on the tag, and one release cannot hold stable and prerelease packages together.
  `bun sis check` shows the versions before anything is merged.
- **Leaving a channel:** an untagged stone for a package in `8.0.0-next.0` lands on the stable
  target, `8.0.0`. Write its message as the release note of the stable version. A tagged
  `patch` stone gives `8.0.0-next.1`. Both were checked with `sis check` against a manifest at
  `8.0.0-next.0`; neither has been through a real release yet.
- **Commits during a channel:** the stones that come from commits have no tag, so a `feat` or
  `fix` merged while a channel is open would not stay in it. Give a pull request that belongs to
  the channel a title the commit filter skips (`chore:`) and add its tagged stone by hand, and
  read the release pull request before merging it.
- **Older stable lines:** a stable version below the registry's `latest` must not be published
  under `latest`. The release workflow only publishes from `develop`, so do this by hand.
- **Security fixes for an older line** (for example `react-native-otp-inputs` 7.x, supported until
  30 June 2027, see [`SECURITY.md`](../SECURITY.md)): branch from the release tag
  (`react-native-otp-inputs@7.4.0`), fix and bump there, and publish manually with two-factor
  authentication using `npm publish --tag latest-7`, so that `latest` keeps pointing to 8.x. Then
  tag and create the GitHub release by hand.

## One-off: releasing react-native-otp-inputs 8

This section is the plan for one release and is not part of the generic release flow above.

**Where it stands (3 December 2026).** The v8 code is on `develop`, the default branch (it was
`master` until this date). The three stones in [`.sisyphus/stones/`](../.sisyphus/stones)
(`react-native-otp-inputs` major, `@r5n/otp-core` and `@r5n/otp-react` minor) hold the release
notes. Nothing is published. The first run of `release-pr.yml` planned the release and pushed
`sisyphus/release`, then stopped when it tried to open the pull request (the Actions setting in
[GitHub](#github), step 1), so the first release pull request was opened by hand.

`react-native-otp-inputs` 8 is smoke-tested on the iOS Simulator (iOS 27.1) and on an Android
emulator (API 35, Pixel 7), both in Expo Go debug builds, and in unit tests; release builds,
physical devices, Samsung/SwiftKey keyboards, VoiceOver, TalkBack gestures, TalkBack speech
inside a secure field, the Android notification-shade clipboard pickup and real SMS autofill are
unverified; please report device results. The recommended plan is to ship `8.0.0-next.0` under the
`next` dist-tag first, check it on devices, then release 8.0.0 to `latest`.

**Timing.** Since the merge, the README on GitHub documents v8, while
`npm install react-native-otp-inputs` still gives 7.4.0, which has no `OtpInput` export, so the
quick start fails. Release soon, and until 8.0.0 is on `latest`, make the README's install line
`react-native-otp-inputs@next`.

1. **Finish the owner setup above** (npm scope, the `npm` environment and token, the Actions
   setting, private vulnerability reporting, rules).
2. **Release `8.0.0-next.0`.** In a pull request, add `"tag": "next"` to the three stones, and
   check `bun sis check`: it must list `react-native-otp-inputs@8.0.0-next.0` and
   `@r5n/otp-core@0.1.0-next.0` and `@r5n/otp-react@0.1.0-next.0`. Give the pull request a title
   that is not itself released (`chore: release v8 as a prerelease`). After it merges, the release
   workflow opens the **"chore(release): ..."** pull request. **Add the trusted publisher for
   `react-native-otp-inputs`** (npm step 2), then merge it within two days. The packages are
   published under the `next` dist-tag and the GitHub releases are marked as prereleases; `latest`
   stays 7.4.0. Check with `npm view react-native-otp-inputs dist-tags` and
   `npm view @r5n/otp-core dist-tags`.
3. **Check on devices** with `npm install react-native-otp-inputs@next`. The Simulator and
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

   Fixes found here go in as ordinary pull requests (see "Commits during a channel" above); each
   merge updates the release pull request to `8.0.0-next.1` and so on.
4. **Release 8.0.0.** In a pull request, add an untagged stone for the three packages, for example
   `bun sis version --patch react-native-otp-inputs,@r5n/otp-core,@r5n/otp-react --message "<the 8.0.0 release note>" --yes`.
   `bun sis check` must then list `8.0.0`, `0.1.0` and `0.1.0`. After it merges, the release pull
   request carries those versions; merging it publishes to `latest`. Then switch the README's
   install line back to the plain package name.

Without the `next` step, add nothing: the release pull request opened by the push after the
merge of pull request 323 already carries `8.0.0`, `0.1.0` and `0.1.0`, and merging it puts them on
`latest` at once.
