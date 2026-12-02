# Releasing

Releases are automated with [Changesets](https://github.com/changesets/changesets) and
[`.github/workflows/release.yml`](./workflows/release.yml). Each package has its own version:
`react-native-otp-inputs`, `@r5n/otp-core` and `@r5n/otp-react`.

## How a release happens

1. Every pull request that changes a published package adds a changeset (`bun run changeset`).
2. On each push to `master` with pending changesets, the workflow opens or updates the
   **"chore(release): version packages"** pull request from `changeset-release/master`. It runs
   [`scripts/version.ts`](../scripts/version.ts): `changeset version`, then
   `bun install --lockfile-only` (Changesets does not refresh the workspace versions in
   `bun.lock`), then Biome on the generated files. It then dispatches CI on that branch, because
   commits pushed with `GITHUB_TOKEN` start no workflows.
3. Merging that pull request publishes. The `pack` job builds, runs publint and attw, packs each
   package whose version is not on npm with `bun pm pack`, checks every tarball
   ([`scripts/check-tarballs.ts`](../scripts/check-tarballs.ts) rules), and uploads them. The
   `publish` job (Node.js only, no dependency install) runs
   [`scripts/publish.ts`](../scripts/publish.ts). For each package, dependencies first, it calls
   `npm publish <tarball> --provenance` and then creates the `<name>@<version>` tag and GitHub
   release from the changelog entry. Only `react-native-otp-inputs` releases are marked
   "Latest".

Do not run `changeset publish`, `changeset pack` or `npm publish` inside a package folder.
Changesets 3.1 does not detect Bun and packs with npm, which leaves `"@r5n/otp-core":
"workspace:^"` in the published manifest. Only `bun pm pack` rewrites it to a real range.

A package that fails to publish does not stop the others: packages that do not depend on it are
still published and released, its dependants are skipped, and the job fails at the end with a list
of every failure. For example, a failed `@r5n/otp-react` does not hold back
`react-native-otp-inputs`, but a failed `@r5n/otp-core` holds back both.

Every step can be repeated safely: versions already on npm and releases that already exist are
skipped. After a partial failure (for example, npm succeeded but a GitHub release was not
created), fix the cause and use "Re-run failed jobs" on that run in the
[release workflow runs](https://github.com/r5n-labs/react-native-otp-inputs/actions/workflows/release.yml)
within the 7 days the tarball artefact is kept. A new run (`workflow_dispatch` on `master`) only
publishes versions that are missing from npm; it does not recreate missing GitHub releases.

## Setup that requires the repository owner

These cannot be done from a pull request. Status as read through the GitHub API on
2 December 2026 is in brackets.

### npm

1. **Scope.** Create or confirm ownership of the npm organisation `r5n`
   ([create an organisation](https://www.npmjs.com/org/create)) and give the publishing
   maintainers access. The `@r5n` scope is an unverified assumption of the v8 plan. If it changes,
   rename the packages before the first release.
2. **Trusted publishing for `react-native-otp-inputs`.** After this release pipeline is on
   `master` (npm expects the workflow file in the repository) and no more than two days before
   merging the version pull request (a new configuration expires unless it publishes within two
   days), open the package's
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
3. **First publish of `@r5n/otp-core` and `@r5n/otp-react`.** Trusted publishing can only be
   configured for a package that already exists, so their first versions need a token:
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
   3. Right after the first release, add trusted publishers for both packages as in step 2
      (`npm trust github @r5n/otp-core ...` and `@r5n/otp-react`, with `--allow-publish`).

   Alternatively, publish the first versions of the two packages by hand, with your own
   two-factor prompt: run `bun scripts/publish.ts pack --out-dir <dir>` on the merged version
   commit, then `npm publish <dir>/<tarball> --access public --tag <dist-tag>` for core, then
   react, with the dist-tags from `<dir>/release-plan.json`. Then re-run the release workflow,
   which skips them and publishes `react-native-otp-inputs`.
4. **Lock down tokens.** Once all three packages have published through trusted publishing, delete
   the token on npm and the `NPM_TOKEN` environment secret, and set each package's publishing
   access to "Require two-factor authentication and disallow tokens".

Trusted publishing needs npm 11.5.1 or newer on a GitHub-hosted runner. Node.js 24 from
[`.nvmrc`](../.nvmrc) bundles a newer npm, and `scripts/publish.ts` checks the version.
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
   [not protected]. Require pull requests, block force pushes and deletion, and require these
   status checks: `Lint, build, typecheck, test`, `Package checks`, `React Native floor`,
   `React floor`, `Workflow lint`. Do not require `React Native latest` or `React latest`: they
   test whatever the registry serves that day (see the comment in
   [`ci.yml`](./workflows/ci.yml)). Optionally restrict creation of tags matching `*@*` to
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
   /scripts/                <owners>
   /.changeset/config.json  <owners>
   /package.json            <owners>
   /bun.lock                <owners>
   /packages/*/package.json <owners>
   ```

## Releasing v8: recommended plan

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

## What the compatibility jobs prove

The workspace tests each adapter with one pinned React version. The compatibility jobs back the
peer ranges by running the adapter's own test suite, sources and tests unchanged, in an isolated
install with other versions and with `@r5n/otp-core` packed from the workspace. The floor jobs are
required checks; the `latest` jobs are not, and fail a run only on `master` and on the weekly
schedule (see the comment in [`ci.yml`](./workflows/ci.yml)).

**React Native** ([`scripts/compat-rn.ts`](../scripts/compat-rn.ts), Jest):

| Target | React Native                        | React                         | Test renderer                                                 |
| ------ | ----------------------------------- | ----------------------------- | ------------------------------------------------------------- |
| floor  | newest patch of 0.76 (0.76.9 today) | newest patch of 18.3 (18.3.1) | `@testing-library/react-native` 13 with `react-test-renderer` |
| latest | the `latest` dist-tag               | the version its renderer pins | `@testing-library/react-native` 14 with `test-renderer`       |

Both run the same tests. On the floor, the tests that need `<Activity>` (React 19.2) and the one
for queued announcements (missing from the React Native 0.76 Jest mock) are skipped; the rest of
those tests cover the same behaviour on every version.

The suite uses the React Native Jest preset, whose native modules are mocked, and Babel compiles the
sources. A green floor job means the JavaScript works with those versions of React Native and React.
It does not build the iOS or Android app, exercise a real keyboard, SMS autofill, the clipboard or a
screen reader on a device, or compare the old architecture with the New Architecture. The built
`lib` (ES modules and CommonJS) is checked by the `Package checks` job instead (publint, Are the
Types Wrong, tarball contents). Check device behaviour by hand before a major release, and raise
the floor (with a changeset) rather than let it fail.

**React** ([`scripts/compat-react.ts`](../scripts/compat-react.ts), Vitest with happy-dom):

| Target | React and React DOM                            | Types                               |
| ------ | ---------------------------------------------- | ----------------------------------- |
| floor  | newest patch of the peer minimum's minor       | newest `@types/react` of that minor |
| latest | the `latest` dist-tag (Dependabot skips React) | newest `@types/react` of that minor |

The job type-checks the library sources against those types, then runs the client, server
rendering and hydration tests. It does not run a real browser; browser behaviour was verified by
hand in Chrome. To try a lower floor before changing the peer range, pass a version:
`bun scripts/compat-react.ts --target floor --react 18.2.0`.

Run a target locally with `bun run --filter @r5n/otp-core build` and then
`bun scripts/compat-rn.ts --target floor` or `bun scripts/compat-react.ts --target floor` (or
`latest`). Add `--keep` to inspect the install.

## Checking a release locally

Nothing here writes to npm or GitHub.

```sh
bun run build
bun run check:tarballs                               # allow-list, entry points, no workspace: ranges
bun scripts/publish.ts plan                          # what is unpublished or has no release
bun scripts/publish.ts pack --out-dir /tmp/release   # pack and check what would be published
bun scripts/publish.ts publish --from /tmp/release   # npm publish --dry-run, prints gh commands
```

`publish --execute` refuses to run outside GitHub Actions on `master` of
`r5n-labs/react-native-otp-inputs`.

## Prereleases and maintenance releases

- **Prereleases:** run `bun run changeset pre enter next` in a pull request. Versions such as
  `8.1.0-next.0` are published under their prerelease identifier as the npm dist-tag (`next`)
  and marked as GitHub prereleases. Leave with `bun run changeset pre exit`.
- **7.x security fixes** (supported until 30 June 2027, see [`SECURITY.md`](../SECURITY.md)): the
  workflow only publishes from `master`. Branch from the `react-native-otp-inputs@7.4.0` tag,
  fix and bump there, and publish manually with two-factor authentication using
  `npm publish --tag latest-7`, so that `latest` keeps pointing to 8.x. Then tag and create the
  GitHub release by hand.
