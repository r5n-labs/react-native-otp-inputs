/**
 * Runs the Jest suite of a `react-native` package against React Native and React versions other
 * than the ones the workspace pins, in an isolated project outside the workspace. The package is
 * the one given by `--package-dir`, or the only package whose `r5n.kind` is `react-native`:
 *
 *   floor   newest patch of the minimum minor in `peerDependencies` (`react-native >=0.76` ->
 *           0.76.x, `react >=18.3` -> 18.3.x). React 18 needs @testing-library/react-native 13 with
 *           react-test-renderer (RNTL 14 requires React 19 and React Native 0.78).
 *   latest  `react-native@latest` with the exact React version its renderer expects (the lower
 *           bound of its `react` peer range) and the package's own testing libraries.
 *
 * Sources and tests are copied unchanged. Workspace dependencies are built and installed from
 * tarballs packed with `bun pm pack`. React Native up to 0.84 ships its Jest preset as
 * `react-native`, later versions as `@react-native/jest-preset`; `--preset` overrides the
 * package's Jest config accordingly.
 *
 * Usage: bun scripts/compat-rn.ts --target floor|latest [--package-dir <dir>] [--work-dir <dir>]
 *        [--keep] [-- <extra jest arguments>]
 */
import { join, resolve } from 'node:path';
import { parseCli } from './lib/cli.ts';
import {
  type CompatTarget,
  compatPackage,
  type DependencyOverrides,
  lowerBound,
  newestPatchOf,
  newestStable,
  parseTarget,
  peerMinimum,
  withFixture,
} from './lib/compat.ts';
import { runMain } from './lib/errors.ts';
import { run } from './lib/exec.ts';
import { fetchRegistryPackage } from './lib/registry.ts';
import { parseVersion } from './lib/semver.ts';
import { type PublicPackage, publicPackages } from './lib/workspace.ts';

interface Matrix {
  readonly reactNative: string;
  readonly react: string;
  readonly preset: string;
  readonly devDependencies: DependencyOverrides;
}

const USAGE =
  'Usage: bun scripts/compat-rn.ts --target floor|latest [--package-dir <dir>] [--work-dir <dir>] [--keep] [-- <jest args>]';
const REPORTED_PACKAGES = [
  'react-native',
  'react',
  '@testing-library/react-native',
  'test-renderer',
  'react-test-renderer',
  'jest',
  '@react-native/babel-preset',
  '@react-native/jest-preset',
];

const resolveMatrix = async (target: CompatTarget, pkg: PublicPackage): Promise<Matrix> => {
  const { manifest } = pkg;
  const [reactNativeRegistry, reactRegistry, jestPresetRegistry] = await Promise.all([
    fetchRegistryPackage('react-native'),
    fetchRegistryPackage('react'),
    fetchRegistryPackage('@react-native/jest-preset'),
  ]);
  const reactNative =
    target === 'floor'
      ? newestPatchOf('react-native', reactNativeRegistry, peerMinimum(pkg, 'react-native'))
      : (reactNativeRegistry.distTags.latest ?? '');
  // React Native's renderer is built for one exact React version: the lower bound of its peer.
  const react =
    target === 'floor'
      ? newestPatchOf('react', reactRegistry, peerMinimum(pkg, 'react'))
      : lowerBound(
          reactNativeRegistry.versions.get(reactNative)?.peerDependencies.react,
          `react-native@${reactNative}`,
        );
  const hasPresetPackage = jestPresetRegistry.versions.has(reactNative);
  const reactNativeScoped = Object.fromEntries(
    Object.keys(manifest.devDependencies ?? {})
      .filter((name) => name.startsWith('@react-native/'))
      .map((name) => [
        name,
        name === '@react-native/jest-preset' && !hasPresetPackage ? null : reactNative,
      ]),
  );
  const legacyRenderer = parseVersion(react).major < 19;
  const testing: Record<string, string | null> = legacyRenderer
    ? {
        '@testing-library/react-native': newestStable(
          '@testing-library/react-native',
          await fetchRegistryPackage('@testing-library/react-native'),
          (version) => version.major === 13,
        ),
        'react-test-renderer': react,
        'test-renderer': null,
      }
    : {};
  return {
    reactNative,
    react,
    preset: hasPresetPackage ? '@react-native/jest-preset' : 'react-native',
    devDependencies: {
      ...reactNativeScoped,
      ...testing,
      'react-native': reactNative,
      react,
      'react-native-builder-bob': null,
    },
  };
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
  const matrix = await resolveMatrix(target, pkg);
  console.log(
    `Target ${target}: react-native ${matrix.reactNative}, react ${matrix.react}, preset ${matrix.preset}`,
  );

  withFixture(
    {
      target,
      packageDir,
      manifest,
      devDependencies: matrix.devDependencies,
      workDir: values['work-dir'] === undefined ? undefined : resolve(values['work-dir']),
      keep: values.keep,
      report: REPORTED_PACKAGES,
      expect: { 'react-native': matrix.reactNative, react: matrix.react },
    },
    (workDir) => {
      run(
        join(workDir, 'node_modules', '.bin', 'jest'),
        ['--ci', '--preset', matrix.preset, ...positionals],
        {
          cwd: workDir,
          operation: `jest (${target}: react-native ${matrix.reactNative}, react ${matrix.react})`,
          inherit: true,
        },
      );
    },
  );
});
