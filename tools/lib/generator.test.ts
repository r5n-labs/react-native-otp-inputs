import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { isScriptError } from './errors.ts';
import { REPOSITORY } from './fixtures.ts';
import { peerRangesFor } from './floors.ts';
import {
  applyPlan,
  manualSteps,
  type NewPackageInput,
  npmNameProblem,
  planGeneration,
  type RenderedPackage,
  type RepoFacts,
  readTemplate,
  renderPackage,
  resolveNames,
} from './generator.ts';
import { NEW_PACKAGE_USAGE, readNewPackageArgs } from './new-package-args.ts';
import { KINDS, type PackageKind, parseR5n, peerProblems } from './r5n.ts';
import { repoRoot } from './workspace.ts';

const TEMPLATES = join(repoRoot, 'templates');

const FACTS: RepoFacts = {
  repository: REPOSITORY,
  baseBranch: 'main',
  license: 'MIT',
  licenceText: 'The MIT License (MIT)\n\nCopyright (c) 2026 Acme\n',
  people: { author: 'Ada <ada@example.com>', contributors: ['Bob <bob@example.com>'] },
  existingNames: new Set(['@acme/existing']),
  devDependencies: new Map([
    ['react', '19.9.9'],
    ['react-native', '0.99.0'],
  ]),
};

const render = (input: NewPackageInput, facts: RepoFacts = FACTS): RenderedPackage =>
  renderPackage(
    input,
    facts,
    readTemplate(TEMPLATES, input.kind),
    readTemplate(TEMPLATES, 'product-docs'),
  );

const manifestOf = (rendered: RenderedPackage): Record<string, unknown> => {
  const file = rendered.files.find((candidate) => candidate.path.endsWith('/package.json'));
  assert.ok(file, 'package.json is generated');
  return JSON.parse(file.content) as Record<string, unknown>;
};

const inputFor = (kind: PackageKind): NewPackageInput => ({
  product: 'gadgets',
  kind,
  name: `gadgets-${kind}`,
  scope: '@acme',
});

const rejectsWith = (action: () => unknown, message: RegExp): void => {
  assert.throws(
    action,
    (error: unknown) =>
      isScriptError(error) && error._tag === 'UsageError' && message.test(error.message),
  );
};

describe('resolveNames', () => {
  it('builds the npm name and the folder from the flags', () => {
    assert.deepEqual(
      resolveNames({ product: 'gadgets', kind: 'headless', name: 'gadgets-core', scope: '@acme' }),
      {
        fullName: '@acme/gadgets-core',
        unscopedName: 'gadgets-core',
        folder: 'gadgets-core',
      },
    );
    assert.equal(
      resolveNames({ product: 'gadgets', kind: 'react', name: 'gadgets-react' }).fullName,
      'gadgets-react',
    );
    assert.equal(
      resolveNames({ product: 'gadgets', kind: 'react-native', name: 'gadgets' }).folder,
      'gadgets-react-native',
    );
  });

  it('accepts a full scoped name, and rejects a scope that contradicts it', () => {
    assert.equal(
      resolveNames({ product: 'gadgets', kind: 'react', name: '@acme/gadgets-react' }).fullName,
      '@acme/gadgets-react',
    );
    rejectsWith(
      () => resolveNames({ product: 'gadgets', kind: 'react', name: '@acme/x', scope: '@other' }),
      /contradicts/,
    );
  });

  const invalid: readonly (readonly [string, NewPackageInput, RegExp])[] = [
    ['an upper-case product', { product: 'Gadgets', kind: 'react', name: 'x' }, /--product/],
    ['a product with a space', { product: 'my product', kind: 'react', name: 'x' }, /--product/],
    ['an unknown kind', { product: 'g', kind: 'vue' as PackageKind, name: 'x' }, /--kind/],
    ['an upper-case name', { product: 'g', kind: 'react', name: 'Gadgets' }, /--name/],
    ['a name with a slash', { product: 'g', kind: 'react', name: 'a/b' }, /--name/],
    [
      'a scoped name with more than one slash',
      { product: 'g', kind: 'react', name: '@acme/a/b' },
      /at most one "\/"/,
    ],
    [
      'a scoped name with a trailing slash',
      { product: 'g', kind: 'react', name: '@acme/' },
      /--name/,
    ],
    ['a name that npm reserves', { product: 'g', kind: 'react', name: 'node_modules' }, /reserves/],
    ['favicon.ico', { product: 'g', kind: 'react', name: 'favicon.ico' }, /reserves/],
    ['a core module name', { product: 'g', kind: 'react', name: 'http' }, /core module/],
    ['a name with a tilde', { product: 'g', kind: 'react', name: 'a~b' }, /URL-friendly/],
    ['a bare scope as name', { product: 'g', kind: 'react', name: '@acme' }, /--name/],
    ['a scope without @', { product: 'g', kind: 'react', name: 'x', scope: 'acme' }, /--scope/],
    ['a long name', { product: 'g', kind: 'react', name: 'x'.repeat(220) }, /214/],
    [
      'a multi-line description',
      { product: 'g', kind: 'react', name: 'x', description: 'a\nb' },
      /--description/,
    ],
    [
      'a description of 201 characters',
      { product: 'g', kind: 'react', name: 'x', description: 'a'.repeat(201) },
      /--description/,
    ],
    [
      'a description with a TODO',
      { product: 'g', kind: 'react', name: 'x', description: 'TODO: write this' },
      /--description must not contain placeholder text/,
    ],
    [
      'a description with a token',
      { product: 'g', kind: 'react', name: 'x', description: 'Logic of {{name}}' },
      /--description must not contain placeholder text/,
    ],
    [
      'a description with FIXME',
      { product: 'g', kind: 'react', name: 'x', description: 'FIXME later' },
      /--description/,
    ],
    [
      'a description with CHANGEME',
      { product: 'g', kind: 'react', name: 'x', description: 'CHANGEME' },
      /--description/,
    ],
    [
      'a description with <name>',
      { product: 'g', kind: 'react', name: 'x', description: 'Logic of <name>' },
      /--description/,
    ],
    [
      'a description that closes a comment',
      { product: 'g', kind: 'react', name: 'x', description: 'a */ b' },
      /--description/,
    ],
  ];
  for (const [label, input, message] of invalid) {
    it(`rejects ${label}`, () => {
      rejectsWith(() => resolveNames(input), message);
    });
  }

  it('accepts a description of exactly 200 characters', () => {
    const description = 'a'.repeat(200);
    assert.equal(
      resolveNames({ product: 'g', kind: 'react', name: 'x', description }).fullName,
      'x',
    );
  });
});

describe('npmNameProblem (the rules npm applies to a new package)', () => {
  it('accepts ordinary names', () => {
    for (const name of ['gadgets', 'gadgets-react', '@acme/gadgets-core', 'a.b_c-d', '@r5n/a1']) {
      assert.equal(npmNameProblem(name), undefined, name);
    }
  });

  const refused: readonly (readonly [string, string, RegExp])[] = [
    ['upper case', 'Gadgets', /capital letters/],
    ['upper case in a scope', '@Acme/gadgets', /capital letters/],
    ['a leading dot', '.hidden', /start with/],
    ['a leading underscore', '@acme/_x', /start with/],
    ['a space', 'a b', /URL-friendly/],
    ['an unsafe character in a scope', '@ac me/x', /URL-friendly/],
    ['a bang', 'a!b', /URL-friendly/],
    ['a parenthesis', 'a(b)', /URL-friendly/],
    ['an apostrophe', "a'b", /URL-friendly/],
    ['node_modules', 'node_modules', /reserves/],
    ['node_modules in a scope', '@acme/node_modules', /reserves/],
    ['favicon.ico', 'favicon.ico', /reserves/],
    ['a core module', 'fs', /core module/],
    ['a core module with a slash', 'path', /core module/],
    ['215 characters', 'a'.repeat(215), /214/],
  ];
  for (const [label, name, message] of refused) {
    it(`refuses ${label}`, () => {
      assert.match(npmNameProblem(name) ?? '', message);
    });
  }

  it('allows a core module name inside a scope and a name of 214 characters', () => {
    assert.equal(npmNameProblem('@acme/http'), undefined);
    assert.equal(npmNameProblem('a'.repeat(214)), undefined);
  });
});

describe('renderPackage', () => {
  for (const kind of KINDS) {
    describe(kind, () => {
      const rendered = render(inputFor(kind));
      const manifest = manifestOf(rendered);

      it('declares the r5n block the tooling reads, and a peer range that matches the kind', () => {
        const block = parseR5n(String(manifest.name), manifest.r5n);
        assert.equal(block.kind, kind);
        assert.equal(block.product, 'gadgets');
        assert.deepEqual(
          peerProblems(kind, manifest.peerDependencies as Record<string, string> | undefined),
          [],
        );
      });

      it('takes its peer ranges from the support floors, so a template cannot drift from them', () => {
        assert.deepEqual(manifest.peerDependencies ?? {}, peerRangesFor(kind));
      });

      it('starts with one size budget on its built entry, which `tools/size.ts` enforces', () => {
        const block = parseR5n(String(manifest.name), manifest.r5n);
        assert.equal(block.size?.length, 1);
        const [budget] = block.size ?? [];
        assert.equal(budget?.name, manifest.name);
        assert.equal(budget?.limitText, '1 kB');
        // The budget measures the file consumers get for `import`: the manifest's `module` entry.
        assert.deepEqual(
          budget?.entries.map((entry) => entry.file),
          [String(manifest.module).replace(/^\.\//, '')],
        );
      });

      it('runs on Bun only: build, check, test and test:coverage, and no other tool config', () => {
        const scripts = manifest.scripts as Record<string, string>;
        assert.deepEqual(Object.keys(scripts).sort(), ['build', 'check', 'test', 'test:coverage']);
        for (const [name, command] of Object.entries(scripts)) {
          assert.match(command, /^bun /, name);
          assert.doesNotMatch(command, /jest|vitest|tsdown|bob|npx|node /, name);
        }
        const paths = rendered.files.map((file) => file.path.slice(rendered.directory.length + 1));
        assert.ok(paths.includes('bunfig.toml'), 'a bunfig.toml with the coverage threshold');
        assert.deepEqual(
          paths.filter((path) => /(jest|vitest|tsdown|babel|bob)[^/]*$/.test(path)),
          [],
        );
        const devDependencies = Object.keys(manifest.devDependencies as Record<string, string>);
        assert.deepEqual(
          devDependencies.filter((name) =>
            /jest|vitest|tsdown|babel|builder-bob|size-limit/.test(name),
          ),
          [],
        );
        assert.equal(
          Object.keys(manifest).some((key) => /builder-bob|jest|babel/.test(key)),
          false,
          'no tool configuration block in package.json',
        );
      });

      it('names the package, its repository and its folder', () => {
        assert.equal(manifest.name, `@acme/gadgets-${kind}`);
        assert.equal(manifest.version, '0.0.0');
        assert.deepEqual(manifest.repository, {
          type: 'git',
          url: `git+https://github.com/${REPOSITORY}.git`,
          directory: rendered.directory,
        });
        assert.equal(
          manifest.homepage,
          `https://github.com/${REPOSITORY}/tree/main/${rendered.directory}#readme`,
        );
      });

      it('takes the licence and people from the repository, after "repository"', () => {
        assert.equal(manifest.license, 'MIT');
        assert.equal(manifest.author, 'Ada <ada@example.com>');
        assert.deepEqual(manifest.contributors, ['Bob <bob@example.com>']);
        const keys = Object.keys(manifest);
        assert.deepEqual(keys.slice(keys.indexOf('repository'), keys.indexOf('repository') + 4), [
          'repository',
          'license',
          'author',
          'contributors',
        ]);
      });

      it('publishes publicly with a files allow-list and no private flag', () => {
        assert.deepEqual(manifest.publishConfig, { access: 'public' });
        assert.ok(Array.isArray(manifest.files) && manifest.files.includes('CHANGELOG.md'));
        assert.equal(manifest.private, undefined);
        assert.equal(manifest.sideEffects, false);
      });

      it('ships the licence text, a README and a smoke test', () => {
        const paths = rendered.files.map((file) => file.path);
        assert.ok(paths.includes(`${rendered.directory}/LICENSE`));
        assert.equal(
          rendered.files.find((file) => file.path.endsWith('/LICENSE'))?.content,
          FACTS.licenceText,
        );
        assert.ok(paths.includes(`${rendered.directory}/README.md`));
        assert.ok(paths.some((path) => /\.test\.tsx?$/.test(path)));
      });

      it('has the tsconfig.build.json that tools/build.ts needs: declarations only, no tests', () => {
        const build = rendered.files.find((file) => file.path.endsWith('/tsconfig.build.json'));
        assert.ok(build, 'tsconfig.build.json is generated');
        const config = JSON.parse(build.content);
        assert.equal(config.extends, './tsconfig.json');
        assert.equal(config.compilerOptions.emitDeclarationOnly, true);
        assert.equal(config.compilerOptions.noEmit, false);
        assert.deepEqual(config.compilerOptions.types, [], 'the build sees no test globals');
        assert.ok(
          config.exclude.some((pattern: string) => /test/.test(pattern)),
          'tests are left out of the declarations',
        );
      });

      it('leaves no token or placeholder text behind', () => {
        for (const { path, content } of [...rendered.files, rendered.docs]) {
          assert.doesNotMatch(content, /\{\{|TODO|FIXME|CHANGEME|<name>/, path);
        }
      });
    });
  }

  it('pins devDependencies to the versions the workspace already uses, and keeps the rest', () => {
    const react = manifestOf(render(inputFor('react'))).devDependencies as Record<string, string>;
    assert.equal(react.react, '19.9.9');
    assert.equal(react['react-dom'], '19.3.1');
    const native = manifestOf(render(inputFor('react-native'))).devDependencies as Record<
      string,
      string
    >;
    assert.equal(native['react-native'], '0.99.0');
    assert.equal(native.react, '19.9.9');
  });

  it('omits author and contributors when no package has them', () => {
    const manifest = manifestOf(render(inputFor('headless'), { ...FACTS, people: {} }));
    assert.equal(manifest.author, undefined);
    assert.equal(manifest.contributors, undefined);
    assert.equal(manifest.license, 'MIT');
  });

  it('keeps a description with quotes and backslashes valid in JSON and the sources', () => {
    const rendered = render({
      ...inputFor('headless'),
      description: 'The "best" \\ small \'core\'',
    });
    assert.equal(manifestOf(rendered).description, 'The "best" \\ small \'core\'');
  });

  it('writes the stone of the first release: minor, one honest line', () => {
    const { stone } = render({ ...inputFor('react'), description: 'Gadget bits for React.' });
    assert.equal(stone.path, '.sisyphus/stones/gadgets-react-initial-release.json');
    assert.deepEqual(JSON.parse(stone.content), {
      id: 'gadgets-react-initial-release',
      message: 'First release: Gadget bits for React.',
      minor: ['@acme/gadgets-react'],
    });
    assert.ok(stone.content.endsWith('}\n'), 'one trailing newline');
  });

  it('quotes a description that holds quotes and backslashes, so the stone stays valid JSON', () => {
    const { stone } = render({ ...inputFor('headless'), description: 'The "best" \\ small core' });
    assert.equal(
      (JSON.parse(stone.content) as { message: string }).message,
      'First release: The "best" \\ small core',
    );
  });

  it('names the stone after the folder, so two packages of a product never share one', () => {
    const paths = KINDS.map((kind) => render(inputFor(kind)).stone.path);
    assert.equal(new Set(paths).size, KINDS.length);
  });

  it('writes the docs stub for the product, linking to the package', () => {
    const { docs } = render(inputFor('headless'));
    assert.equal(docs.path, 'docs/gadgets/README.md');
    assert.match(docs.content, /# Gadgets/);
    assert.match(docs.content, /\.\.\/\.\.\/packages\/gadgets-core\/README\.md/);
  });

  it('react-native: the smoke test runs on `bun test` through the shared test double', () => {
    const rendered = render(inputFor('react-native'));
    const file = (path: string): string => {
      const found = rendered.files.find((candidate) => candidate.path.endsWith(`/${path}`));
      assert.ok(found, `${path} is generated`);
      return found.content;
    };
    assert.match(file('bunfig.toml'), /preload = \["@r5n\/test-react-native\/preload"\]/);
    assert.match(file('bunfig.toml'), /coverageThreshold = \{ lines = 0\.95, functions = 0\.95 \}/);
    // The compatibility script refuses a package that does not compile the double's conformance file.
    assert.match(
      file('test/conformance.ts'),
      /export \* from '@r5n\/test-react-native\/conformance'/,
    );
    const smoke = file('src/__tests__/package-badge.test.tsx');
    assert.match(smoke, /from 'bun:test'/);
    assert.match(smoke, /from '@r5n\/test-react-native\/testing-library'/);
    const devDependencies = manifestOf(rendered).devDependencies as Record<string, string>;
    assert.equal(devDependencies['@r5n/test-react-native'], 'workspace:*');
    assert.equal(devDependencies['@types/bun'] !== undefined, true);
    assert.deepEqual(JSON.parse(file('tsconfig.json')).compilerOptions.types, ['bun']);
  });

  it('gives the react-native source condition the package name', () => {
    const exportsMap = manifestOf(render(inputFor('react-native'))).exports as Record<
      string,
      Record<string, unknown>
    >;
    assert.equal(exportsMap['.']?.['gadgets-react-native-source'], './src/index.ts');
  });

  it('rejects a template with a token it does not know', () => {
    assert.throws(
      () =>
        renderPackage(
          inputFor('headless'),
          FACTS,
          [{ path: 'README.md', content: '# {{nme}}' }],
          readTemplate(TEMPLATES, 'product-docs'),
        ),
      (error: unknown) =>
        isScriptError(error) && error._tag === 'TemplateInvalid' && error.message.includes('nme'),
    );
  });

  for (const text of ['TODO', 'FIXME', 'CHANGEME', '<name>']) {
    it(`rejects output that still carries ${text}`, () => {
      assert.throws(
        () =>
          renderPackage(
            inputFor('headless'),
            FACTS,
            [{ path: 'README.md', content: `# {{name}}\n\n${text}: write this` }],
            readTemplate(TEMPLATES, 'product-docs'),
          ),
        (error: unknown) =>
          isScriptError(error) && error._tag === 'TemplateInvalid' && error.message.includes(text),
      );
    });
  }
});

describe('planGeneration and applyPlan (in a scratch repository)', () => {
  const scratch = (): string => {
    const root = mkdtempSync(join(tmpdir(), 'r5n-generator-test-'));
    cpSync(TEMPLATES, join(root, 'templates'), { recursive: true });
    mkdirSync(join(root, 'packages'));
    mkdirSync(join(root, 'docs'));
    mkdirSync(join(root, '.sisyphus/stones'), { recursive: true });
    return root;
  };
  const withScratch = (test: (root: string) => void): void => {
    const root = scratch();
    try {
      test(root);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  };

  it('writes the package, the docs stub and the stone', () => {
    withScratch((root) => {
      const plan = planGeneration(inputFor('react'), root, FACTS);
      applyPlan(plan, root);
      assert.ok(existsSync(join(root, 'packages/gadgets-react/package.json')));
      assert.ok(existsSync(join(root, 'packages/gadgets-react/src/index.ts')));
      assert.ok(existsSync(join(root, 'docs/gadgets/README.md')));
      const stone = JSON.parse(
        readFileSync(join(root, '.sisyphus/stones/gadgets-react-initial-release.json'), 'utf8'),
      ) as { id: string; message: string; minor: string[] };
      assert.equal(stone.id, 'gadgets-react-initial-release');
      assert.match(stone.message, /^First release: \S/);
      assert.deepEqual(stone.minor, ['@acme/gadgets-react']);
    });
  });

  it('refuses a stone that exists already, before writing anything', () => {
    withScratch((root) => {
      writeFileSync(join(root, '.sisyphus/stones/gadgets-react-initial-release.json'), 'mine\n');
      rejectsWith(() => planGeneration(inputFor('react'), root, FACTS), /stone exists already/);
      assert.equal(existsSync(join(root, 'packages/gadgets-react')), false);
    });
  });

  it('refuses to overwrite a package folder, and a package name that exists', () => {
    withScratch((root) => {
      applyPlan(planGeneration(inputFor('react'), root, FACTS), root);
      const before = readFileSync(join(root, 'packages/gadgets-react/package.json'), 'utf8');
      rejectsWith(() => planGeneration(inputFor('react'), root, FACTS), /exists already/);
      rejectsWith(
        () =>
          planGeneration({ ...inputFor('react'), name: 'existing', product: 'other' }, root, FACTS),
        /has this name/,
      );
      assert.equal(readFileSync(join(root, 'packages/gadgets-react/package.json'), 'utf8'), before);
    });
  });

  it('leaves the docs of an existing product alone', () => {
    withScratch((root) => {
      mkdirSync(join(root, 'docs/gadgets'));
      writeFileSync(join(root, 'docs/gadgets/README.md'), 'Hand-written docs\n');
      const plan = planGeneration(inputFor('headless'), root, FACTS);
      assert.equal(plan.docsExist, true);
      applyPlan(plan, root);
      assert.equal(
        readFileSync(join(root, 'docs/gadgets/README.md'), 'utf8'),
        'Hand-written docs\n',
      );
      assert.ok(manualSteps(plan).some((step) => step.includes('docs/gadgets/README.md')));
    });
  });

  it('removes what it wrote when a file already exists, and keeps the other file', () => {
    withScratch((root) => {
      const plan = planGeneration(inputFor('react'), root, FACTS);
      mkdirSync(join(root, 'packages/gadgets-react/src'), { recursive: true });
      writeFileSync(join(root, 'packages/gadgets-react/src/index.ts'), 'someone else\n');
      assert.throws(
        () => applyPlan(plan, root),
        (error: unknown) => isScriptError(error) && error._tag === 'CommandFailed',
      );
      assert.equal(
        readFileSync(join(root, 'packages/gadgets-react/src/index.ts'), 'utf8'),
        'someone else\n',
      );
      assert.equal(existsSync(join(root, 'packages/gadgets-react/package.json')), false);
      assert.equal(existsSync(join(root, 'docs/gadgets')), false);
      assert.equal(
        existsSync(join(root, '.sisyphus/stones/gadgets-react-initial-release.json')),
        false,
      );
    });
  });

  it('removes the stone and everything else when the stone is the file that clashes', () => {
    withScratch((root) => {
      const plan = planGeneration(inputFor('react'), root, FACTS);
      writeFileSync(join(root, '.sisyphus/stones/gadgets-react-initial-release.json'), 'mine\n');
      assert.throws(() => applyPlan(plan, root));
      assert.equal(
        readFileSync(join(root, '.sisyphus/stones/gadgets-react-initial-release.json'), 'utf8'),
        'mine\n',
      );
      assert.equal(existsSync(join(root, 'packages/gadgets-react')), false);
      assert.equal(existsSync(join(root, 'docs/gadgets')), false);
    });
  });

  it("removes the folders it created, and keeps the one that holds someone else's file", () => {
    withScratch((root) => {
      const plan = planGeneration(inputFor('react-native'), root, FACTS);
      mkdirSync(join(root, 'packages/gadgets-react-native/src'), { recursive: true });
      writeFileSync(join(root, 'packages/gadgets-react-native/src/index.ts'), 'someone else\n');
      assert.throws(() => applyPlan(plan, root));
      const left = (path: string): boolean => existsSync(join(root, path));
      assert.equal(left('packages/gadgets-react-native/src/__tests__'), false);
      assert.equal(left('packages/gadgets-react-native/package.json'), false);
      assert.equal(left('packages/gadgets-react-native/src/index.ts'), true);
    });
  });

  it('lists the manual steps without placeholder text', () => {
    withScratch((root) => {
      const steps = manualSteps(planGeneration(inputFor('react-native'), root, FACTS));
      const text = steps.join('\n');
      for (const topic of ['bun install', 'CODEOWNERS', 'npm', 'trusted publishing', 'r5n.size']) {
        assert.ok(text.includes(topic), `mentions ${topic}`);
      }
      assert.doesNotMatch(text, /bun run stone/, 'the generator writes the stone itself');
      assert.doesNotMatch(text, /\{\{|TODO|<name>|CHANGEME/);
    });
  });
});

describe('new-package command', () => {
  const run = (...args: readonly string[]): { status: number | null; output: string } => {
    const result = spawnSync(process.execPath, [join(repoRoot, 'tools/new-package.ts'), ...args], {
      encoding: 'utf8',
    });
    return { status: result.status, output: `${result.stdout}${result.stderr}` };
  };

  it('explains the flags it needs', () => {
    const { status, output } = run('--kind', 'react');
    assert.equal(status, 1);
    assert.match(output, /--product, --name required/);
  });

  it('reports an unknown flag as a usage error, without a stack trace', () => {
    const { status, output } = run('--bogus');
    assert.equal(status, 1);
    assert.match(output, /Unknown option '--bogus'/);
    assert.match(output, /Usage: bun run new-package/);
    assert.doesNotMatch(output, /TypeError|\n\s+at /);
  });

  it('rejects an unknown kind', () => {
    const { status, output } = run('--product', 'gadgets', '--kind', 'vue', '--name', 'gadgets');
    assert.equal(status, 1);
    assert.match(output, /--kind must be one of headless, react, react-native/);
  });

  it('changes nothing in a dry run', () => {
    const { status, output } = run(
      '--product',
      'dryrunproduct',
      '--kind',
      'headless',
      '--name',
      'dryrun-product-core',
      '--dry-run',
    );
    assert.equal(status, 0, output);
    assert.match(output, /Would create packages\/dryrunproduct-core/);
    assert.match(output, /Dry run: nothing was written/);
    assert.equal(existsSync(join(repoRoot, 'packages/dryrunproduct-core')), false);
    assert.equal(existsSync(join(repoRoot, 'docs/dryrunproduct')), false);
  });
});

describe('readNewPackageArgs', () => {
  const full = ['--product', 'gadgets', '--kind', 'react', '--name', 'gadgets-react'];

  it('reads the flags, with or without the separator that `bun run` may pass on', () => {
    for (const argv of [full, ['--', ...full]]) {
      assert.deepEqual(readNewPackageArgs([...argv, '--scope', '@acme', '--dry-run']), {
        input: {
          product: 'gadgets',
          kind: 'react',
          name: 'gadgets-react',
          scope: '@acme',
          description: undefined,
        },
        dryRun: true,
      });
    }
  });

  it('turns an unknown flag, a missing value and a flag-like value into a usage error with the usage', () => {
    for (const argv of [['--bogus'], ['--product'], [...full.slice(0, 5), '--name', '-x']]) {
      assert.throws(
        () => readNewPackageArgs(argv),
        (error: unknown) =>
          isScriptError(error) &&
          error._tag === 'UsageError' &&
          error.message.includes(NEW_PACKAGE_USAGE),
        argv.join(' '),
      );
    }
  });

  it('names the flags that are missing, and the kinds that exist', () => {
    rejectsWith(() => readNewPackageArgs(['--kind', 'react']), /--product, --name required/);
    rejectsWith(
      () => readNewPackageArgs(['--product', 'g', '--kind', 'vue', '--name', 'x']),
      /--kind must be one of/,
    );
  });
});

describe('templates/README.md', () => {
  const readme = readFileSync(join(TEMPLATES, 'README.md'), 'utf8');
  const tokensUsed = (): readonly string[] => {
    const names = new Set<string>();
    for (const folder of ['headless', 'react', 'react-native', 'product-docs']) {
      for (const file of readTemplate(TEMPLATES, folder)) {
        for (const match of file.content.matchAll(/\{\{(\w+)\}\}/g)) {
          names.add(match[1] ?? '');
        }
      }
    }
    return [...names].sort();
  };

  it('documents every token that a template uses', () => {
    const tokens = tokensUsed();
    assert.ok(tokens.includes('reactNativeReactPeer'), 'the scan reads the templates');
    for (const token of tokens) {
      assert.ok(readme.includes(`\`{{${token}}}\``), `templates/README.md documents {{${token}}}`);
    }
  });

  it('names the scripts every generated package has', () => {
    for (const script of ['build', 'check', 'test', 'test:coverage']) {
      assert.ok(readme.includes(`\`${script}\``), `${script} is described`);
    }
  });
});
