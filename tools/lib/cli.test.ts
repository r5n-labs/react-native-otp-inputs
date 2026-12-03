import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseCli } from './cli.ts';
import { isScriptError } from './errors.ts';

const USAGE = 'Usage: tool --name <value> [--quiet]';
const options = { name: { type: 'string' }, quiet: { type: 'boolean', default: false } } as const;

describe('parseCli', () => {
  it('parses like parseArgs', () => {
    const { values, positionals } = parseCli(
      { args: ['--name', 'x', '--quiet', 'file'], options, allowPositionals: true },
      USAGE,
    );
    assert.deepEqual({ ...values }, { name: 'x', quiet: true });
    assert.deepEqual(positionals, ['file']);
  });

  const bad: readonly (readonly [string, readonly string[]])[] = [
    ['an unknown flag', ['--bogus']],
    ['a missing value', ['--name']],
    ['a value that looks like a flag', ['--name', '-x']],
    ['a positional argument nobody asked for', ['stray']],
  ];
  for (const [label, args] of bad) {
    it(`reports ${label} as a usage error that carries the usage`, () => {
      assert.throws(
        () => parseCli({ args: [...args], options }, USAGE),
        (error: unknown) =>
          isScriptError(error) &&
          error._tag === 'UsageError' &&
          error.operation === 'parse arguments' &&
          error.message.includes(USAGE),
      );
    });
  }
});
