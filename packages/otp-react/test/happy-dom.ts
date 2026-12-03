// Registers happy-dom as the global DOM for every test file (`bunfig.toml`, `[test]` preload).
// Server rendering is checked in a child process without it (`src/ssr.test.tsx`).
import { GlobalRegistrator } from '@happy-dom/global-registrator';

GlobalRegistrator.register();
