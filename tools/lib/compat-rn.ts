/**
 * React Native-specific steps of `tools/compat-rn.ts`: which React Native, React and `@types/react`
 * versions the floor and latest jobs install, and the TypeScript project the fixture type-checks
 * with. Everything here is derived from the package manifest and the registry; no version is written
 * down in this file.
 */
import {
  type CompatTarget,
  type DependencyOverrides,
  lowerBound,
  newestOfMinor,
  newestPatchOf,
  peerMinimum,
  rangeFloor,
} from './compat.ts';
import { scriptError } from './errors.ts';
import type { RegistryPackage } from './registry.ts';
import { compareVersions, parseVersion } from './semver.ts';
import type { WorkspacePackage } from './workspace.ts';

export interface RnMatrix {
  readonly reactNative: string;
  readonly react: string;
  readonly devDependencies: DependencyOverrides;
}

export interface RnRegistries {
  readonly reactNative: RegistryPackage;
  readonly react: RegistryPackage;
  readonly reactTypes: RegistryPackage;
}

/**
 * The versions of one job:
 *
 *   floor   the newest patch of the minor each peer range starts at: `react-native` and `react`
 *           follow `peerDependencies` (`>=0.86` -> 0.86.x, `>=19.2.3` -> the newest 19.2.x).
 *   latest  `react-native@latest` with the React version its renderer is built for (the lower bound
 *           of its own `react` peer range).
 *
 * `@types/react` is the newest release of React's minor. The test suite and the conformance check
 * run against React Native's real types, so the pair must be one React Native accepts: a `react`
 * older than the lower bound of the chosen React Native's peer range fails here, by name, instead
 * of as an install warning.
 */
export const rnMatrix = (
  target: CompatTarget,
  pkg: Pick<WorkspacePackage, 'name' | 'manifest' | 'relativeDir'>,
  registries: RnRegistries,
): RnMatrix => {
  const reactNative =
    target === 'floor'
      ? newestPatchOf('react-native', registries.reactNative, peerMinimum(pkg, 'react-native'))
      : (registries.reactNative.distTags.latest ?? '');
  if (reactNative === '') {
    throw scriptError(
      'RegistryUnavailable',
      'pick React Native version',
      { target },
      'no latest dist-tag',
    );
  }
  const reactPeer = registries.reactNative.versions.get(reactNative)?.peerDependencies.react;
  const react =
    target === 'floor'
      ? newestPatchOf('react', registries.react, peerMinimum(pkg, 'react'))
      : lowerBound(reactPeer, `react-native@${reactNative}`);
  const needed = reactPeer === undefined ? undefined : rangeFloor(reactPeer);
  if (
    target === 'floor' &&
    needed !== undefined &&
    compareVersions(parseVersion(react), needed) < 0
  ) {
    throw scriptError(
      'WorkspaceInvalid',
      'pick React version',
      { reactNative, react, reactPeer },
      `react-native@${reactNative} needs react ${reactPeer}: raise the react peer range of ${pkg.name} (${pkg.relativeDir}/package.json) to the same lower bound`,
    );
  }
  return {
    reactNative,
    react,
    devDependencies: {
      'react-native': reactNative,
      react,
      '@types/react': newestOfMinor('@types/react', registries.reactTypes, react),
    },
  };
};

interface TsconfigFile {
  readonly compilerOptions?: Readonly<Record<string, unknown>>;
  readonly include?: readonly string[];
}

const parseTsconfig = (text: string, source: string): TsconfigFile => {
  try {
    return JSON.parse(text) as TsconfigFile;
  } catch (error) {
    throw scriptError(
      'WorkspaceInvalid',
      'read tsconfig',
      { source },
      error instanceof Error ? error.message : String(error),
    );
  }
};

/**
 * The package's tsconfig extends the workspace base, which the fixture does not have: inline the
 * two. The fixture checks what the package checks (`include` of the package config: sources, tests
 * and, through `test/conformance.ts`, the conformance file of the `react-native` test double)
 * against the React Native types it installed.
 */
export const fixtureTsconfig = (baseText: string, ownText: string): string => {
  const base = parseTsconfig(baseText, 'tsconfig.base.json');
  const own = parseTsconfig(ownText, 'tsconfig.json');
  const include = own.include ?? ['src'];
  return `${JSON.stringify(
    {
      compilerOptions: { ...base.compilerOptions, ...own.compilerOptions, noEmit: true },
      include,
    },
    null,
    2,
  )}\n`;
};

/**
 * Whether a `tsc --listFilesOnly` listing contains the conformance file of the shared
 * `react-native` test double (`@r5n/test-react-native`), the file that proves the double matches
 * the React Native types the project installed. A package re-exports it from its own
 * `test/conformance.ts`; checking the listing, not that file's existence, fails when the
 * re-export is missing or emptied, so the guard cannot drop out unnoticed.
 */
export const compilesConformance = (listing: string): boolean =>
  listing
    .split('\n')
    .some((line) => /[\\/]test-react-native[\\/]src[\\/]conformance\.ts$/.test(line.trim()));
