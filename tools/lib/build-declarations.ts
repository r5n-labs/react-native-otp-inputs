/**
 * `tsc` writes declarations that import each other as the sources do (`from './chars'`). Node's
 * ESM resolution and TypeScript's `node16`/`nodenext` need the extension of the file that is
 * imported (`./chars.js` for `.d.ts`, `./chars.cjs` for `.d.cts`), so the build rewrites the
 * relative specifiers of every declaration file. Comments and string contents are never touched:
 * only the string right after `from`, `import` or `import(` is a specifier.
 */
import { posix } from 'node:path';
import { scriptError } from './errors.ts';

/** Calls `rewrite` with every specifier of an import, export or `import()` type, in order. */
export const mapSpecifiers = (text: string, rewrite: (specifier: string) => string): string => {
  let output = '';
  let index = 0;
  const copyUntil = (end: number): void => {
    output += text.slice(index, end);
    index = end;
  };
  while (index < text.length) {
    const char = text.charAt(index);
    const next = text.charAt(index + 1);
    if (char === '/' && next === '*') {
      const end = text.indexOf('*/', index + 2);
      copyUntil(end === -1 ? text.length : end + 2);
      continue;
    }
    if (char === '/' && next === '/') {
      const end = text.indexOf('\n', index);
      copyUntil(end === -1 ? text.length : end);
      continue;
    }
    if (char === '`') {
      let end = index + 1;
      while (end < text.length && text.charAt(end) !== '`') {
        end += text.charAt(end) === '\\' ? 2 : 1;
      }
      copyUntil(Math.min(end + 1, text.length));
      continue;
    }
    if (char !== '"' && char !== "'") {
      copyUntil(index + 1);
      continue;
    }
    let end = index + 1;
    while (end < text.length && text.charAt(end) !== char && text.charAt(end) !== '\n') {
      end += text.charAt(end) === '\\' ? 2 : 1;
    }
    const closed = text.charAt(end) === char;
    const literal = text.slice(index + 1, end);
    const before = output.slice(-24);
    const isSpecifier = closed && /(?:\bfrom|\bimport\s*\(?)\s*$/.test(before);
    output += isSpecifier
      ? `${char}${rewrite(literal)}${char}`
      : text.slice(index, end + (closed ? 1 : 0));
    index = Math.min(end + (closed ? 1 : 0), text.length);
  }
  return output;
};

const isRelative = (specifier: string): boolean =>
  specifier === '.' ||
  specifier === '..' ||
  specifier.startsWith('./') ||
  specifier.startsWith('../');

export interface SpecifierContext {
  /** Directory of the file being rewritten, relative to the folder of the declarations. */
  readonly directory: string;
  /** The extension the imported module has once built: `.js`, `.cjs` or `.mjs`. */
  readonly extension: '.js' | '.cjs' | '.mjs';
  /** Whether `<path>.d.ts` exists, `path` relative to the folder of the declarations, without extension. */
  readonly hasDeclaration: (path: string) => boolean;
  /** Names the file in errors. */
  readonly file: string;
}

/** `./chars` to `./chars.js`, `./slots` (a folder) to `./slots/index.js`; other specifiers unchanged. */
export const withExtension = (specifier: string, context: SpecifierContext): string => {
  if (!isRelative(specifier)) {
    return specifier;
  }
  const resolved = posix.normalize(posix.join(context.directory, specifier));
  const known = ['.js', '.cjs', '.mjs'].find((extension) => specifier.endsWith(extension));
  if (known !== undefined) {
    // Already written with an extension: it must still point at a declaration.
    return context.hasDeclaration(resolved.slice(0, -known.length))
      ? specifier
      : fail(specifier, context);
  }
  if (context.hasDeclaration(resolved)) {
    return `${specifier}${context.extension}`;
  }
  if (context.hasDeclaration(posix.join(resolved, 'index'))) {
    return `${specifier.replace(/\/$/, '')}/index${context.extension}`;
  }
  // Data files (`./theme.json`) have no declaration of their own.
  return /\.[a-z]+$/i.test(posix.basename(specifier)) && !/\.[cm]?[jt]sx?$/.test(specifier)
    ? specifier
    : fail(specifier, context);
};

const fail = (specifier: string, context: SpecifierContext): never => {
  throw scriptError(
    'BuildFailed',
    'rewrite declaration imports',
    { file: context.file, specifier },
    'the declaration imports a relative module that has no declaration file; is it excluded from tsconfig.build.json?',
  );
};

/** The declaration text with every relative specifier given the extension of the built module. */
export const rewriteDeclaration = (text: string, context: SpecifierContext): string =>
  mapSpecifiers(text, (specifier) => withExtension(specifier, context));
