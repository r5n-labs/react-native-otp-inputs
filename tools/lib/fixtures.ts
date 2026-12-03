/**
 * Synthetic workspace packages for the script tests. Names, folders and the repository are made
 * up, so the tests prove the rules are generic rather than tied to the packages of this repository.
 */
import { peerRangesFor } from './floors.ts';
import type { PackageKind, TarballException } from './r5n.ts';
import type { PackageManifest, PublicPackage } from './workspace.ts';

export const REPOSITORY = 'acme/widgets';

export interface PackageSpec {
  readonly name: string;
  readonly kind: PackageKind;
  readonly product?: string;
  readonly flagship?: boolean;
  readonly version?: string;
  readonly dir?: string;
  readonly manifest?: PackageManifest;
  readonly allow?: readonly TarballException[];
}

export const publicPackage = (spec: PackageSpec): PublicPackage => {
  const relativeDir = spec.dir ?? `packages/${spec.name.replace(/^@[^/]+\//, '')}`;
  return {
    name: spec.name,
    version: spec.version ?? '1.2.3',
    isPrivate: false,
    dir: `/work/${relativeDir}`,
    relativeDir,
    manifest: { name: spec.name, version: spec.version ?? '1.2.3', ...spec.manifest },
    r5n: {
      product: spec.product ?? 'widgets',
      kind: spec.kind,
      flagship: spec.flagship === true,
      tarballAllow: spec.allow ?? [],
    },
  };
};

const tsdownExports = {
  '.': {
    import: { types: './dist/index.d.ts', default: './dist/index.js' },
    require: { types: './dist/index.d.cts', default: './dist/index.cjs' },
  },
  './package.json': './package.json',
};

const bobExports = {
  '.': {
    import: {
      types: './lib/typescript/module/src/index.d.ts',
      default: './lib/module/index.js',
    },
    require: {
      types: './lib/typescript/commonjs/src/index.d.ts',
      default: './lib/commonjs/index.js',
    },
  },
  './package.json': './package.json',
};

const repository = (directory: string): Record<string, unknown> => ({
  type: 'git',
  url: `git+https://github.com/${REPOSITORY}.git`,
  directory,
});

/** What a valid, built package of each kind looks like once packed. */
export interface Reference {
  readonly name: string;
  readonly directory: string;
  readonly files: readonly string[];
  readonly manifest: Record<string, unknown>;
}

export const reference = (kind: PackageKind): Reference => {
  const common = { version: '1.2.3', license: 'MIT', sideEffects: false, type: 'module' };
  const docs = ['package.json', 'README.md', 'LICENSE'];
  switch (kind) {
    case 'headless': {
      const name = '@acme/widgets-core';
      const directory = 'packages/widgets-core';
      return {
        name,
        directory,
        files: [...docs, 'dist/index.js', 'dist/index.cjs', 'dist/index.d.ts', 'dist/index.d.cts'],
        manifest: {
          name,
          ...common,
          repository: repository(directory),
          exports: tsdownExports,
          main: './dist/index.cjs',
          module: './dist/index.js',
          types: './dist/index.d.cts',
          files: ['dist', 'CHANGELOG.md'],
        },
      };
    }
    case 'react': {
      const name = '@acme/widgets-react';
      const directory = 'packages/widgets-react';
      return {
        name,
        directory,
        files: [...docs, 'dist/index.js', 'dist/index.cjs', 'dist/index.d.ts', 'dist/index.d.cts'],
        manifest: {
          name,
          ...common,
          repository: repository(directory),
          exports: tsdownExports,
          main: './dist/index.cjs',
          module: './dist/index.js',
          types: './dist/index.d.cts',
          files: ['dist', 'CHANGELOG.md'],
          dependencies: { '@acme/widgets-core': '^1.2.3' },
          peerDependencies: peerRangesFor('react'),
        },
      };
    }
    case 'react-native': {
      const name = 'widgets-native';
      const directory = 'packages/widgets-react-native';
      return {
        name,
        directory,
        files: [
          ...docs,
          'src/index.ts',
          'lib/module/index.js',
          'lib/module/index.js.map',
          'lib/commonjs/index.js',
          'lib/commonjs/index.js.map',
          'lib/typescript/module/src/index.d.ts',
          'lib/typescript/commonjs/src/index.d.ts',
        ],
        manifest: {
          name,
          ...common,
          repository: repository(directory),
          exports: bobExports,
          main: './lib/commonjs/index.js',
          module: './lib/module/index.js',
          types: './lib/typescript/commonjs/src/index.d.ts',
          'react-native': './lib/module/index.js',
          source: './src/index.ts',
          files: ['src', 'lib', 'CHANGELOG.md', '!**/__tests__', '!**/__mocks__'],
          dependencies: { '@acme/widgets-core': '^1.2.3' },
          peerDependencies: peerRangesFor('react-native'),
        },
      };
    }
    default: {
      const unreachable: never = kind;
      throw new Error(`Unhandled package kind ${String(unreachable)}`);
    }
  }
};
