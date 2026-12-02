# Changesets

This folder holds [Changesets](https://github.com/changesets/changesets): one Markdown file per
user-visible change, naming the packages it affects and the semver bump each needs.

Add one with `bun run changeset` in any pull request that changes a published package
(`react-native-otp-inputs`, `@r5n/otp-core`, `@r5n/otp-react`). Documentation-only or tooling-only
changes do not need one.

Each package is versioned independently. Versions and changelogs are produced by the release
workflow; do not run `changeset version` or `changeset publish` by hand (the latter would publish
`workspace:^` ranges). How releases work: [`.github/RELEASING.md`](../.github/RELEASING.md).

Configuration: [`config.json`](./config.json). Reference:
[Changesets documentation](https://github.com/changesets/changesets/tree/main/docs).
