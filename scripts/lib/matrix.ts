/**
 * The compatibility jobs of CI, derived from the manifests: every public package of kind `react`
 * runs `scripts/compat-react.ts`, every package of kind `react-native` runs
 * `scripts/compat-rn.ts`, each against the floor and the latest of its peer ranges. A `headless`
 * package has no peer to test against.
 */
import { type CompatTarget, peerMinimum } from './compat.ts';
import { scriptError } from './errors.ts';
import { type PackageKind, peerProblems } from './r5n.ts';
import type { PublicPackage } from './workspace.ts';

export type CompatKind = Exclude<PackageKind, 'headless'>;

interface CompatSpec {
  /** How the kind is named in job names. */
  readonly label: string;
  readonly script: string;
  /** Peers whose range gives the floor (`>=X.Y`). */
  readonly floorPeers: readonly string[];
}

const COMPAT: Readonly<Record<CompatKind, CompatSpec>> = {
  react: { label: 'React', script: 'scripts/compat-react.ts', floorPeers: ['react'] },
  'react-native': {
    label: 'React Native',
    script: 'scripts/compat-rn.ts',
    floorPeers: ['react-native', 'react'],
  },
};

export interface MatrixEntry {
  /** The job name. Includes the package only when several packages share the kind. */
  readonly name: string;
  readonly target: CompatTarget;
  readonly kind: CompatKind;
  /** The npm name of the package under test. */
  readonly package: string;
  /** The package folder, relative to the repository root. */
  readonly dir: string;
  readonly script: string;
}

export interface MatrixPart {
  readonly include: readonly MatrixEntry[];
}

/** One matrix per target: the `latest` jobs are not required checks, so they run as their own job. */
export type CiMatrix = Readonly<Record<CompatTarget, MatrixPart>>;

const isCompatKind = (kind: PackageKind): kind is CompatKind => kind !== 'headless';

/** Fails early, with the package, the field and the file named, when a peer range cannot give a floor. */
const assertFloorPeers = (pkg: PublicPackage, kind: CompatKind): void => {
  const problems = peerProblems(kind, pkg.manifest.peerDependencies);
  if (problems.length > 0) {
    throw scriptError(
      'WorkspaceInvalid',
      'plan compatibility jobs',
      { package: pkg.name, kind },
      problems.join('; '),
    );
  }
  for (const peer of COMPAT[kind].floorPeers) {
    peerMinimum(pkg, peer);
  }
};

export const compatibilityMatrix = (packages: readonly PublicPackage[]): CiMatrix => {
  const testable = packages.flatMap((pkg) =>
    isCompatKind(pkg.r5n.kind) ? [{ pkg, kind: pkg.r5n.kind }] : [],
  );
  for (const { pkg, kind } of testable) {
    assertFloorPeers(pkg, kind);
  }
  const perKind = (kind: CompatKind): number =>
    testable.filter((entry) => entry.kind === kind).length;
  const entries = (target: CompatTarget): readonly MatrixEntry[] =>
    testable.map(({ pkg, kind }) => {
      const { label, script } = COMPAT[kind];
      return {
        name: perKind(kind) === 1 ? `${label} ${target}` : `${label} ${target}: ${pkg.name}`,
        target,
        kind,
        package: pkg.name,
        dir: pkg.relativeDir.replaceAll('\\', '/'),
        script,
      };
    });
  return { floor: { include: entries('floor') }, latest: { include: entries('latest') } };
};
