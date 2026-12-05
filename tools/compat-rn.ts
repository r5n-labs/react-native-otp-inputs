/**
 * Runs the `bun test` suite of a `react-native` package against React Native and React versions
 * other than the ones the workspace pins, in an isolated project outside the workspace, and
 * type-checks the package (sources, tests and the conformance file of the `react-native` test
 * double) against the React Native types that project installed. The package is the one given by
 * `--package-dir`, or the only package whose `r5n.kind` is `react-native`:
 *
 *   floor   newest patch of the minimum minor in `peerDependencies` (`react-native >=0.86` ->
 *           0.86.x, `react >=19.2.3` -> the newest 19.2.x), with the `@types/react` of that React.
 *   latest  `react-native@latest` with the exact React version its renderer expects (the lower
 *           bound of its `react` peer range) and the newest `@types/react` of that minor.
 *
 * Sources and tests are copied unchanged. The suite runs against the shared `react-native` test
 * double (`@r5n/test-react-native`, installed from a tarball like the other workspace
 * dependencies), so the versions of React Native only reach it through the conformance
 * type-check: a member of the double that the installed React Native types do not have, or that
 * is no longer assignable to theirs, fails that step. The check refuses a program that does not
 * compile the double's conformance file. Workspace dependencies are built and installed from
 * tarballs packed with `bun pm pack`; the type check and the tests run on Bun.
 *
 * Usage: bun tools/compat-rn.ts --target floor|latest [--package-dir <dir>] [--work-dir <dir>]
 *        [--keep] [-- <extra bun test arguments>]
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseCli } from './lib/cli.ts';
import { compatPackage, parseTarget, withFixture } from './lib/compat.ts';
import { compilesConformance, fixtureTsconfig, rnMatrix } from './lib/compat-rn.ts';
import { runMain, scriptError } from './lib/errors.ts';
import { run } from './lib/exec.ts';
import { fetchRegistryPackage } from './lib/registry.ts';
import { publicPackages, repoRoot, resolveCatalogRange, rootManifest } from './lib/workspace.ts';

const USAGE =
  'Usage: bun tools/compat-rn.ts --target floor|latest [--package-dir <dir>] [--work-dir <dir>] [--keep] [-- <bun test args>]';
const REPORTED_PACKAGES = [
  'react-native',
  'react',
  '@types/react',
  '@testing-library/react-native',
  'test-renderer',
  '@types/bun',
  'typescript',
];

/** The compiler the fixture type-checks with: the workspace's own, so a failure is not a version skew. */
const typescriptRange = (): string => {
  const root = rootManifest();
  const range = root.devDependencies?.typescript;
  if (range === undefined) {
    throw scriptError(
      'WorkspaceInvalid',
      'read root tooling',
      { name: 'typescript' },
      'missing from the root devDependencies',
    );
  }
  return resolveCatalogRange(root, 'typescript', range);
};

runMain('React Native compatibility', async () => {
  const { values, positionals } = parseCli(
    {
      options: {
        target: { type: 'string' },
        'package-dir': { type: 'string' },
        'work-dir': { type: 'string' },
        keep: { type: 'boolean', default: false },
        help: { type: 'boolean', default: false },
      },
      allowPositionals: true,
    },
    USAGE,
  );
  if (values.help) {
    console.log(USAGE);
    return;
  }
  const target = parseTarget(values.target, USAGE);
  const pkg = compatPackage(publicPackages(), 'react-native', values['package-dir'], USAGE);
  const { dir: packageDir, manifest } = pkg;
  const [reactNative, react, reactTypes] = await Promise.all([
    fetchRegistryPackage('react-native'),
    fetchRegistryPackage('react'),
    fetchRegistryPackage('@types/react'),
  ]);
  const matrix = rnMatrix(target, pkg, { reactNative, react, reactTypes });
  console.log(`Target ${target}: react-native ${matrix.reactNative}, react ${matrix.react}`);

  withFixture(
    {
      target,
      packageDir,
      manifest,
      devDependencies: { ...matrix.devDependencies, typescript: typescriptRange() },
      workDir: values['work-dir'] === undefined ? undefined : resolve(values['work-dir']),
      keep: values.keep,
      files: {
        'tsconfig.json': fixtureTsconfig(
          readFileSync(join(repoRoot, 'tsconfig.base.json'), 'utf8'),
          readFileSync(join(packageDir, 'tsconfig.json'), 'utf8'),
        ),
      },
      report: REPORTED_PACKAGES,
      expect: { 'react-native': matrix.reactNative, react: matrix.react },
    },
    (workDir) => {
      const label = `${target}: react-native ${matrix.reactNative}, react ${matrix.react}`;
      // Type-check on Bun, as the workspace does. The guard that the `react-native` double matches
      // the installed types must be part of the program, or the check would pass without
      // comparing anything: list the files first and refuse a program without it.
      const tsc = join(workDir, 'node_modules', '.bin', 'tsc');
      const listing = run('bun', ['--bun', tsc, '-p', 'tsconfig.json', '--listFilesOnly'], {
        cwd: workDir,
        operation: `list the files of the type check (${label})`,
      });
      if (!compilesConformance(listing.stdout)) {
        throw scriptError(
          'WorkspaceInvalid',
          'check conformance file',
          { module: '@r5n/test-react-native/conformance', package: pkg.relativeDir },
          'the type check does not compile the conformance file of the react-native test double: re-export it from test/conformance.ts of the package',
        );
      }
      run('bun', ['--bun', tsc, '-p', 'tsconfig.json'], {
        cwd: workDir,
        operation: `type-check sources, tests and the test double's conformance (${label})`,
        inherit: true,
      });
      // `--isolate`: a fresh module registry per test file, as the workspace run (see bunfig.toml).
      run('bun', ['test', '--isolate', ...positionals], {
        cwd: workDir,
        operation: `bun test (${label})`,
        inherit: true,
      });
    },
  );
});
