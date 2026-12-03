// Registers happy-dom as the global DOM for every test file (`bunfig.toml`, `[test]` preload).
// Tests that must see a server environment opt out with `GlobalRegistrator.unregister()`.
import { GlobalRegistrator } from '@happy-dom/global-registrator';

GlobalRegistrator.register();
