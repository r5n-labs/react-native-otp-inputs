/**
 * The `r5n` block of a published package's `package.json`. npm ignores unknown fields, so the block
 * is the one place where a package tells the tooling what it is:
 *
 *   "r5n": {
 *     "product": "calendar",                     // groups the packages of one product
 *     "kind": "headless | react | react-native", // selects compatibility jobs and tarball rules
 *     "flagship": true,                          // optional: its releases get GitHub's "Latest" badge
 *     "tarball": { "allow": [{ "path": "src/**", "reason": "..." }] }, // optional exceptions
 *     "size": [{ "name": "...", "entry": "dist/index.js", "limit": "4 kB" }] // optional budgets
 *   }
 *
 * The size budgets are parsed by `size-budget.ts` and enforced by `tools/size.ts`.
 */
import { scriptError } from './errors.ts';
import { parseSizeBudgets, type SizeBudget } from './size-budget.ts';

export const KINDS = ['headless', 'react', 'react-native'] as const;
export type PackageKind = (typeof KINDS)[number];

/** A documented exception to the tarball rules: files matching `path` may ship. */
export interface TarballException {
  /** Glob relative to the package root (`*` stays within a folder, `**` crosses folders). */
  readonly path: string;
  readonly reason: string;
}

export interface R5nMetadata {
  readonly product: string;
  readonly kind: PackageKind;
  readonly flagship: boolean;
  readonly tarballAllow: readonly TarballException[];
  /** Size budgets; absent when the manifest declares none. */
  readonly size?: readonly SizeBudget[];
}

const KEYS: ReadonlySet<string> = new Set(['product', 'kind', 'flagship', 'tarball', 'size']);
const PRODUCT = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const invalid = (packageName: string, failure: string): Error =>
  scriptError('WorkspaceInvalid', 'read the r5n block', { package: packageName }, failure);

const isKind = (value: unknown): value is PackageKind =>
  typeof value === 'string' && (KINDS as readonly string[]).includes(value);

const parseException = (packageName: string, value: unknown, index: number): TarballException => {
  const where = `r5n.tarball.allow[${index}]`;
  if (!isRecord(value)) {
    throw invalid(packageName, `${where} must be an object with "path" and "reason"`);
  }
  const unknown = Object.keys(value).filter((key) => key !== 'path' && key !== 'reason');
  if (unknown.length > 0) {
    throw invalid(packageName, `${where} has unknown keys: ${unknown.join(', ')}`);
  }
  const { path, reason } = value;
  if (typeof path !== 'string' || path.trim() === '') {
    throw invalid(packageName, `${where}.path must be a non-empty glob`);
  }
  if (path.startsWith('/') || path.split('/').includes('..')) {
    throw invalid(packageName, `${where}.path must stay inside the package: ${path}`);
  }
  if (typeof reason !== 'string' || reason.trim() === '') {
    throw invalid(packageName, `${where}.reason must explain why the exception is needed`);
  }
  return { path: path.replace(/^\.\//, ''), reason: reason.trim() };
};

const parseTarballBlock = (packageName: string, value: unknown): readonly TarballException[] => {
  if (value === undefined) {
    return [];
  }
  if (!isRecord(value)) {
    throw invalid(packageName, 'r5n.tarball must be an object');
  }
  const unknown = Object.keys(value).filter((key) => key !== 'allow');
  if (unknown.length > 0) {
    throw invalid(packageName, `r5n.tarball has unknown keys: ${unknown.join(', ')}`);
  }
  if (value.allow === undefined) {
    return [];
  }
  if (!Array.isArray(value.allow)) {
    throw invalid(packageName, 'r5n.tarball.allow must be an array');
  }
  return value.allow.map((entry: unknown, index) => parseException(packageName, entry, index));
};

/** Validates the raw `r5n` field of the package called `packageName`. */
export const parseR5n = (packageName: string, value: unknown): R5nMetadata => {
  if (!isRecord(value)) {
    throw invalid(packageName, 'the "r5n" block must be an object');
  }
  const unknown = Object.keys(value).filter((key) => !KEYS.has(key));
  if (unknown.length > 0) {
    throw invalid(packageName, `unknown keys in "r5n": ${unknown.join(', ')}`);
  }
  const { product, kind, flagship } = value;
  if (typeof product !== 'string' || !PRODUCT.test(product)) {
    throw invalid(packageName, 'r5n.product must be a lower-case kebab-case name');
  }
  if (!isKind(kind)) {
    throw invalid(packageName, `r5n.kind must be one of ${KINDS.join(', ')}`);
  }
  if (flagship !== undefined && typeof flagship !== 'boolean') {
    throw invalid(packageName, 'r5n.flagship must be true or false');
  }
  const size = parseSizeBudgets(packageName, value.size);
  return {
    product,
    kind,
    flagship: flagship === true,
    tarballAllow: parseTarballBlock(packageName, value.tarball),
    ...(value.size === undefined ? {} : { size }),
  };
};

type PeerMap = Readonly<Record<string, string>> | undefined;

/**
 * What a kind implies for `peerDependencies`: a `headless` package must not depend on a framework,
 * a `react` package needs `react` and no React Native, a `react-native` package needs both.
 */
export const peerProblems = (kind: PackageKind, peers: PeerMap): readonly string[] => {
  const has = (name: string): boolean => peers?.[name] !== undefined;
  switch (kind) {
    case 'headless':
      return ['react', 'react-native']
        .filter(has)
        .map((name) => `a headless package must not have a "${name}" peer dependency`);
    case 'react':
      return [
        ...(has('react') ? [] : ['a react package needs a "react" peer dependency']),
        ...(has('react-native') ? ['a react package must not have a "react-native" peer'] : []),
      ];
    case 'react-native':
      return ['react', 'react-native']
        .filter((name) => !has(name))
        .map((name) => `a react-native package needs a "${name}" peer dependency`);
    default: {
      const unreachable: never = kind;
      throw new Error(`Unhandled package kind ${String(unreachable)}`);
    }
  }
};
