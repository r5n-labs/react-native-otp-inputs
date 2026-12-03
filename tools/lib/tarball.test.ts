import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { publicPackage, REPOSITORY, reference } from './fixtures.ts';
import { peerRangesFor } from './floors.ts';
import type { PackageKind, TarballException } from './r5n.ts';
import {
  evaluatePackage,
  type Finding,
  type FindingRule,
  inspectTarball,
  type TarballContext,
} from './tarball.ts';
import type { PackageManifest } from './workspace.ts';

const KINDS: readonly PackageKind[] = ['headless', 'react', 'react-native'];

const CONTEXT: TarballContext = {
  workspaceVersions: new Map([
    ['@acme/widgets-core', '1.2.3'],
    ['@acme/widgets-react', '1.2.3'],
    ['widgets-native', '1.2.3'],
    ['@acme/internal', '0.0.0'],
  ]),
  privateNames: new Set(['@acme/internal']),
  repository: REPOSITORY,
};

/** A package as the test mutates it: one object, edited in place before it is evaluated. */
interface Draft {
  readonly kind: PackageKind;
  readonly name: string;
  readonly directory: string;
  files: string[];
  manifest: Record<string, unknown>;
  nested: Map<string, PackageManifest>;
  allow: TarballException[];
  outside: string[];
  context: TarballContext;
}

const draft = (kind: PackageKind): Draft => {
  const base = reference(kind);
  return {
    kind,
    name: base.name,
    directory: base.directory,
    files: [...base.files],
    manifest: structuredClone(base.manifest),
    nested: new Map(),
    allow: [],
    outside: [],
    context: CONTEXT,
  };
};

const evaluate = (subject: Draft): readonly Finding[] =>
  evaluatePackage(
    {
      entries: [...subject.files.map((file) => `package/${file}`), ...subject.outside],
      manifest: subject.manifest as PackageManifest,
      nested: subject.nested,
    },
    publicPackage({
      name: subject.name,
      kind: subject.kind,
      dir: subject.directory,
      allow: subject.allow,
    }),
    subject.context,
  );

const rulesOf = (findings: readonly Finding[]): readonly FindingRule[] =>
  findings.map((finding) => finding.rule);

/** The mutated package fails with `rule` (and with a detail that mentions `detail`). */
const assertFails = (subject: Draft, rule: FindingRule, detail?: string): void => {
  const findings = evaluate(subject);
  const matching = findings.filter((finding) => finding.rule === rule);
  assert.ok(
    matching.length > 0,
    `expected a "${rule}" finding, got ${JSON.stringify(findings, null, 2)}`,
  );
  if (detail !== undefined) {
    assert.ok(
      matching.some((finding) => finding.detail.includes(detail)),
      `no "${rule}" finding mentions "${detail}": ${JSON.stringify(matching, null, 2)}`,
    );
  }
};

const setField = (subject: Draft, field: string, value: unknown): void => {
  subject.manifest[field] = value;
};

const withoutField = (subject: Draft, field: string): void => {
  delete subject.manifest[field];
};

describe('a valid package', () => {
  for (const kind of KINDS) {
    it(`has no findings (${kind})`, () => {
      assert.deepEqual(evaluate(draft(kind)), []);
    });
  }

  it('accepts a CHANGELOG, which Changesets writes at release time, and a LICENSE.md', () => {
    const subject = draft('react');
    subject.files = [
      ...subject.files.filter((file) => file !== 'LICENSE'),
      'LICENSE.md',
      'CHANGELOG.md',
    ];
    assert.deepEqual(evaluate(subject), []);
  });
});

describe('layout', () => {
  it('rejects an entry outside package/', () => {
    const subject = draft('react');
    subject.outside = ['evil/payload.js'];
    assertFails(subject, 'layout', 'evil/payload.js');
  });
});

describe('forbidden files', () => {
  const cases: readonly (readonly [string, string])[] = [
    ['a test file', 'dist/chunk.test.js'],
    ['a spec file', 'dist/chunk.spec.mjs'],
    ['a type test file', 'dist/types.test-d.ts'],
    ['a tests folder', 'dist/__tests__/helper.js'],
    ['a coverage report', 'dist/coverage/lcov.info'],
    ['a TypeScript project file', 'dist/tsconfig.build.json'],
    ['a tool configuration', 'dist/vitest.config.ts'],
    ['a build cache', 'dist/.tsbuildinfo'],
    ['a log', 'dist/debug.log'],
    ['an editor setting', '.vscode/settings.json'],
    ['a lockfile', 'bun.lock'],
    ['a binary lockfile', 'bun.lockb'],
    ['the Bun configuration', 'bunfig.toml'],
    ['a Biome configuration', 'biome.jsonc'],
  ];
  for (const [label, file] of cases) {
    it(`rejects ${label}`, () => {
      const subject = draft('react');
      subject.files.push(file);
      assertFails(subject, 'forbidden file', file);
    });
  }

  const secrets: readonly (readonly [string, string])[] = [
    ['an environment file', '.env'],
    ['a nested environment file', 'dist/.env.local'],
    ['a registry credentials file', '.npmrc'],
    ['a private key', 'dist/server.pem'],
  ];
  for (const [label, file] of secrets) {
    it(`rejects ${label}, even when "files" lists it`, () => {
      const subject = draft('react');
      subject.files.push(file);
      setField(subject, 'files', ['dist', '.env', '.npmrc', 'dist/server.pem']);
      assertFails(subject, 'forbidden file', file);
    });

    it(`never lets an exception waive ${label}`, () => {
      const subject = draft('react');
      subject.files.push(file);
      subject.allow = [{ path: '**', reason: 'tries to waive everything' }];
      assertFails(subject, 'forbidden file', file);
    });
  }
});

describe('what "files" allows', () => {
  it('rejects a file that "files" does not list', () => {
    const subject = draft('react');
    subject.files.push('tools/postinstall.js');
    assertFails(subject, 'not allow-listed', 'tools/postinstall.js');
  });

  it('rejects a file that a negated entry excludes', () => {
    const subject = draft('react-native');
    setField(subject, 'files', ['src', 'lib', '!**/*.cache']);
    subject.files.push('lib/module/index.cache');
    assertFails(subject, 'not allow-listed', 'lib/module/index.cache');
  });

  it('allows a file that a glob entry lists', () => {
    const subject = draft('react');
    setField(subject, 'files', ['dist/*.js', 'dist/*.cjs', 'dist/**/*.d.ts', 'dist/*.d.cts']);
    assert.deepEqual(evaluate(subject), []);
  });

  it('keeps "*" within one folder', () => {
    const subject = draft('react');
    setField(subject, 'files', ['dist/*.js', 'dist/*.cjs', 'dist/*.d.ts', 'dist/*.d.cts']);
    subject.files.push('dist/nested/extra.js');
    assertFails(subject, 'not allow-listed', 'dist/nested/extra.js');
  });

  it('lets "?" stand for exactly one character within a folder', () => {
    const subject = draft('react');
    setField(subject, 'files', ['dist/index.?s', 'dist/index.cjs', 'dist/*.d.ts', 'dist/*.d.cts']);
    assert.deepEqual(evaluate(subject), []);
    subject.files.push('dist/index.jss', 'dist/index./s');
    assertFails(subject, 'not allow-listed', 'dist/index.jss');
    assertFails(subject, 'not allow-listed', 'dist/index./s');
  });

  it('lets "**" cross folders', () => {
    const subject = draft('react');
    setField(subject, 'files', ['dist/**/*.js', 'dist/*.cjs', 'dist/*.d.ts', 'dist/*.d.cts']);
    subject.files.push('dist/nested/deep/extra.js');
    assert.deepEqual(evaluate(subject), []);
  });

  it('rejects a package without "files": it is the allow-list', () => {
    const subject = draft('react');
    withoutField(subject, 'files');
    assertFails(subject, 'manifest', '"files"');
  });

  it('rejects an empty "files" list and a "files" list with something else than text', () => {
    for (const files of [[], ['dist', 3], 'dist']) {
      const subject = draft('react');
      setField(subject, 'files', files);
      assertFails(subject, 'manifest', '"files"');
    }
  });

  it('rejects a "files" entry that matches nothing in the tarball', () => {
    const subject = draft('react');
    setField(subject, 'files', ['dist', 'build']);
    assertFails(subject, 'files entry', '"build"');
  });

  it('reports an unbuilt package: the build output is missing', () => {
    const subject = draft('react');
    subject.files = ['package.json', 'README.md', 'LICENSE'];
    const rules = rulesOf(evaluate(subject));
    assert.ok(rules.includes('files entry'));
    assert.ok(rules.includes('entry point'));
  });

  it('allows the targets of main, module, types and bin even outside "files"', () => {
    const subject = draft('react');
    subject.files.push('bin/cli.js');
    setField(subject, 'bin', { widgets: './bin/cli.js' });
    assert.deepEqual(evaluate(subject), []);
  });

  it('allows a nested package.json stub that "files" lists', () => {
    const subject = draft('headless');
    setField(subject, 'files', ['dist', 'dom']);
    subject.files.push('dom/package.json');
    subject.nested.set('dom/package.json', { main: '../dist/index.cjs' });
    assert.deepEqual(evaluate(subject), []);
  });
});

describe('required files', () => {
  it('requires a README', () => {
    const subject = draft('react');
    subject.files = subject.files.filter((file) => file !== 'README.md');
    assertFails(subject, 'missing file', 'README.md');
  });

  it('requires a LICENSE', () => {
    const subject = draft('react');
    subject.files = subject.files.filter((file) => file !== 'LICENSE');
    assertFails(subject, 'missing file', 'LICENSE');
  });

  it('requires a package.json', () => {
    const subject = draft('react');
    subject.files = subject.files.filter((file) => file !== 'package.json');
    assertFails(subject, 'missing file', 'package.json');
  });
});

describe('kind rules', () => {
  for (const kind of ['headless', 'react'] as const) {
    it(`rejects sources in a ${kind} package, even when "files" lists them`, () => {
      const subject = draft(kind);
      setField(subject, 'files', ['dist', 'src']);
      subject.files.push('src/index.ts');
      assertFails(subject, 'kind rule', 'src/index.ts');
    });

    it(`rejects a source map in a ${kind} package`, () => {
      const subject = draft(kind);
      subject.files.push('dist/index.js.map');
      assertFails(subject, 'source map', 'dist/index.js.map');
    });
  }

  it('allows sources and source maps in a react-native package', () => {
    assert.deepEqual(evaluate(draft('react-native')), []);
  });

  it('rejects a source map in a react-native package that ships no sources', () => {
    const subject = draft('react-native');
    subject.files = subject.files.filter((file) => !file.startsWith('src/'));
    setField(subject, 'files', ['lib']);
    withoutField(subject, 'source');
    setField(subject, 'exports', {
      '.': {
        import: { types: './lib/module/index.d.ts', default: './lib/module/index.js' },
      },
    });
    subject.files.push('lib/module/index.d.ts');
    assertFails(subject, 'source map', 'lib/module/index.js.map');
  });
});

describe('documented exceptions (r5n.tarball.allow)', () => {
  it('lets a react package ship its sources when an exception says why', () => {
    const subject = draft('react');
    setField(subject, 'files', ['dist', 'src']);
    subject.files.push('src/index.ts', 'src/internal/helper.ts');
    subject.allow = [{ path: 'src/**', reason: 'ships sources for the "source" condition' }];
    assert.deepEqual(evaluate(subject), []);
  });

  it('lets a package ship a file outside "files" that an exception names', () => {
    const subject = draft('react');
    subject.files.push('templates/starter.json');
    subject.allow = [{ path: 'templates/starter.json', reason: 'read by the CLI' }];
    assert.deepEqual(evaluate(subject), []);
  });

  it('does not waive a file the exception does not match', () => {
    const subject = draft('react');
    subject.files.push('src/index.ts', 'extra/other.js');
    setField(subject, 'files', ['dist', 'src']);
    subject.allow = [{ path: 'src/**', reason: 'ships sources' }];
    assertFails(subject, 'not allow-listed', 'extra/other.js');
  });

  it('rejects an exception that matches no file: it is stale', () => {
    const subject = draft('react');
    subject.allow = [{ path: 'src/**', reason: 'ships sources' }];
    assertFails(subject, 'exception', 'src/**');
  });
});

describe('manifest', () => {
  it('rejects a packed name that differs from the workspace package', () => {
    const subject = draft('react');
    setField(subject, 'name', '@acme/other');
    assertFails(subject, 'manifest', '@acme/other@1.2.3');
  });

  it('rejects a packed version that differs from the workspace package', () => {
    const subject = draft('react');
    setField(subject, 'version', '9.9.9');
    assertFails(subject, 'manifest', '9.9.9');
  });

  it('rejects "private": true', () => {
    const subject = draft('react');
    setField(subject, 'private', true);
    assertFails(subject, 'manifest', '"private": true');
  });

  it('rejects a package without "exports"', () => {
    const subject = draft('react');
    withoutField(subject, 'exports');
    assertFails(subject, 'manifest', '"exports"');
  });

  it('rejects "exports" without the "." entry', () => {
    const subject = draft('react');
    setField(subject, 'exports', { './package.json': './package.json' });
    assertFails(subject, 'manifest', '"exports"');
  });

  it('accepts "exports" written as a conditions map or a string', () => {
    const conditions = draft('react');
    setField(conditions, 'exports', { import: './dist/index.js', require: './dist/index.cjs' });
    assert.deepEqual(evaluate(conditions), []);
    const string = draft('react');
    setField(string, 'exports', './dist/index.js');
    assert.deepEqual(evaluate(string), []);
  });
});

describe('dependency ranges', () => {
  const protocols = [
    'workspace:^',
    'workspace:*',
    'catalog:',
    'link:../core',
    'file:../core',
    'portal:../core',
    'patch:core@1.0.0#./core.patch',
  ];
  for (const range of protocols) {
    it(`rejects ${range} for a workspace package`, () => {
      const subject = draft('react');
      setField(subject, 'dependencies', { '@acme/widgets-core': range });
      assertFails(subject, 'dependency range', 'protocol is not installable');
    });

    it(`rejects ${range} for any other package`, () => {
      const subject = draft('react');
      setField(subject, 'dependencies', { 'some-library': range });
      assertFails(subject, 'dependency range', 'protocol is not installable');
    });
  }

  it('rejects a protocol in a peer dependency', () => {
    const subject = draft('react');
    setField(subject, 'peerDependencies', {
      ...peerRangesFor('react'),
      'some-library': 'workspace:^',
    });
    assertFails(subject, 'dependency range', 'protocol is not installable');
  });

  it('rejects a range that does not accept the workspace version', () => {
    const subject = draft('react');
    setField(subject, 'dependencies', { '@acme/widgets-core': '^0.9.0' });
    assertFails(subject, 'dependency range', 'workspace version 1.2.3');
  });

  it('accepts the usual ranges of the workspace version', () => {
    for (const range of ['1.2.3', '^1.2.3', '~1.2.3', '>=1.2.3']) {
      const subject = draft('react');
      setField(subject, 'dependencies', { '@acme/widgets-core': range });
      assert.deepEqual(evaluate(subject), [], range);
    }
  });

  it('ignores devDependencies that are workspace packages', () => {
    const subject = draft('react');
    setField(subject, 'devDependencies', { '@acme/widgets-core': '^0.0.1' });
    assert.deepEqual(evaluate(subject), []);
  });
});

describe('private workspace packages are never installable', () => {
  for (const field of ['dependencies', 'peerDependencies', 'optionalDependencies'] as const) {
    it(`rejects a private package in ${field}, naming the package, the field and the dependency`, () => {
      const subject = draft('react');
      const current = (subject.manifest[field] ?? {}) as Record<string, string>;
      setField(subject, field, { ...current, '@acme/internal': '^0.0.0' });
      assertFails(subject, 'dependency range', '@acme/widgets-react');
      assertFails(subject, 'dependency range', `${field}["@acme/internal"]`);
      assertFails(subject, 'dependency range', 'private workspace package');
    });
  }

  it('allows a private package in devDependencies: it is not installed with the package', () => {
    const subject = draft('react');
    setField(subject, 'devDependencies', { '@acme/internal': '^0.0.0' });
    assert.deepEqual(evaluate(subject), []);
  });
});

describe('peer dependencies follow the kind', () => {
  it('rejects a react package without a react peer', () => {
    const subject = draft('react');
    setField(subject, 'peerDependencies', {});
    assertFails(subject, 'peer dependency', '"react"');
  });

  it('rejects a react package with a react-native peer', () => {
    const subject = draft('react');
    setField(subject, 'peerDependencies', peerRangesFor('react-native'));
    assertFails(subject, 'peer dependency', 'react-native');
  });

  it('rejects a react-native package without a react-native peer', () => {
    const subject = draft('react-native');
    setField(subject, 'peerDependencies', { react: '>=19.2.3' });
    assertFails(subject, 'peer dependency', '"react-native"');
  });

  it('rejects a headless package with a react peer', () => {
    const subject = draft('headless');
    setField(subject, 'peerDependencies', peerRangesFor('react'));
    assertFails(subject, 'peer dependency', 'headless');
  });
});

describe('repository (npm provenance compares it)', () => {
  it('rejects a repository that is not on GitHub', () => {
    const subject = draft('react');
    setField(subject, 'repository', { url: 'https://example.com/acme/widgets.git' });
    assertFails(subject, 'repository', 'github.com');
  });

  it('rejects a repository that differs from the one the release runs from', () => {
    const subject = draft('react');
    setField(subject, 'repository', {
      type: 'git',
      url: 'git+https://github.com/someone-else/widgets.git',
      directory: subject.directory,
    });
    assertFails(subject, 'repository', 'someone-else/widgets');
  });

  it('rejects a missing or wrong "repository.directory"', () => {
    const wrong = draft('react');
    setField(wrong, 'repository', {
      url: `git+https://github.com/${REPOSITORY}.git`,
      directory: 'packages/copied-from-another',
    });
    assertFails(wrong, 'repository', 'copied-from-another');
    const missing = draft('react');
    setField(missing, 'repository', `git+https://github.com/${REPOSITORY}.git`);
    assertFails(missing, 'repository', 'missing');
  });

  it('compares the repository case-insensitively and skips the check without a context', () => {
    const subject = draft('react');
    subject.context = { ...CONTEXT, repository: REPOSITORY.toUpperCase() };
    assert.deepEqual(evaluate(subject), []);
    subject.context = { ...CONTEXT, repository: undefined };
    assert.deepEqual(evaluate(subject), []);
  });
});

describe('entry points', () => {
  it('rejects an "exports" target that is not in the tarball', () => {
    const subject = draft('react');
    subject.files = subject.files.filter((file) => file !== 'dist/index.cjs');
    assertFails(subject, 'entry point', './dist/index.cjs');
  });

  it('rejects a "types" condition that is not in the tarball', () => {
    const subject = draft('react');
    subject.files = subject.files.filter((file) => file !== 'dist/index.d.ts');
    assertFails(subject, 'entry point', 'exports["."]["import"]["types"]');
  });

  for (const field of ['main', 'module', 'types']) {
    it(`rejects a "${field}" target that is not in the tarball`, () => {
      const subject = draft('react');
      setField(subject, field, './dist/missing.js');
      assertFails(subject, 'entry point', `${field} -> ./dist/missing.js`);
    });
  }

  it('rejects a "bin" target that is not in the tarball', () => {
    const subject = draft('react');
    setField(subject, 'bin', './bin/cli.js');
    assertFails(subject, 'entry point', 'bin -> ./bin/cli.js');
    setField(subject, 'bin', { widgets: './bin/cli.js' });
    assertFails(subject, 'entry point', 'bin["widgets"]');
  });

  it('rejects a react-native package whose source condition has no sources', () => {
    const subject = draft('react-native');
    subject.files = subject.files.filter((file) => !file.startsWith('src/'));
    assertFails(subject, 'entry point', './src/index.ts');
  });

  it('rejects a target that points outside the package', () => {
    const subject = draft('react');
    setField(subject, 'main', '../escape.js');
    assertFails(subject, 'entry point', 'outside the package');
  });

  it('resolves "exports" patterns against the files', () => {
    const subject = draft('react');
    setField(subject, 'exports', { '.': './dist/index.js', './internal/*': './dist/*.js' });
    assert.deepEqual(evaluate(subject), []);
    setField(subject, 'exports', { '.': './dist/index.js', './x/*': './missing/*.js' });
    assertFails(subject, 'entry point', './missing/*.js');
  });

  it('ignores null (blocked) subpaths', () => {
    const subject = draft('react');
    setField(subject, 'exports', { '.': './dist/index.js', './private/*': null });
    assert.deepEqual(evaluate(subject), []);
  });

  it('checks the targets of a nested package.json stub relative to its folder', () => {
    const subject = draft('headless');
    setField(subject, 'files', ['dist', 'dom']);
    subject.files.push('dom/package.json');
    subject.nested.set('dom/package.json', { main: '../dist/index.cjs' });
    assert.deepEqual(evaluate(subject), []);
    subject.nested.set('dom/package.json', { main: '../dist/dom.cjs' });
    assertFails(subject, 'entry point', 'dom/package.json main');
  });
});

describe('inspectTarball (a real tarball)', () => {
  const pack = (subject: Draft, extra: readonly (readonly [string, string])[]): string => {
    const root = mkdtempSync(join(tmpdir(), 'r5n-tarball-test-'));
    const write = (path: string, content: string): void => {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), content);
    };
    const manifestOf = (file: string): unknown =>
      file === 'package.json' ? subject.manifest : subject.nested.get(file);
    for (const file of subject.files) {
      const manifest = manifestOf(file);
      write(`package/${file}`, manifest === undefined ? `// ${file}\n` : JSON.stringify(manifest));
    }
    for (const [path, content] of extra) {
      write(path, content);
    }
    const tarball = join(root, 'package.tgz');
    execFileSync('tar', ['-czf', tarball, '-C', root, ...extra.map(([path]) => path), 'package'], {
      stdio: 'ignore',
    });
    return tarball;
  };
  const inspect = (subject: Draft, extra: readonly (readonly [string, string])[] = []) => {
    const tarball = pack(subject, extra);
    try {
      return inspectTarball(
        tarball,
        publicPackage({ name: subject.name, kind: subject.kind, dir: subject.directory }),
        subject.context,
      );
    } finally {
      rmSync(dirname(tarball), { recursive: true, force: true });
    }
  };

  it('passes a valid tarball and reports its files', () => {
    const report = inspect(draft('react'));
    assert.deepEqual(report.findings, []);
    assert.ok(report.files.includes('dist/index.js'));
    assert.ok(report.bytes > 0);
  });

  it('rejects an unexpected file and an entry outside package/', () => {
    const subject = draft('react');
    subject.files.push('dist/.env');
    const report = inspect(subject, [['stray.txt', 'x']]);
    const rules = rulesOf(report.findings);
    assert.ok(rules.includes('forbidden file'));
    assert.ok(rules.includes('layout'));
  });

  it('reads nested package.json stubs from the tarball', () => {
    const subject = draft('headless');
    setField(subject, 'files', ['dist', 'dom']);
    subject.files.push('dom/package.json');
    subject.nested.set('dom/package.json', { main: '../dist/dom.cjs' });
    const report = inspect(subject);
    assert.ok(
      report.findings.some(
        (finding) => finding.rule === 'entry point' && finding.detail.includes('dom.cjs'),
      ),
      JSON.stringify(report.findings),
    );
  });
});
