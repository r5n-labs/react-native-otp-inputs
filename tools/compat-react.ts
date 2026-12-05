/**
 * Runs the `bun test` suite of a `react` package (client, server rendering and hydration) against
 * React versions other than the one the workspace pins, in an isolated project outside the
 * workspace. The package is the one given by `--package-dir`, or the only package whose `r5n.kind`
 * is `react`:
 *
 *   floor   newest patch of the minimum minor in `peerDependencies` (`react >=19` -> 19.0.x),
 *           with the matching `react-dom` and the newest `@types/react` / `@types/react-dom` of
 *           that same minor.
 *   latest  `react@latest` and `react-dom` of the same version, with the newest `@types` of that
 *           minor. Dependabot does not update React (React Native pins it), so this is where a
 *           new React release is tested first.
 *
 * `--react <version>` replaces the target's React version (types: newest of the same minor), to
 * try a lower floor before the peer range claims it. Without it, the floor follows the peer range.
 *
 * The library sources are also type-checked against those React types (tests excluded: they may use
 * newer APIs, and skip at runtime what the installed React lacks). Sources and tests are copied
 * unchanged; workspace dependencies are built and installed from tarballs packed with
 * `bun pm pack`.
 *
 * Usage: bun tools/compat-react.ts --target floor|latest [--react <version>] [--package-dir <dir>]
 *        [--work-dir <dir>] [--keep] [-- <extra bun test arguments>]
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseCli } from './lib/cli.ts';
import {
  type CompatTarget,
  compatPackage,
  type DependencyOverrides,
  newestOfMinor,
  newestPatchOf,
  parseTarget,
  peerMinimum,
  withFixture,
} from './lib/compat.ts';
import { runMain, scriptError } from './lib/errors.ts';
import { run } from './lib/exec.ts';
import { fetchRegistryPackage } from './lib/registry.ts';
import {
  type PublicPackage,
  publicPackages,
  repoRoot,
  resolveCatalogRange,
  rootManifest,
} from './lib/workspace.ts';

interface Matrix {
  readonly react: string;
  readonly devDependencies: DependencyOverrides;
}

const USAGE =
  'Usage: bun tools/compat-react.ts --target floor|latest [--react <version>] [--package-dir <dir>] [--work-dir <dir>] [--keep] [-- <bun test args>]';

/**
 * Root dev dependencies the package's type check runs with. The test tooling (`bun test`, the
 * happy-dom registrator, `@types/bun`) comes from the package's own manifest.
 */
const TOOLING = ['typescript'] as const;

const REPORTED_PACKAGES = [
  'react',
  'react-dom',
  '@types/react',
  '@types/react-dom',
  '@testing-library/react',
  '@happy-dom/global-registrator',
  'happy-dom',
  '@types/bun',
  'typescript',
];

const resolveMatrix = async (
  target: CompatTarget,
  pkg: PublicPackage,
  reactOverride: string | undefined,
): Promise<Matrix> => {
  const [reactRegistry, typesRegistry, typesDomRegistry] = await Promise.all([
    fetchRegistryPackage('react'),
    fetchRegistryPackage('@types/react'),
    fetchRegistryPackage('@types/react-dom'),
  ]);
  if (reactOverride !== undefined && !reactRegistry.versions.has(reactOverride)) {
    throw scriptError(
      'UsageError',
      'pick React version',
      { react: reactOverride },
      'not a published react version',
    );
  }
  const react =
    reactOverride ??
    (target === 'floor'
      ? newestPatchOf('react', reactRegistry, peerMinimum(pkg, 'react'))
      : (reactRegistry.distTags.latest ?? ''));
  if (react === '') {
    throw scriptError(
      'RegistryUnavailable',
      'pick React version',
      { target },
      'no latest dist-tag',
    );
  }
  const root = rootManifest();
  const tooling = Object.fromEntries(
    TOOLING.map((name) => {
      const range = root.devDependencies?.[name];
      if (range === undefined) {
        throw scriptError(
          'WorkspaceInvalid',
          'read root tooling',
          { name },
          'missing from the root devDependencies',
        );
      }
      return [name, resolveCatalogRange(root, name, range)];
    }),
  );
  return {
    react,
    devDependencies: {
      ...tooling,
      react,
      'react-dom': react,
      '@types/react': newestOfMinor('@types/react', typesRegistry, react),
      '@types/react-dom': newestOfMinor('@types/react-dom', typesDomRegistry, react),
    },
  };
};

/**
 * The package's tsconfig extends the workspace base, which the fixture does not have: inline it,
 * and check the library sources only, with no ambient types beyond the DOM and React ones (the
 * tests need `bun-types`, the library does not).
 */
const typecheckConfig = (packageDir: string): string => {
  const base = JSON.parse(readFileSync(join(repoRoot, 'tsconfig.base.json'), 'utf8')) as {
    compilerOptions?: Record<string, unknown>;
  };
  const own = JSON.parse(readFileSync(join(packageDir, 'tsconfig.json'), 'utf8')) as {
    compilerOptions?: Record<string, unknown>;
  };
  const config = {
    compilerOptions: { ...base.compilerOptions, ...own.compilerOptions, types: [], noEmit: true },
    include: ['src'],
    exclude: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'src/**/*.test-d.ts', 'src/**/*.test-d.tsx'],
  };
  return `${JSON.stringify(config, null, 2)}\n`;
};

runMain('React compatibility', async () => {
  const { values, positionals } = parseCli(
    {
      options: {
        target: { type: 'string' },
        react: { type: 'string' },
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
  const pkg = compatPackage(publicPackages(), 'react', values['package-dir'], USAGE);
  const { dir: packageDir, manifest } = pkg;
  const matrix = await resolveMatrix(target, pkg, values.react);
  console.log(`Target ${target}: react ${matrix.react}`);

  withFixture(
    {
      target,
      packageDir,
      manifest,
      devDependencies: matrix.devDependencies,
      workDir: values['work-dir'] === undefined ? undefined : resolve(values['work-dir']),
      keep: values.keep,
      files: { 'tsconfig.json': typecheckConfig(packageDir) },
      report: REPORTED_PACKAGES,
      expect: { react: matrix.react, 'react-dom': matrix.react },
    },
    (workDir) => {
      const label = `${target}: react ${matrix.react}`;
      // On Bun, as the workspace runs it: `--bun` ignores the Node shebang of the compiler's launcher.
      run('bun', ['--bun', join(workDir, 'node_modules', '.bin', 'tsc'), '-p', 'tsconfig.json'], {
        cwd: workDir,
        operation: `type-check sources (${label})`,
        inherit: true,
      });
      run('bun', ['test', ...positionals], {
        cwd: workDir,
        operation: `bun test (${label})`,
        inherit: true,
      });
    },
  );
});
