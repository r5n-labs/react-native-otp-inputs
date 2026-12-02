import { describe, expect, it } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { PackageBadge } from './index';

describe('PackageBadge', () => {
  it('renders the package name', () => {
    expect(renderToStaticMarkup(<PackageBadge />)).toBe(
      '<span data-package="{{name}}">{{name}}</span>',
    );
  });
});
