/**
 * The linters `tools/check-packages.ts` runs over a packed tarball: publint (strict) and Are the
 * Types Wrong?. They are arguments of `bun`, so the commands can be tested without running them.
 */
import { join } from 'node:path';

export interface LintCommand {
  readonly tool: 'publint' | 'attw';
  /** Arguments of `bun`. */
  readonly args: readonly string[];
}

/**
 * Both tools start with a Node shebang; `bun --bun <bin>` runs them on Bun instead, and `binDir` is
 * the workspace's `node_modules/.bin`, so a missing install fails instead of fetching another
 * version. They read the tarball made by `bun pm pack` (what the release publishes): `attw --pack`
 * would run `npm pack` and need Node and npm for nothing else.
 */
export const lintCommands = (binDir: string, tarball: string): readonly LintCommand[] => [
  { tool: 'publint', args: ['--bun', join(binDir, 'publint'), tarball, '--strict'] },
  { tool: 'attw', args: ['--bun', join(binDir, 'attw'), tarball] },
];
