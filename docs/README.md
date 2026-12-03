# Documentation

This repository holds R5N's frontend packages, grouped by product. Each product keeps its
documentation in its own folder, `docs/<product>/`, with a README that indexes it. The pages
about the repository itself sit at the top level.

## Products

### OTP inputs

One-time code inputs built from one real text field with cells drawn over it: a headless core and
adapters for React Native and React. Index: [OTP inputs documentation](otp-inputs/README.md).

| Package                   | For                    | Start here                                                    | Reference                                       |
| ------------------------- | ---------------------- | ------------------------------------------------------------- | ----------------------------------------------- |
| `react-native-otp-inputs` | React Native and Expo  | [Getting started](otp-inputs/react-native/getting-started.md) | [API reference](otp-inputs/react-native/api.md) |
| `@r5n/otp-react`          | React DOM              | [Getting started](otp-inputs/react/getting-started.md)        | [API reference](otp-inputs/react/api.md)        |
| `@r5n/otp-core`           | Any framework, or none | [Overview](otp-inputs/core/overview.md)                       | [API reference](otp-inputs/core/api.md)         |

Also: [which package to use](otp-inputs/getting-started.md),
[examples with recordings](otp-inputs/examples.md),
[migrating from v7 to v8](otp-inputs/migration/v7-to-v8.md),
[recipes for other frameworks](otp-inputs/recipes/README.md),
[React Native platform notes](otp-inputs/platform-notes/react-native.md),
[architecture](otp-inputs/architecture.md) and the [FAQ](otp-inputs/faq.md).

## The repository

| Page                                        | Covers                                                                                                                           |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| [Monorepo guide](monorepo.md)               | layout, the toolchain, naming, package kinds, package metadata, adding a package, release flow, conventions                      |
| [Contributing](../CONTRIBUTING.md)          | set-up, scripts, tests, release notes, code style, reporting platform bugs                                                       |
| [Releasing](../.github/RELEASING.md)        | how a release happens, package metadata, tarball rules, compatibility jobs, owner set-up for npm and GitHub, the v8 release plan |
| [Package templates](../templates/README.md) | the generator's templates and their placeholders                                                                                 |
| [Code of conduct](../CODE_OF_CONDUCT.md)    | expected behaviour and reporting                                                                                                 |
| [Security policy](../SECURITY.md)           | supported versions and private reporting                                                                                         |
| [API (v7)](API.md)                          | a pointer kept for the npm pages of `react-native-otp-inputs` 7.x, which link here                                               |

## Adding a product's documentation

A new product adds `docs/<product>/`, named like the product's `r5n.product` field (see the
[monorepo guide](monorepo.md)). `bun run new-package` creates the folder with a stub `README.md`
from `templates/product-docs/` when it does not exist yet. Grow it into:

- `README.md`: the product index. One table of pages per package, then "Recipes" and "Everything
  else", as in [OTP inputs](otp-inputs/README.md).
- The same section names as OTP inputs, where they apply: `getting-started.md` (which package to
  use), one folder per package kind (`core/` for the headless package, `react/`, `react-native/`,
  each with `getting-started.md` and `api.md` at least), `recipes/`, `migration/`,
  `platform-notes/`, `architecture.md` and `faq.md`.

Then add the product to the list above and to the products table in the
[root README](../README.md). Package READMEs link to their pages with absolute GitHub URLs,
because npm shows the README without the rest of the repository.
