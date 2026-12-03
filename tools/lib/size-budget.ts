/**
 * The `r5n.size` block of a package manifest: the size budgets `tools/size.ts` enforces.
 *
 *   "r5n": {
 *     "size": [
 *       { "name": "@acme/core", "entry": "dist/index.js", "limit": "4.4 kB" },
 *       { "name": "@acme/react with its core", "entry": "dist/index.js", "limit": "8 kB",
 *         "include": ["@acme/core"] },
 *       { "name": "one function (tree shaking)", "limit": "1.7 kB",
 *         "entry": [{ "file": "dist/index.js", "exports": ["extractCode"] }] }
 *     ]
 *   }
 *
 * `entry` is a built file of the package, or a list of built files (a string, or `{ file, exports }`
 * to measure only the named exports). `include` lists workspace packages that count into the bundle;
 * everything else a package depends on is left out, like a consumer's own dependencies. This module
 * only parses; it imports nothing but the error helper, so `r5n.ts` can validate the block.
 */
import { scriptError } from './errors.ts';

/** One file of a budget: the whole module, or only `exports` (so tree shaking is measured). */
export interface SizeEntry {
  /** Path relative to the package, without a leading `./`. */
  readonly file: string;
  readonly exports?: readonly string[];
}

export interface SizeBudget {
  readonly name: string;
  readonly entries: readonly SizeEntry[];
  /** Budget in bytes (1 kB is 1000 bytes, as size-limit counted). */
  readonly limit: number;
  /** The limit as written, for messages. */
  readonly limitText: string;
  readonly include: readonly string[];
}

const BUDGET_KEYS: ReadonlySet<string> = new Set(['name', 'entry', 'limit', 'include']);
const ENTRY_KEYS: ReadonlySet<string> = new Set(['file', 'exports']);
const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;
const UNITS: Readonly<Record<string, number>> = { B: 1, kB: 1000, MB: 1_000_000 };
const LIMIT = /^(\d+(?:\.\d+)?)\s*(B|kB|MB)$/;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Bytes in a limit such as `4.4 kB`, or undefined when the text is not `<number> <B|kB|MB>`. */
export const parseSizeLimit = (text: string): number | undefined => {
  const match = LIMIT.exec(text.trim());
  const unit = match?.[2];
  if (match?.[1] === undefined || unit === undefined) {
    return undefined;
  }
  const bytes = Math.round(Number(match[1]) * (UNITS[unit] ?? 0));
  return bytes > 0 ? bytes : undefined;
};

const parseFile = (invalid: (failure: string) => Error, where: string, value: unknown): string => {
  if (typeof value !== 'string' || value.trim() === '') {
    throw invalid(`${where} must be a non-empty path of a built file`);
  }
  const file = value.replace(/^\.\//, '');
  if (file.startsWith('/') || file.split('/').includes('..')) {
    throw invalid(`${where} must stay inside the package: ${value}`);
  }
  return file;
};

const parseExports = (
  invalid: (failure: string) => Error,
  where: string,
  value: unknown,
): readonly string[] | undefined => {
  if (value === undefined) {
    return undefined;
  }
  if (!Array.isArray(value) || value.length === 0) {
    throw invalid(`${where}.exports must be a non-empty array of export names`);
  }
  const names: unknown[] = value;
  const bad = names.find((name) => typeof name !== 'string' || !IDENTIFIER.test(name));
  if (bad !== undefined) {
    throw invalid(`${where}.exports has a name that is not an identifier: ${JSON.stringify(bad)}`);
  }
  return names as readonly string[];
};

const parseEntry = (
  invalid: (failure: string) => Error,
  where: string,
  value: unknown,
): SizeEntry => {
  if (typeof value === 'string') {
    return { file: parseFile(invalid, where, value) };
  }
  if (!isRecord(value)) {
    throw invalid(`${where} must be a file path or an object with "file" and "exports"`);
  }
  const unknown = Object.keys(value).filter((key) => !ENTRY_KEYS.has(key));
  if (unknown.length > 0) {
    throw invalid(`${where} has unknown keys: ${unknown.join(', ')}`);
  }
  const file = parseFile(invalid, `${where}.file`, value.file);
  const names = parseExports(invalid, where, value.exports);
  return names === undefined ? { file } : { file, exports: names };
};

const parseEntries = (
  invalid: (failure: string) => Error,
  where: string,
  value: unknown,
): readonly SizeEntry[] => {
  if (!Array.isArray(value)) {
    return [parseEntry(invalid, `${where}.entry`, value)];
  }
  if (value.length === 0) {
    throw invalid(`${where}.entry must not be an empty list`);
  }
  const entries: unknown[] = value;
  return entries.map((entry, index) => parseEntry(invalid, `${where}.entry[${index}]`, entry));
};

const parseInclude = (
  invalid: (failure: string) => Error,
  where: string,
  value: unknown,
): readonly string[] => {
  if (value === undefined) {
    return [];
  }
  const names: unknown[] | undefined = Array.isArray(value) ? value : undefined;
  if (names === undefined || names.some((name) => typeof name !== 'string' || name === '')) {
    throw invalid(`${where}.include must be an array of workspace package names`);
  }
  return names as readonly string[];
};

const parseBudget = (
  packageName: string,
  value: unknown,
  index: number,
  seen: Set<string>,
): SizeBudget => {
  const where = `r5n.size[${index}]`;
  const invalid = (failure: string): Error =>
    scriptError('WorkspaceInvalid', 'read the r5n.size block', { package: packageName }, failure);
  if (!isRecord(value)) {
    throw invalid(`${where} must be an object with "name", "entry" and "limit"`);
  }
  const unknown = Object.keys(value).filter((key) => !BUDGET_KEYS.has(key));
  if (unknown.length > 0) {
    throw invalid(`${where} has unknown keys: ${unknown.join(', ')}`);
  }
  const { name, limit } = value;
  if (typeof name !== 'string' || name.trim() === '') {
    throw invalid(`${where}.name must be a non-empty string`);
  }
  if (seen.has(name)) {
    throw invalid(`${where}.name is used twice: ${name}`);
  }
  seen.add(name);
  const bytes = typeof limit === 'string' ? parseSizeLimit(limit) : undefined;
  if (typeof limit !== 'string' || bytes === undefined) {
    throw invalid(
      `${where}.limit must look like "4.4 kB" (units B, kB or MB), got ${String(limit)}`,
    );
  }
  return {
    name,
    entries: parseEntries(invalid, where, value.entry),
    limit: bytes,
    limitText: limit.trim(),
    include: parseInclude(invalid, where, value.include),
  };
};

/** Validates the raw `r5n.size` field of the package called `packageName`. */
export const parseSizeBudgets = (packageName: string, value: unknown): readonly SizeBudget[] => {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    throw scriptError(
      'WorkspaceInvalid',
      'read the r5n.size block',
      { package: packageName },
      'r5n.size must be an array of budgets',
    );
  }
  const seen = new Set<string>();
  const budgets: unknown[] = value;
  return budgets.map((budget, index) => parseBudget(packageName, budget, index, seen));
};
