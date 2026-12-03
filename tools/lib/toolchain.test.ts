/**
 * The task surface of the repository: root scripts, the scripts of each package, the workflows and
 * the git hook. They are all text, and the old names (`lint`, `typecheck`, `test:scripts`, ...)
 * would otherwise survive in some forgotten place until a job fails.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { listWorkspacePackages, repoRoot, rootManifest } from './workspace.ts';

const read = (path: string): string => readFileSync(join(repoRoot, path), 'utf8');

const rootScripts = (): Readonly<Record<string, string>> => rootManifest().scripts ?? {};

const workflowFiles = (): readonly string[] => [
  ...readdirSync(join(repoRoot, '.github', 'workflows'))
    .filter((file) => file.endsWith('.yml'))
    .map((file) => `.github/workflows/${file}`),
  '.github/actions/setup/action.yml',
];

/** Tools that start with a Node shebang: on Bun they need `--bun`, or they run on Node. */
const NODE_TOOLS = ['biome', 'tsc', 'publint', 'attw', 'lefthook'] as const;

/** `command` without the invocations that run on Bun: what is left must not name a Node tool. */
const withoutBunInvocations = (command: string): string =>
  command
    .replace(
      new RegExp(`--bun (?:\\./node_modules/\\.bin/)?(?:${NODE_TOOLS.join('|')})\\b`, 'g'),
      '',
    )
    // `bun tools/x.ts` and `bun test` run on Bun by themselves.
    .replace(/\bbun (?:--bun )?(?:test|tools\/[\w-]+\.ts|\.\.\/\.\.\/tools\/[\w-]+\.ts)\b/g, '');

describe('root scripts', () => {
  const scripts = rootScripts();

  it('offer the task surface: check, fmt, build, test, size, package and tarball checks, verify', () => {
    for (const name of [
      'check',
      'check:lint',
      'check:types',
      'fmt',
      'build',
      'test',
      'test:coverage',
      'size',
      'check:packages',
      'check:tarballs',
      'verify',
      'new-package',
      'ci:matrix',
      'stone',
      'release:preview',
    ]) {
      assert.ok(name in scripts, `${name} is a root script`);
    }
  });

  it('no longer offer the old names', () => {
    for (const name of [
      'lint',
      'lint:fix',
      'format',
      'typecheck',
      'typecheck:scripts',
      'test:scripts',
    ]) {
      assert.equal(name in scripts, false, `${name} is gone`);
    }
  });

  it('keep `check` static: lint and types, no build and no tests', () => {
    assert.equal(scripts.check, 'bun run check:lint && bun run check:types');
    assert.doesNotMatch(`${scripts['check:lint']} ${scripts['check:types']}`, /build|test/);
  });

  it('fmt writes what check only reads', () => {
    assert.match(scripts.fmt ?? '', /biome check --write \.$/);
    assert.doesNotMatch(scripts['check:lint'] ?? '', /--write/);
  });

  it('verify runs every gate, with the build before the type checks that read it', () => {
    const steps = (scripts.verify ?? '').split(' && ').map((step) => step.replace('bun run ', ''));
    for (const gate of [
      'check:lint',
      'build',
      'check:types',
      'test:coverage',
      'check:packages',
      'check:tarballs',
      'size',
    ]) {
      assert.ok(steps.includes(gate), `verify runs ${gate}`);
    }
    assert.ok(steps.indexOf('build') < steps.indexOf('check:types'), 'build, then check:types');
    assert.ok(steps.indexOf('build') < steps.indexOf('test:coverage'), 'build, then the tests');
    assert.ok(steps.indexOf('test:coverage') < steps.indexOf('check:packages'));
  });

  it('only run scripts that exist', () => {
    for (const [name, command] of Object.entries(scripts)) {
      for (const [, target] of command.matchAll(/\bbun run (?:--[\w-]+ )*([\w:-]+)/g)) {
        if (target !== undefined && !['biome', 'tsc'].includes(target)) {
          assert.ok(
            target in scripts || target.startsWith('--'),
            `${name} runs missing script ${target}`,
          );
        }
      }
    }
  });
});

describe('every tool runs on Bun', () => {
  const sources: readonly (readonly [string, string])[] = [
    ...Object.entries(rootScripts()).map(
      ([name, command]) => [`root script ${name}`, command] as const,
    ),
    ...listWorkspacePackages().flatMap((pkg) =>
      Object.entries(pkg.manifest.scripts ?? {}).map(
        ([name, command]) => [`${pkg.name} script ${name}`, command] as const,
      ),
    ),
    // Only the commands: the file's comments and job names may name the tools.
    ...read('lefthook.yml')
      .split('\n')
      .filter((line) => /^\s*(- )?run:/.test(line))
      .map((line) => ['lefthook.yml', line] as const),
  ];

  for (const [label, command] of sources) {
    it(`${label} starts no Node tool without --bun`, () => {
      const rest = withoutBunInvocations(command).replace(/^\s*#.*$/gm, '');
      for (const tool of NODE_TOOLS) {
        assert.doesNotMatch(rest, new RegExp(`(?<![\\w./-])${tool}\\b`), `${label}: ${tool}`);
      }
      assert.doesNotMatch(rest, /\b(?:npx|npm run|node )/, label);
    });
  }
});

describe('the scripts of the packages', () => {
  const packages = listWorkspacePackages();

  for (const pkg of packages.filter((candidate) => !candidate.isPrivate)) {
    it(`${pkg.name} has build, check, test and test:coverage, which the root scripts run`, () => {
      const scripts = pkg.manifest.scripts ?? {};
      for (const name of ['build', 'check', 'test', 'test:coverage']) {
        assert.ok(name in scripts, `${pkg.relativeDir}/package.json lacks the script ${name}`);
      }
    });
  }

  for (const pkg of packages) {
    it(`${pkg.name} has none of the old script names`, () => {
      const names = Object.keys(pkg.manifest.scripts ?? {});
      assert.deepEqual(
        names.filter((name) => ['typecheck', 'lint', 'check:package', 'test:ci'].includes(name)),
        [],
      );
    });
  }
});

describe('the workflows', () => {
  for (const file of workflowFiles()) {
    it(`${file} runs only root scripts that exist`, () => {
      const scripts = rootScripts();
      const text = read(file);
      const calls = [...text.matchAll(/\bbun run ([\w:-]+)/g)].map((match) => match[1] ?? '');
      for (const call of calls) {
        assert.ok(call in scripts, `${file} runs "bun run ${call}", which is not a root script`);
      }
    });
  }

  it('set up Node.js only to publish to npm and to load the built entries as a consumer', () => {
    for (const file of workflowFiles().filter((candidate) => !candidate.endsWith('release.yml'))) {
      const text = read(file);
      // Commands only: descriptions and comments may say "npm".
      const commands = text.split('\n').filter((line) => /^\s*(- )?run:/.test(line));
      assert.doesNotMatch(commands.join('\n'), /\bnpm\b|\bnpx\b|\bnode /, file);
      if (!file.endsWith('ci.yml')) {
        assert.doesNotMatch(text, /setup-node|node-version/, file);
        continue;
      }
      // CI sets Node up once, as the runtime of the consumer check in the `packages` job: the
      // packages ship to Node users, so their built entries are loaded under Node as well as Bun.
      assert.equal(text.match(/setup-node/g)?.length, 1, 'one Node setup in ci.yml');
      const packages = text.slice(text.indexOf('\n  packages:\n'), text.indexOf('\n  plan:\n'));
      assert.match(packages, /setup-node/, 'the packages job is the one that sets Node up');
      assert.match(packages, /check-entries/, 'and it uses Node for the entry-point check');
    }
    // `sis roll` packs and publishes with npm: Node is set up once, before it runs, and the
    // workflow checks the npm version that trusted publishing needs.
    const release = read('.github/workflows/release.yml');
    assert.equal(release.match(/setup-node/g)?.length, 1, 'one Node setup in release.yml');
    assert.ok(
      release.indexOf('setup-node') < release.indexOf('bun sis roll'),
      'Node is set up before the release runs npm',
    );
    assert.match(release, /npm --version/, 'the npm version is checked');
    assert.doesNotMatch(
      read('.github/workflows/release-pr.yml'),
      /setup-node/,
      'no Node to open the PR',
    );
  });
});

/**
 * Documents whose `bun run <script>` mentions must name a root script, so a renamed script cannot
 * survive in the prose. A document that mentions one joins this list. Write other invocations
 * (`bun --filter <package> test`, `bun tools/x.ts`) without `bun run`, which this check reads.
 */
const CHECKED_DOCUMENTS: readonly string[] = [
  '.github/RELEASING.md',
  '.github/pull_request_template.md',
  'CONTRIBUTING.md',
  'README.md',
  'docs/README.md',
  'docs/monorepo.md',
  'docs/otp-inputs/architecture.md',
  'docs/otp-inputs/core/overview.md',
  'packages/otp-core/README.md',
  'templates/README.md',
];

describe('documents name only root scripts', () => {
  for (const file of CHECKED_DOCUMENTS) {
    it(`${file}`, () => {
      const scripts = rootScripts();
      const mentions = [...read(file).matchAll(/\bbun run (?:--[\w-]+ )*([\w:-]+)/g)].map(
        (match) => match[1] ?? '',
      );
      assert.ok(mentions.length > 0, `${file} mentions at least one script`);
      for (const mention of mentions) {
        assert.ok(
          mention in scripts,
          `${file} runs "bun run ${mention}", which is not a root script`,
        );
      }
    });
  }
});
