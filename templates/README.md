# Package templates

`bun run new-package` renders one of these folders into `packages/<product>-<role>/`. They are not
packages: nothing here is built, tested, published or part of the Bun workspace, but Biome lints
and formats them like the rest of the repository, so keep every file valid on its own.

Every generated package uses the same Bun-only toolchain as the rest of the repository: `bun test`
for the tests, `tools/build.ts` for the build, `tsc` (run on Bun) for the type check, and the size
budget in its `r5n.size` block. A new package passes `bun run verify` and the compatibility jobs
untouched.

| Folder         | Kind           | Build (`tools/build.ts`)                                                           | Tests                                                         |
| -------------- | -------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `headless`     | `headless`     | `Bun.build`, ESM and CommonJS, declarations from tsc                               | `bun test`                                                    |
| `react`        | `react`        | `Bun.build`, ESM and CommonJS, declarations from tsc                               | `bun test`, happy-dom                                         |
| `react-native` | `react-native` | one module per source file, `lib/module` and `lib/commonjs`, declarations from tsc | `bun test --isolate` on the shared `react-native` test double |
| `product-docs` | (any)          | none: copied to `docs/<product>/` once                                             | none                                                          |
| `changeset`    | (any)          | none: written to `.changeset/`                                                     | none                                                          |

## What a package gets

- **Scripts** (exactly these four, each runs on Bun): `build`, `check` (the type check),
  `test` and `test:coverage`. The root scripts (`bun run build`, `check`, `test`,
  `test:coverage`) run them for every package, so nothing needs registering anywhere.
- **`bunfig.toml`** with the test setup and the coverage thresholds (lines and functions; Bun does
  not report branches). It is never published: the tarball rules refuse it.
- **`r5n.size`**: the size budget, `[{ "name", "entry", "limit" }]`, starting at `1 kB` on the main
  built entry. [`tools/size.ts`](../tools/size.ts) enforces it as part of `bun run verify`; tighten
  it once the package has real code (`bun run size` prints the headroom).
- **Peer ranges** come from one constant, [`tools/lib/floors.ts`](../tools/lib/floors.ts), through
  the tokens below. A template never carries a version of React or React Native, and a test fails
  when one does.
- **React Native packages** test against the shared double in
  [`packages/test-react-native`](../packages/test-react-native) (`@r5n/test-react-native`, private):
  the `bunfig.toml` preloads it, the tests import `@r5n/test-react-native/testing-library`, and
  `test/conformance.ts` re-exports its conformance file, so the package's type check compares the
  double with the real `react-native` types (and the compatibility jobs repeat that at the floor and
  at the latest release).

On a clean checkout run `bun run build` before `bun run check` and `bun run test`: the React and
React Native packages read the declarations of `@r5n/otp-core` from its build. `bun run verify`
does it in that order.

## Tokens

`{{token}}` is replaced in every file. Use tokens only inside strings, comments and Markdown:
`{{` in JSX text or in an object literal would be read as code by Biome and TypeScript.

| Token                      | Value                                                        |
| -------------------------- | ------------------------------------------------------------ |
| `{{name}}`                 | the npm name, with the scope when there is one               |
| `{{unscopedName}}`         | the npm name without the scope                               |
| `{{folder}}`               | `<product>-<role>`, the folder under `packages/`             |
| `{{product}}`              | the product id (`r5n.product`)                               |
| `{{productTitle}}`         | the product id as a title, for headings                      |
| `{{description}}`          | `--description`, or a default derived from the kind          |
| `{{repositoryPath}}`       | `owner/name` of the GitHub repository (root `package.json`)  |
| `{{baseBranch}}`           | the branch of `.changeset/config.json`                       |
| `{{reactPeer}}`            | the `react` peer range of a `react` package (`FLOORS.react`) |
| `{{reactNativePeer}}`      | the `react-native` peer range of a `react-native` package    |
| `{{reactNativeReactPeer}}` | the `react` peer range of a `react-native` package           |

`package.json` also gets `license` (root manifest), `author` and `contributors` (the first public
package that has them), and its `devDependencies` are pinned to the ranges the workspace already
uses, so a new package shares one React and one tool chain with the others (a `workspace:` range,
such as the test double, is left as written). The versions written in the templates are the fallback
for a dependency no package uses yet.

`changeset/initial-release.md` becomes `.changeset/<folder>-initial-release.md`: the generator
creates every package at version `0.0.0`, and this minor changeset releases it as `0.1.0` with the
next version pull request (without it `publish.ts pack` skips the package with a warning).

A file that keeps an unreplaced token, or the text `TODO`, `FIXME` or `CHANGEME`, makes the
generator fail before it writes anything. `LICENSE` is copied from the root licence file.

## Changing a template

`tools/lib/generator.test.ts` renders every kind and checks the scripts, the peer ranges, the size
budget and the tooling files, and `tools/lib/floors.test.ts` fails when a template carries a peer
range instead of its token. Run `bun test ./tools` after a change here; the acceptance check for a
template is a generated package that passes `bun run verify` with no edit.
