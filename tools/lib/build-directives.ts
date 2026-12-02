/**
 * Directive prologues (`'use client'`, `'use strict'`) of a module. A bundler writes the directive of
 * an entry module wherever the module lands in the bundle, but Next.js and other React Server
 * Components bundlers only honour it as the first statement of a file. The build therefore reads the
 * directives of every entry, blanks them in the source it hands to the bundler, and writes them at the
 * top of the output (`banner`).
 */

interface Directive {
  /** The text between the quotes: `use client`. */
  readonly text: string;
  /** Offsets of the statement in the source: the quote through the semicolon, if there is one. */
  readonly start: number;
  readonly end: number;
}

const isQuote = (char: string): boolean => char === '"' || char === "'";

/** Skips whitespace and comments, stopping at the first character of code. */
const skipTrivia = (source: string, from: number): number => {
  let index = from;
  while (index < source.length) {
    const char = source.charAt(index);
    const next = source.charAt(index + 1);
    if (/\s/.test(char)) {
      index += 1;
    } else if (char === '/' && next === '/') {
      const end = source.indexOf('\n', index);
      index = end === -1 ? source.length : end;
    } else if (char === '/' && next === '*') {
      const end = source.indexOf('*/', index + 2);
      index = end === -1 ? source.length : end + 2;
    } else if (char === '#' && next === '!' && index === 0) {
      const end = source.indexOf('\n');
      index = end === -1 ? source.length : end;
    } else {
      break;
    }
  }
  return index;
};

const directives = (source: string): readonly Directive[] => {
  const found: Directive[] = [];
  let index = skipTrivia(source, 0);
  while (isQuote(source.charAt(index))) {
    const quote = source.charAt(index);
    const close = source.indexOf(quote, index + 1);
    const newline = source.indexOf('\n', index + 1);
    if (close === -1 || (newline !== -1 && newline < close)) {
      break;
    }
    let end = close + 1;
    // The statement must end here: `'a' + b;` is an expression, not a directive.
    while (source.charAt(end) === ' ' || source.charAt(end) === '\t') {
      end += 1;
    }
    const terminator = source.charAt(end);
    if (terminator === ';') {
      end += 1;
    } else if (
      terminator !== '\n' &&
      terminator !== '\r' &&
      terminator !== '' &&
      terminator !== '}'
    ) {
      break;
    }
    found.push({ text: source.slice(index + 1, close), start: index, end });
    index = skipTrivia(source, end);
  }
  return found;
};

/** The directives at the top of a module, in order, without duplicates: `['use client']`. */
export const leadingDirectives = (source: string): readonly string[] => [
  ...new Set(directives(source).map((directive) => directive.text)),
];

/** The source with its directives replaced by spaces, so every other offset and line stays put. */
export const blankDirectives = (source: string): string => {
  let result = source;
  for (const { start, end } of directives(source)) {
    result =
      result.slice(0, start) +
      result.slice(start, end).replace(/[^\n\r]/g, ' ') +
      result.slice(end);
  }
  return result;
};

/** The banner that writes `texts` as directives: `"use client";\n`. Empty for no directives. */
export const directiveBanner = (texts: readonly string[]): string =>
  texts.map((text) => `${JSON.stringify(text)};\n`).join('');
