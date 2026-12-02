import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { repoRoot } from './workspace.ts';

const ci = readFileSync(join(repoRoot, '.github', 'workflows', 'ci.yml'), 'utf8');

/** The text of one top-level job of the workflow. */
const job = (id: string): string => {
  const start = ci.indexOf(`\n  ${id}:\n`);
  assert.notEqual(start, -1, `job ${id} exists`);
  const rest = ci.slice(start + 1);
  const next = rest.slice(1).search(/\n {2}[a-z][\w-]*:\n/);
  return next === -1 ? rest : rest.slice(0, next + 1);
};

describe('the "CI passed" gate of ci.yml', () => {
  const gate = job('ci');

  it('runs unless the run was cancelled, so it still fails when a needed job failed', () => {
    assert.match(gate, /\n {4}if: \$\{\{ !cancelled\(\) \}\}\n/);
    assert.doesNotMatch(gate, /always\(\)/);
  });

  it('needs the planner as well as the checks, so a failed plan cannot hide behind skipped jobs', () => {
    assert.match(gate, /needs: \[plan, check, packages, workflows, compatibility-floor\]/);
  });

  // The `jq` program of the step, run against `needs` documents like the ones GitHub builds.
  const program = /jq -r '([^']+)'/.exec(gate)?.[1];
  const jq = spawnSync('jq', ['--version'], { encoding: 'utf8' }).status === 0;

  const failures = (needs: Record<string, string>): string => {
    const document = JSON.stringify(
      Object.fromEntries(Object.entries(needs).map(([name, result]) => [name, { result }])),
    );
    const result = spawnSync('jq', ['-r', program ?? '', '-'], {
      input: document,
      encoding: 'utf8',
    });
    return result.stdout.trim();
  };

  const passing = { plan: 'success', check: 'success', packages: 'success', workflows: 'success' };

  it('passes when the compatibility jobs succeeded or were skipped', { skip: !jq }, () => {
    assert.ok(program, 'the gate has a jq program');
    assert.equal(failures({ ...passing, 'compatibility-floor': 'success' }), '');
    assert.equal(failures({ ...passing, 'compatibility-floor': 'skipped' }), '');
  });

  for (const [label, needs] of [
    ['a failed plan', { ...passing, plan: 'failure', 'compatibility-floor': 'skipped' }],
    ['a failed check', { ...passing, check: 'failure', 'compatibility-floor': 'success' }],
    ['a failed floor job', { ...passing, 'compatibility-floor': 'failure' }],
    ['a cancelled job', { ...passing, workflows: 'cancelled', 'compatibility-floor': 'success' }],
  ] as const) {
    it(`fails on ${label}`, { skip: !jq }, () => {
      assert.notEqual(failures(needs), '');
    });
  }
});
