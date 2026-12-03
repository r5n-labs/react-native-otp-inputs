// Registers happy-dom as the global DOM for every test file (`bunfig.toml`, `[test]` preload).
import { GlobalRegistrator } from '@happy-dom/global-registrator';

GlobalRegistrator.register();
