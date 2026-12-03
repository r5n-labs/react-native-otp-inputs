/**
 * Loads the built entry points of every public package the way a consumer does: packs the package
 * with `bun pm pack`, unpacks it (and the workspace packages it depends on) into a scratch
 * `node_modules`, then
 *
 *   - checks that every relative import in the shipped JavaScript points at a file in the package,
 *   - checks that a `"use client"` (or other) directive of an entry source is still its first statement,
 *   - imports every `import` entry and requires every `require` entry under Bun and under Node, and
 *     compares the export names of the ESM and CommonJS builds.
 *
 * React Native packages cannot be loaded outside Metro or Jest (`react-native` is Flow source), so for
 * them only the import graph and the directives are checked.
 *
 * Usage: bun tools/check-entries.ts [--runtime bun|node ...] [--keep] [package name or directory ...]
 * Build the packages first (`bun tools/build.ts --all`).
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { planBuild } from './lib/build-plan.ts';
import { parseCli } from './lib/cli.ts';
import {
  brokenImports,
  entryPoints,
  installPath,
  missingDirectives,
  parityDifferences,
  readTree,
} from './lib/entries.ts';
import { runMain, scriptError } from './lib/errors.ts';
import { run } from './lib/exec.ts';
import { packPackage } from './lib/tarball.ts';
import {
  listWorkspacePackages,
  type PublicPackage,
  publicPackages,
  repoRoot,
  selectPackages,
  sortByDependencies,
  type WorkspacePackage,
} from './lib/workspace.ts';

const USAGE =
  'Usage: bun tools/check-entries.ts [--runtime bun|node ...] [--keep] [package name or directory ...]';

const RUNTIMES = ['bun', 'node'] as const;
type Runtime = (typeof RUNTIMES)[number];

/** Runs under both runtimes and prints `{ [specifier]: { esm?: names, cjs?: names } }`. */
const PROBE = `
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { esm = [], cjs = [] } = JSON.parse(process.argv[2]);
const names = (loaded) => Object.keys(loaded).filter((name) => name !== 'default' && name !== '__esModule').sort();
const result = {};
for (const specifier of esm) {
  result[specifier] = { ...result[specifier], esm: names(await import(specifier)) };
}
for (const specifier of cjs) {
  result[specifier] = { ...result[specifier], cjs: names(require(specifier)) };
}
console.log(JSON.stringify(result));
`;

/** Packs and unpacks `pkg`, the workspace packages it needs, and links the registry packages. */
const install = (
  pkg: WorkspacePackage,
  all: readonly WorkspacePackage[],
  consumer: string,
  tarballs: string,
  done: Set<string>,
): void => {
  if (done.has(pkg.name)) {
    return;
  }
  done.add(pkg.name);
  const target = installPath(consumer, pkg.name);
  mkdirSync(target, { recursive: true });
  run('tar', ['-xzf', packPackage(pkg, tarballs), '--strip-components=1', '-C', target], {
    operation: `unpack ${pkg.name}`,
  });
  const fields = ['dependencies', 'peerDependencies', 'optionalDependencies'] as const;
  for (const name of fields.flatMap((field) =>
    Object.keys((pkg.manifest[field] as Record<string, string> | undefined) ?? {}),
  )) {
    const workspace = all.find((candidate) => candidate.name === name);
    if (workspace !== undefined) {
      install(workspace, all, consumer, tarballs, done);
      continue;
    }
    const source = join(repoRoot, 'node_modules', ...name.split('/'));
    const link = installPath(consumer, name);
    if (existsSync(source) && !existsSync(link)) {
      mkdirSync(dirname(link), { recursive: true });
      symlinkSync(source, link, 'dir');
    }
  }
};

const probe = (
  runtime: Runtime,
  consumer: string,
  pkg: PublicPackage,
): Readonly<Record<string, { esm?: readonly string[]; cjs?: readonly string[] }>> => {
  const entries = entryPoints(pkg.name, pkg.manifest);
  const specifiers = (format: 'esm' | 'cjs'): readonly string[] => [
    ...new Set(entries.filter((entry) => entry.format === format).map((entry) => entry.specifier)),
  ];
  const command = runtime === 'bun' ? process.execPath : 'node';
  const { stdout } = run(
    command,
    [
      join(consumer, 'probe.mjs'),
      JSON.stringify({ esm: specifiers('esm'), cjs: specifiers('cjs') }),
    ],
    { cwd: consumer, operation: `load ${pkg.name} under ${runtime}` },
  );
  return JSON.parse(stdout.trim().split('\n').at(-1) ?? '{}') as ReturnType<typeof probe>;
};

const check = (
  pkg: PublicPackage,
  consumer: string,
  runtimes: readonly Runtime[],
): readonly string[] => {
  const problems: string[] = [];
  const installed = installPath(consumer, pkg.name);
  const tree = readTree(installed);
  for (const { file, specifier } of brokenImports(tree)) {
    problems.push(`${file} imports ${specifier}, which is not in the package`);
  }
  const plan = planBuild({
    name: pkg.name,
    kind: pkg.r5n.kind,
    manifest: pkg.manifest,
    exists: (path) => existsSync(join(pkg.dir, path)),
  });
  for (const entry of plan.formats.flatMap((format) => format.entries)) {
    const built = tree.get(entry.output);
    const missing = missingDirectives(
      readFileSync(join(pkg.dir, entry.source), 'utf8'),
      built ?? '',
    );
    for (const directive of missing) {
      problems.push(
        `${entry.output} must start with "${directive}" (the directive of ${entry.source})`,
      );
    }
  }
  if (pkg.r5n.kind === 'react-native') {
    return problems;
  }
  for (const runtime of runtimes) {
    try {
      for (const [specifier, loaded] of Object.entries(probe(runtime, consumer, pkg))) {
        if (loaded.esm === undefined || loaded.cjs === undefined) {
          continue;
        }
        const { onlyEsm, onlyCjs } = parityDifferences(loaded.esm, loaded.cjs);
        for (const name of onlyEsm) {
          problems.push(`${runtime}: ${specifier} exports ${name} from ESM but not from CommonJS`);
        }
        for (const name of onlyCjs) {
          problems.push(`${runtime}: ${specifier} exports ${name} from CommonJS but not from ESM`);
        }
      }
    } catch (error) {
      problems.push(error instanceof Error ? error.message : String(error));
    }
  }
  return problems;
};

runMain('Entry check', async () => {
  const { values, positionals } = parseCli(
    {
      options: {
        runtime: { type: 'string', multiple: true },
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
  const requested = values.runtime ?? RUNTIMES;
  const runtimes = requested.filter((name): name is Runtime =>
    (RUNTIMES as readonly string[]).includes(name),
  );
  if (runtimes.length !== requested.length) {
    throw scriptError(
      'UsageError',
      'parse arguments',
      { runtime: requested },
      `--runtime is ${RUNTIMES.join(' or ')}\n${USAGE}`,
    );
  }
  const all = sortByDependencies(listWorkspacePackages());
  const packages = selectPackages(publicPackages(), positionals);
  const consumer = mkdtempSync(join(tmpdir(), 'r5n-entries-'));
  try {
    const tarballs = join(consumer, 'tarballs');
    mkdirSync(tarballs);
    writeFileSync(join(consumer, 'package.json'), '{"private":true,"type":"module"}\n');
    writeFileSync(join(consumer, 'probe.mjs'), PROBE);
    const done = new Set<string>();
    for (const pkg of packages) {
      install(pkg, all, consumer, tarballs, done);
    }
    const failures: string[] = [];
    for (const pkg of packages) {
      const problems = check(pkg, consumer, runtimes);
      const where =
        pkg.r5n.kind === 'react-native' ? 'import graph and directives' : runtimes.join(' and ');
      console.log(`${problems.length === 0 ? 'ok  ' : 'FAIL'} ${pkg.name} (${where})`);
      for (const problem of problems) {
        console.log(`  - ${problem}`);
      }
      if (problems.length > 0) {
        failures.push(pkg.name);
      }
    }
    if (failures.length > 0) {
      throw scriptError(
        'BuildFailed',
        'check built entries',
        { failed: failures },
        `${failures.length} of ${packages.length} packages have broken entries (details above)`,
      );
    }
  } finally {
    if (values.keep) {
      console.log(`Consumer kept in ${consumer}`);
    } else {
      rmSync(consumer, { recursive: true, force: true });
    }
  }
});
