import assert from 'node:assert/strict';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { lintCommands } from './package-lint.ts';

describe('lintCommands', () => {
  const commands = lintCommands('/repo/node_modules/.bin', '/tmp/pack/acme-widgets-1.0.0.tgz');
  const argsOf = (tool: string): readonly string[] =>
    commands.find((command) => command.tool === tool)?.args ?? [];

  it('runs publint and attw, each on the tarball', () => {
    assert.deepEqual(
      commands.map((command) => command.tool),
      ['publint', 'attw'],
    );
    for (const command of commands) {
      assert.ok(command.args.includes('/tmp/pack/acme-widgets-1.0.0.tgz'), command.tool);
    }
  });

  it('runs both on Bun, from the workspace binaries', () => {
    for (const tool of ['publint', 'attw']) {
      assert.deepEqual(argsOf(tool).slice(0, 2), ['--bun', join('/repo/node_modules/.bin', tool)]);
    }
  });

  it('keeps publint strict, so a warning fails the check', () => {
    assert.ok(argsOf('publint').includes('--strict'));
  });

  it('never packs with npm: attw reads the tarball it is given', () => {
    assert.ok(!argsOf('attw').some((argument) => argument === '--pack' || argument === '-P'));
  });
});
