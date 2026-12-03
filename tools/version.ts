/**
 * Version step of the release workflow (run by `changesets/action/version`, which commits the
 * result to the "Version Packages" pull request):
 *
 * 1. `changeset version`: bump versions, write CHANGELOG.md files, delete the changesets.
 * 2. `bun install --lockfile-only`: `bun.lock` records each workspace package's version and is
 *    not refreshed by Changesets (a frozen install still passes, so the drift would go unnoticed).
 * 3. Format the generated files with Biome so the pull request passes `bun run check`.
 *
 * `@changesets/changelog-github` needs `GITHUB_TOKEN` (the action provides it).
 */
import { basename, join } from 'node:path';
import { runMain } from './lib/errors.ts';
import { run } from './lib/exec.ts';
import { repoRoot } from './lib/workspace.ts';

const GENERATED = new Set(['CHANGELOG.md', 'package.json']);

const changedFiles = (): readonly string[] => {
  const tracked = run('git', ['diff', '--name-only'], {
    cwd: repoRoot,
    operation: 'list changed files',
  });
  const untracked = run('git', ['ls-files', '--others', '--exclude-standard'], {
    cwd: repoRoot,
    operation: 'list new files',
  });
  return `${tracked.stdout}\n${untracked.stdout}`
    .split('\n')
    .map((line) => line.trim())
    .filter((file) => file !== '' && GENERATED.has(basename(file)));
};

// The workspace binaries, run on Bun (`--bun` ignores their Node shebang). A missing install fails
// here instead of fetching another version from the registry.
const bin = (name: string): string => join(repoRoot, 'node_modules', '.bin', name);

runMain('Version', async () => {
  run('bun', ['--bun', bin('changeset'), 'version'], {
    cwd: repoRoot,
    operation: 'changeset version',
    inherit: true,
  });
  run('bun', ['install', '--lockfile-only'], {
    cwd: repoRoot,
    operation: 'refresh bun.lock',
    inherit: true,
  });
  const files = changedFiles();
  if (files.length > 0) {
    run('bun', ['--bun', bin('biome'), 'format', '--write', ...files], {
      cwd: repoRoot,
      operation: 'format generated files',
      inherit: true,
    });
  }
  run('git', ['status', '--short'], { cwd: repoRoot, operation: 'show changes', inherit: true });
});
