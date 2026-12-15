import { registerNeedleInstance } from './instance-guard.js';
import { NEEDLE_MODULE_FORMAT } from './module-format.js';
import { NEEDLE_MODULE_LOCATION } from './module-location.js';
import { NEEDLE_VERSION } from './version.js';

/*
    This module must be the first thing the entry point imports. ES modules (and the CommonJS build's requires) are
    evaluated in import order, so this runs before anything that creates the shared root injector on the global
    (see core/injector.ts). Its own imports are limited to modules that do not touch the global at load time, so a
    second copy of Needle throws here without having changed any shared state.

    Throws a clear error if another, separately installed copy of Needle is already loaded (see docs/multiple-instances.md).
*/
registerNeedleInstance({ version: NEEDLE_VERSION, format: NEEDLE_MODULE_FORMAT, location: NEEDLE_MODULE_LOCATION });
