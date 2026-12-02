/**
 * Checks the size budgets every package declares under `r5n.size` in its `package.json`: each budget
 * bundles built files with `Bun.build` (minified, gzip level 9) and compares the size with its limit.
 * Prints a table; exits 1 when a budget is over (or a package cannot be measured).
 *
 * Usage: bun tools/size.ts [--json] [--package <name or directory> ...]
 * Build the packages first (`bun tools/build.ts --all`).
 */
import { parseCli } from './lib/cli.ts';
import { runMain, scriptError } from './lib/errors.ts';
import {
  formatSizeTable,
  measureBudget,
  type SizeResult,
  sizeJson,
  withinLimit,
} from './lib/size.ts';
import {
  listWorkspacePackages,
  selectPackages,
  sortByDependencies,
  type WorkspacePackage,
} from './lib/workspace.ts';

const USAGE = 'Usage: bun tools/size.ts [--json] [--package <name or directory> ...]';

const measurePackage = async (
  pkg: WorkspacePackage,
  all: readonly WorkspacePackage[],
): Promise<readonly SizeResult[]> => {
  const budgets = pkg.r5n?.size ?? [];
  const kind = pkg.r5n?.kind;
  if (kind === undefined) {
    return [];
  }
  const results: SizeResult[] = [];
  for (const budget of budgets) {
    const included = budget.include.map((name) => {
      const found = all.find((candidate) => candidate.name === name);
      if (found === undefined) {
        throw scriptError(
          'WorkspaceInvalid',
          'read the r5n.size block',
          { package: pkg.name, budget: budget.name, include: name },
          'include must name a workspace package',
        );
      }
      return found;
    });
    const size = await measureBudget({ pkg: { ...pkg, kind }, budget, included });
    results.push({ packageName: pkg.name, budget, size, passed: withinLimit(budget, size) });
  }
  return results;
};

runMain('Size budgets', async () => {
  const { values } = parseCli(
    {
      options: {
        json: { type: 'boolean', default: false },
        package: { type: 'string', multiple: true },
        help: { type: 'boolean', default: false },
      },
    },
    USAGE,
  );
  if (values.help) {
    console.log(USAGE);
    return;
  }
  const all = sortByDependencies(listWorkspacePackages());
  const selected = selectPackages(all, values.package ?? []);
  const results: SizeResult[] = [];
  for (const pkg of selected) {
    results.push(...(await measurePackage(pkg, all)));
  }
  console.log(values.json ? sizeJson(results) : formatSizeTable(results));
  const over = results.filter((result) => !result.passed);
  if (results.length === 0) {
    throw scriptError(
      'UsageError',
      'check size budgets',
      {},
      'no package declares r5n.size budgets',
    );
  }
  if (over.length > 0) {
    throw scriptError(
      'SizeExceeded',
      'check size budgets',
      { over: over.map((result) => `${result.packageName}: ${result.budget.name}`) },
      `${over.length} of ${results.length} budgets are over their limit (table above); raise a limit only in the change that grows the code`,
    );
  }
});
