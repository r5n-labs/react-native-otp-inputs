import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { blankDirectives, directiveBanner, leadingDirectives } from './build-directives.ts';

describe('leadingDirectives', () => {
  it('reads a directive with either quote and with or without a semicolon', () => {
    assert.deepEqual(leadingDirectives("'use client';\nexport const a = 1;"), ['use client']);
    assert.deepEqual(leadingDirectives('"use client"\nexport const a = 1;'), ['use client']);
  });

  it('reads several directives in order and drops duplicates', () => {
    assert.deepEqual(
      leadingDirectives("'use client';\n'use strict';\n'use client';\nconst a = 1;"),
      ['use client', 'use strict'],
    );
  });

  it('skips comments and a shebang before the directive', () => {
    assert.deepEqual(
      leadingDirectives("#!/usr/bin/env bun\n// header\n/* block */\n'use client';\nexport {};"),
      ['use client'],
    );
  });

  it('ignores a string that is not at the top, or that is part of an expression', () => {
    assert.deepEqual(leadingDirectives("import x from 'y';\n'use client';"), []);
    assert.deepEqual(leadingDirectives("'use client' + suffix;\n"), []);
    assert.deepEqual(leadingDirectives("const a = 'use client';"), []);
    assert.deepEqual(leadingDirectives(''), []);
  });

  it('does not read a string that spans a line break', () => {
    assert.deepEqual(leadingDirectives("'unterminated\n';"), []);
  });
});

describe('blankDirectives', () => {
  it('replaces the directive with spaces and keeps every offset and line', () => {
    const source = "'use client';\n\nexport const a = 1;\n";
    const blanked = blankDirectives(source);
    assert.equal(blanked.length, source.length);
    assert.equal(blanked.split('\n').length, source.split('\n').length);
    assert.equal(blanked.trim(), 'export const a = 1;');
  });

  it('leaves a module without directives alone', () => {
    assert.equal(blankDirectives('export const a = 1;\n'), 'export const a = 1;\n');
  });

  it('blanks every directive of the prologue and nothing after it', () => {
    const source = "'use client';\n'use strict';\nconst note = 'use client';\n";
    assert.equal(
      blankDirectives(source),
      `${' '.repeat(13)}\n${' '.repeat(13)}\nconst note = 'use client';\n`,
    );
  });
});

describe('directiveBanner', () => {
  it('writes double-quoted directive statements, one per line', () => {
    assert.equal(directiveBanner(['use client', 'use strict']), '"use client";\n"use strict";\n');
    assert.equal(directiveBanner([]), '');
  });
});
