# Package templates

`bun run new-package` renders one of these folders into `packages/<product>-<role>/`. They are not
packages: nothing here is built, tested, published or part of the Bun workspace, but Biome lints
and formats them like the rest of the repository, so keep every file valid on its own.

| Folder         | Kind           | Build                                  | Tests             |
| -------------- | -------------- | -------------------------------------- | ----------------- |
| `headless`     | `headless`     | tsdown, ESM and CommonJS               | Vitest            |
| `react`        | `react`        | tsdown, ESM and CommonJS               | Vitest, happy-dom |
| `react-native` | `react-native` | react-native-builder-bob               | Jest              |
| `product-docs` | (any)          | none: copied to `docs/<product>/` once | none              |
| `changeset`    | (any)          | none: written to `.changeset/`         | none              |

## Tokens

`{{token}}` is replaced in every file. Use tokens only inside strings, comments and Markdown:
`{{` in JSX text or in an object literal would be read as code by Biome and TypeScript.

| Token                | Value                                                       |
| -------------------- | ----------------------------------------------------------- |
| `{{name}}`           | the npm name, with the scope when there is one              |
| `{{unscopedName}}`   | the npm name without the scope                              |
| `{{folder}}`         | `<product>-<role>`, the folder under `packages/`            |
| `{{product}}`        | the product id (`r5n.product`)                              |
| `{{productTitle}}`   | the product id as a title, for headings                     |
| `{{description}}`    | `--description`, or a default derived from the kind         |
| `{{repositoryPath}}` | `owner/name` of the GitHub repository (root `package.json`) |
| `{{baseBranch}}`     | the branch of `.changeset/config.json`                      |

`package.json` also gets `license` (root manifest), `author` and `contributors` (the first public
package that has them), and its `devDependencies` are pinned to the ranges the workspace already
uses, so a new package shares one React and one tool chain with the others. The versions written
in the templates are the fallback for a dependency no package uses yet.

`changeset/initial-release.md` becomes `.changeset/<folder>-initial-release.md`: the generator
creates every package at version `0.0.0`, and this minor changeset releases it as `0.1.0` with the
next version pull request (without it `publish.ts pack` skips the package with a warning).

A file that keeps an unreplaced token, or the text `TODO`, `FIXME` or `CHANGEME`, makes the
generator fail before it writes anything. `LICENSE` is copied from the root licence file.
