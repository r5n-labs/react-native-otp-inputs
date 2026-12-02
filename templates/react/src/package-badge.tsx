import type { ReactElement } from 'react';

const packageName = '{{name}}';

/** Renders the name of this package. Replace it with the first real component. */
export const PackageBadge = (): ReactElement => (
  <span data-package={packageName}>{packageName}</span>
);
