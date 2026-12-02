/**
 * Package generator: renders `templates/<kind>/` into `packages/<product>-<role>/`, plus the
 * product's docs stub (`templates/product-docs/`), the changeset of the first release
 * (`templates/changeset/`) and a size-limit entry. Rendering is pure; reading the repository and
 * writing the result are separate steps so each can be tested.
 */
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { builtinModules } from 'node:module';
import { dirname, join, posix } from 'node:path';
import { scriptError } from './errors.ts';
import { KINDS, type PackageKind } from './r5n.ts';
import {
  baseBranch,
  githubRepository,
  listWorkspacePackages,
  repoRoot,
  rootManifest,
} from './workspace.ts';

const PRODUCT = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const NPM_NAME = /^[a-z0-9-~][a-z0-9-._~]*$/;
const NPM_SCOPE = /^@[a-z0-9-~][a-z0-9-._~]*$/;
const TOKEN = /\{\{(\w+)\}\}/g;
/** Text that must never reach generated files. */
const LEFTOVER = /\{\{\w+\}\}|TODO|FIXME|CHANGEME|<name>/;

/** The folder suffix of each kind: `packages/<product>-<role>`. */
const ROLES: Readonly<Record<PackageKind, string>> = {
  headless: 'core',
  react: 'react',
  'react-native': 'react-native',
};

export interface NewPackageInput {
  readonly product: string;
  readonly kind: PackageKind;
  /** The npm name without scope, or a full `@scope/name`. */
  readonly name: string;
  readonly scope?: string | undefined;
  readonly description?: string | undefined;
}

/** What is known about the repository the package is generated into. */
export interface RepoFacts {
  /** `owner/name`. */
  readonly repository: string;
  readonly baseBranch: string;
  readonly license: string;
  /** Text of the root licence file, copied to the package as `LICENSE`. */
  readonly licenceText: string;
  /** `author` and `contributors` of the first public package that has them. */
  readonly people: { readonly author?: unknown; readonly contributors?: unknown };
  /** npm names of the workspace packages, to refuse a duplicate. */
  readonly existingNames: ReadonlySet<string>;
  /** devDependency ranges the workspace uses, so a new package pins the same React and tooling. */
  readonly devDependencies: ReadonlyMap<string, string>;
}

export interface TemplateFile {
  /** Posix path relative to the template folder. */
  readonly path: string;
  readonly content: string;
}

export interface GeneratedFile {
  /** Posix path relative to the repository root. */
  readonly path: string;
  readonly content: string;
}

export interface SizeLimitEntry {
  readonly source: string;
  /** Names the entry needs from the top of `.size-limit.mjs`. */
  readonly needs: readonly string[];
}

export interface RenderedPackage {
  readonly name: string;
  readonly kind: PackageKind;
  readonly product: string;
  readonly folder: string;
  readonly directory: string;
  readonly files: readonly GeneratedFile[];
  /** `docs/<product>/README.md`: written only when the product has no docs folder yet. */
  readonly docs: GeneratedFile;
  /** `.changeset/<folder>-initial-release.md`: the package starts at 0.0.0, this releases it. */
  readonly changeset: GeneratedFile;
  readonly sizeLimit: SizeLimitEntry;
}

const usage = (
  operation: string,
  input: Readonly<Record<string, unknown>>,
  failure: string,
): Error => scriptError('UsageError', operation, input, failure);

const capitalise = (text: string): string => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

const productTitle = (product: string): string => capitalise(product.replaceAll('-', ' '));

const defaultDescription = (kind: PackageKind, product: string): string => {
  const title = productTitle(product);
  switch (kind) {
    case 'headless':
      return `Framework-agnostic ${product} logic with no dependencies.`;
    case 'react':
      return `${title} building blocks for React.`;
    case 'react-native':
      return `${title} building blocks for React Native.`;
    default: {
      const unreachable: never = kind;
      throw new Error(`Unhandled package kind ${String(unreachable)}`);
    }
  }
};

/** Names npm refuses for a new package although they match the character rules. */
const RESERVED_NAMES: ReadonlySet<string> = new Set(['node_modules', 'favicon.ico']);

/**
 * Why npm would refuse `name` for a new package, or `undefined` (the rules of
 * `validate-npm-package-name` for new packages, which the generator applies without the dependency):
 * at most 214 characters, lower case, no leading `.` or `_`, URL-safe characters and none of
 * `~'!()*`, not `node_modules` or `favicon.ico`, and an unscoped name is not a Node.js core module.
 */
export const npmNameProblem = (name: string): string | undefined => {
  const scoped = /^@([^/]+)\/([^/]+)$/.exec(name);
  const bare = scoped?.[2] ?? name;
  if (name.length > 214) {
    return 'npm package names are limited to 214 characters';
  }
  if (name !== name.toLowerCase()) {
    return 'new npm package names cannot contain capital letters';
  }
  if (/^[._]/.test(bare)) {
    return 'an npm package name cannot start with "." or "_"';
  }
  if (
    [scoped?.[1], bare].some((part) => part !== undefined && encodeURIComponent(part) !== part) ||
    /[~'!()*]/.test(bare)
  ) {
    return "an npm package name can only contain URL-friendly characters and none of ~'!()*";
  }
  if (RESERVED_NAMES.has(name) || RESERVED_NAMES.has(bare)) {
    return `"${bare}" is a name npm reserves`;
  }
  if (scoped === null && builtinModules.includes(name)) {
    return `"${name}" is the name of a Node.js core module`;
  }
  return undefined;
};

/** Validates the flags and returns the full npm name. */
export const resolveNames = (
  input: NewPackageInput,
): { readonly fullName: string; readonly unscopedName: string; readonly folder: string } => {
  const operation = 'validate package options';
  if (!PRODUCT.test(input.product)) {
    throw usage(operation, { product: input.product }, '--product must be lower-case kebab-case');
  }
  if (!(KINDS as readonly string[]).includes(input.kind)) {
    throw usage(operation, { kind: input.kind }, `--kind must be one of ${KINDS.join(', ')}`);
  }
  const parts = input.name.split('/');
  const scoped = input.name.startsWith('@');
  if (parts.length !== (scoped ? 2 : 1)) {
    throw usage(
      operation,
      { name: input.name },
      '--name must be "name" or "@scope/name": a name has at most one "/"',
    );
  }
  const [inlineScope, inlineName] = scoped ? parts : [undefined, input.name];
  const scope = input.scope ?? inlineScope;
  if (inlineScope !== undefined && input.scope !== undefined && input.scope !== inlineScope) {
    throw usage(
      operation,
      { name: input.name, scope: input.scope },
      '--scope contradicts the scope in --name',
    );
  }
  if (inlineName === undefined || !NPM_NAME.test(inlineName)) {
    throw usage(operation, { name: input.name }, '--name is not a valid npm package name');
  }
  if (scope !== undefined && !NPM_SCOPE.test(scope)) {
    throw usage(operation, { scope }, '--scope must look like @r5n');
  }
  const fullName = scope === undefined ? inlineName : `${scope}/${inlineName}`;
  const nameProblem = npmNameProblem(fullName);
  if (nameProblem !== undefined) {
    throw usage(operation, { name: fullName }, `--name: ${nameProblem}`);
  }
  const description = input.description;
  if (description !== undefined) {
    if (/[\r\n]|\*\//.test(description) || description.length > 200) {
      throw usage(
        operation,
        { length: description.length },
        '--description must be one line of at most 200 characters, without "*/"',
      );
    }
    const placeholder = LEFTOVER.exec(description);
    if (placeholder !== null) {
      throw usage(
        operation,
        { text: placeholder[0] },
        '--description must not contain placeholder text ({{token}}, TODO, FIXME, CHANGEME or <name>): it ends up in the README and the package.json',
      );
    }
  }
  return {
    fullName,
    unscopedName: inlineName,
    folder: `${input.product}-${ROLES[input.kind]}`,
  };
};

const jsonEscape = (value: string): string => JSON.stringify(value).slice(1, -1);

const fillTokens = (
  file: string,
  content: string,
  values: Readonly<Record<string, string>>,
): string =>
  content.replace(TOKEN, (_, token: string) => {
    const value = values[token];
    if (value === undefined) {
      throw scriptError(
        'TemplateInvalid',
        'fill template',
        { file, token },
        `unknown token (known: ${Object.keys(values).join(', ')})`,
      );
    }
    return file.endsWith('.json') ? jsonEscape(value) : value;
  });

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Adds the licence and people after `repository`, and pins devDependencies to the workspace's. */
const finishManifest = (file: string, json: string, facts: RepoFacts): string => {
  const parsed: unknown = JSON.parse(json);
  if (!isRecord(parsed)) {
    throw scriptError('TemplateInvalid', 'render package.json', { file }, 'not a JSON object');
  }
  const people = Object.fromEntries(
    Object.entries({
      license: facts.license,
      author: facts.people.author,
      contributors: facts.people.contributors,
    }).filter(([, value]) => value !== undefined),
  );
  const devDependencies = isRecord(parsed.devDependencies)
    ? Object.fromEntries(
        Object.entries(parsed.devDependencies).map(([name, range]) => [
          name,
          facts.devDependencies.get(name) ?? range,
        ]),
      )
    : undefined;
  const entries = Object.entries({
    ...parsed,
    ...(devDependencies === undefined ? {} : { devDependencies }),
  }).flatMap(([key, value]): readonly (readonly [string, unknown])[] =>
    key === 'repository' ? [[key, value], ...Object.entries(people)] : [[key, value]],
  );
  return `${JSON.stringify(Object.fromEntries(entries), null, 2)}\n`;
};

const sizeLimitEntry = (kind: PackageKind, name: string, folder: string): SizeLimitEntry => {
  const head = `  {\n    name: '${name}',\n    path: 'packages/${folder}/`;
  const limit = "    gzip: true,\n    limit: '1 kB',\n  },\n";
  switch (kind) {
    case 'headless':
      return { source: `${head}dist/index.js',\n${limit}`, needs: [] };
    case 'react':
      return {
        source: `${head}dist/index.js',\n    ignore: WEB_PEERS,\n${limit}`,
        needs: ['WEB_PEERS'],
      };
    case 'react-native':
      return {
        source: `${head}lib/module/index.js',\n    ignore: RN_PEERS,\n    modifyRolldownConfig: production,\n${limit}`,
        needs: ['RN_PEERS', 'production'],
      };
    default: {
      const unreachable: never = kind;
      throw new Error(`Unhandled package kind ${String(unreachable)}`);
    }
  }
};

/** Renders the package from its template. Pure: throws when a token is unknown or text is left over. */
export const renderPackage = (
  input: NewPackageInput,
  facts: RepoFacts,
  template: readonly TemplateFile[],
  docsTemplate: readonly TemplateFile[],
  changesetTemplate: readonly TemplateFile[],
): RenderedPackage => {
  const { fullName, unscopedName, folder } = resolveNames(input);
  const values: Readonly<Record<string, string>> = {
    name: fullName,
    unscopedName,
    folder,
    product: input.product,
    productTitle: productTitle(input.product),
    description: input.description ?? defaultDescription(input.kind, input.product),
    repositoryPath: facts.repository,
    baseBranch: facts.baseBranch,
  };
  const directory = `packages/${folder}`;
  const render = (root: string, file: TemplateFile): GeneratedFile => {
    const path = posix.join(root, file.path);
    const filled = fillTokens(path, file.content, values);
    return {
      path,
      content: file.path === 'package.json' ? finishManifest(path, filled, facts) : filled,
    };
  };
  const files = [
    ...template.map((file) => render(directory, file)),
    { path: `${directory}/LICENSE`, content: facts.licenceText },
  ];
  const [docs] = docsTemplate.map((file) => render(`docs/${input.product}`, file));
  if (docs === undefined) {
    throw scriptError('TemplateInvalid', 'render docs', {}, 'templates/product-docs has no files');
  }
  const [changeset] = changesetTemplate.map((file) =>
    render('.changeset', { ...file, path: `${folder}-${file.path}` }),
  );
  if (changeset === undefined) {
    throw scriptError(
      'TemplateInvalid',
      'render changeset',
      {},
      'templates/changeset has no files',
    );
  }
  for (const { path, content } of [...files, docs, changeset]) {
    const leftover = LEFTOVER.exec(content);
    if (leftover !== null) {
      throw scriptError(
        'TemplateInvalid',
        'check generated files',
        { file: path, text: leftover[0] },
        'unreplaced token or placeholder text in the output',
      );
    }
  }
  return {
    name: fullName,
    kind: input.kind,
    product: input.product,
    folder,
    directory,
    files,
    docs,
    changeset,
    sizeLimit: sizeLimitEntry(input.kind, fullName, folder),
  };
};

/**
 * Returns `.size-limit.mjs` with the entry appended to its default export, or `undefined` when the
 * file does not have the expected shape (an array ending the file, the helpers the entry uses, no
 * entry of that name yet): the caller then prints the entry instead.
 */
export const appendSizeLimitEntry = (
  source: string,
  entry: SizeLimitEntry,
  name: string,
): string | undefined => {
  const hasHelpers = entry.needs.every((helper) =>
    new RegExp(`\\bconst ${helper}\\b`).test(source),
  );
  const closing = source.lastIndexOf('\n];');
  const shapeOk =
    /\nexport default \[\n/.test(source) &&
    closing !== -1 &&
    source.slice(closing).trim() === '];' &&
    !source.includes(`name: '${name}'`);
  return hasHelpers && shapeOk
    ? `${source.slice(0, closing + 1)}${entry.source}${source.slice(closing + 1)}`
    : undefined;
};

const walk = (root: string, folder = ''): readonly string[] =>
  readdirSync(join(root, folder), { withFileTypes: true })
    .flatMap((entry) =>
      entry.isDirectory()
        ? walk(root, posix.join(folder, entry.name))
        : [posix.join(folder, entry.name)],
    )
    .sort();

/** Reads every file of a template folder. */
export const readTemplate = (templatesDir: string, name: string): readonly TemplateFile[] => {
  const root = join(templatesDir, name);
  if (!existsSync(root)) {
    throw scriptError('TemplateInvalid', 'read template', { template: root }, 'folder not found');
  }
  return walk(root).map((path) => ({ path, content: readFileSync(join(root, path), 'utf8') }));
};

/** Collects what the templates need from this repository. */
export const readRepoFacts = (): RepoFacts => {
  const manifest = rootManifest();
  const licenceFile = ['LICENCE', 'LICENSE', 'LICENSE.md'].find((file) =>
    existsSync(join(repoRoot, file)),
  );
  if (licenceFile === undefined || typeof manifest.license !== 'string') {
    throw scriptError(
      'WorkspaceInvalid',
      'read repository facts',
      { root: repoRoot },
      'the root needs a LICENCE (or LICENSE) file and a "license" field in package.json',
    );
  }
  const packages = listWorkspacePackages();
  const withPeople = packages.find((pkg) => !pkg.isPrivate && pkg.manifest.author !== undefined);
  const devDependencies = new Map<string, string>();
  for (const source of [...packages.map((pkg) => pkg.manifest), manifest]) {
    for (const [name, range] of Object.entries(source.devDependencies ?? {})) {
      if (!devDependencies.has(name) && !range.startsWith('workspace:')) {
        devDependencies.set(name, range);
      }
    }
  }
  return {
    repository: githubRepository(),
    baseBranch: baseBranch(),
    license: manifest.license,
    licenceText: readFileSync(join(repoRoot, licenceFile), 'utf8'),
    people: {
      author: withPeople?.manifest.author,
      contributors: withPeople?.manifest.contributors,
    },
    existingNames: new Set(packages.map((pkg) => pkg.name)),
    devDependencies,
  };
};

export interface GenerationPlan {
  readonly rendered: RenderedPackage;
  /** Whether `docs/<product>/` exists already: then its README is left alone. */
  readonly docsExist: boolean;
  /** The new `.size-limit.mjs`, or `undefined` when the entry has to be added by hand. */
  readonly sizeLimitSource: string | undefined;
}

/** Reads the repository and templates and decides what would be written. Writes nothing. */
export const planGeneration = (
  input: NewPackageInput,
  root: string = repoRoot,
  facts: RepoFacts = readRepoFacts(),
): GenerationPlan => {
  const templatesDir = join(root, 'templates');
  const rendered = renderPackage(
    input,
    facts,
    readTemplate(templatesDir, input.kind),
    readTemplate(templatesDir, 'product-docs'),
    readTemplate(templatesDir, 'changeset'),
  );
  if (facts.existingNames.has(rendered.name)) {
    throw usage('generate package', { name: rendered.name }, 'a workspace package has this name');
  }
  if (existsSync(join(root, rendered.directory))) {
    throw usage(
      'generate package',
      { directory: rendered.directory },
      'the folder exists already; nothing is ever overwritten (move or delete it first)',
    );
  }
  if (existsSync(join(root, rendered.changeset.path))) {
    throw usage(
      'generate package',
      { changeset: rendered.changeset.path },
      'the changeset exists already; nothing is ever overwritten (move or delete it first)',
    );
  }
  const sizeLimitPath = join(root, '.size-limit.mjs');
  return {
    rendered,
    docsExist: existsSync(join(root, 'docs', input.product)),
    sizeLimitSource: existsSync(sizeLimitPath)
      ? appendSizeLimitEntry(readFileSync(sizeLimitPath, 'utf8'), rendered.sizeLimit, rendered.name)
      : undefined,
  };
};

/** Removes `directory` and its sub-folders when they hold no files; anything else stays. */
const pruneEmpty = (directory: string): void => {
  if (!existsSync(directory)) {
    return;
  }
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      pruneEmpty(join(directory, entry.name));
    }
  }
  if (readdirSync(directory).length === 0) {
    rmdirSync(directory);
  }
};

/** Writes the plan. On a failure it removes exactly the files it wrote and rethrows. */
export const applyPlan = (plan: GenerationPlan, root: string = repoRoot): void => {
  const { rendered } = plan;
  const written: string[] = [];
  try {
    const files = plan.docsExist ? rendered.files : [...rendered.files, rendered.docs];
    for (const file of [...files, rendered.changeset]) {
      const path = join(root, file.path);
      mkdirSync(dirname(path), { recursive: true });
      // `wx` fails when the file exists: a generated file never replaces another.
      writeFileSync(path, file.content, { flag: 'wx' });
      written.push(path);
    }
  } catch (error) {
    for (const path of written) {
      rmSync(path, { force: true });
    }
    pruneEmpty(join(root, rendered.directory));
    if (!plan.docsExist) {
      pruneEmpty(join(root, 'docs', rendered.product));
    }
    throw scriptError(
      'CommandFailed',
      'write package files',
      { directory: rendered.directory },
      'could not write the files (what was written has been removed)',
      error,
    );
  }
  if (plan.sizeLimitSource !== undefined) {
    writeFileSync(join(root, '.size-limit.mjs'), plan.sizeLimitSource);
  }
};

/** What the generator cannot do, in the order to do it. */
export const manualSteps = (plan: GenerationPlan): readonly string[] => {
  const { rendered } = plan;
  return [
    'Run `bun install`: it links the new workspace package and adds its dependencies to bun.lock (commit the lockfile).',
    `Add dependencies on other workspace packages as "workspace:^" in ${rendered.directory}/package.json, then run \`bun install\` again.`,
    `Add ${rendered.directory}/package.json to .github/CODEOWNERS (when the repository has one) so that release-relevant changes need review.`,
    `Make sure the name ${rendered.name} is available on npm and, for a scoped name, that you own the scope (an npm organisation).`,
    `After the first publish, configure npm trusted publishing for ${rendered.name} (workflow release.yml, environment npm); .github/RELEASING.md has the steps.`,
    'Add the package to the "Package" dropdown of .github/ISSUE_TEMPLATE/bug_report.yml and feature_request.yml.',
    plan.docsExist
      ? `Add ${rendered.name} to docs/${rendered.product}/README.md (the product's docs folder existed, so it was left untouched).`
      : `Link docs/${rendered.product}/ from docs/README.md and write the documentation there.`,
    ...(plan.sizeLimitSource === undefined
      ? ['Add the size-limit entry printed above to .size-limit.mjs.']
      : [
          `Tighten the size limit of ${rendered.name} in .size-limit.mjs once the package has real code (it starts at 1 kB).`,
        ]),
    'Run `bun run verify`.',
  ];
};
