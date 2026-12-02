/**
 * Preload of `bun test` that belongs to this package (`bunfig.toml`), listed after the shared one
 * (`@r5n/test-react-native/preload`, which provides the `react-native` double).
 */

import { mock } from 'bun:test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

// Inside the monorepo the tests run against core's sources, so a stale `packages/otp-core/dist`
// is never tested silently (C:S4-7). Outside it (the compatibility fixtures) core is installed from
// its tarball and resolved normally.
const coreSource = join(import.meta.dir, '../../otp-core/src/index.ts');
if (existsSync(coreSource)) mock.module('@r5n/otp-core', () => import(coreSource));
