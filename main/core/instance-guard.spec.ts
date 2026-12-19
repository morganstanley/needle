import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DI_ROOT_INJECTOR_KEY } from '../constants/constants.js';
import {
    getInstallId,
    multipleInstancesMessage,
    NEEDLE_ALLOW_MULTIPLE_INSTANCES_KEY,
    NEEDLE_INSTANCES_KEY,
    registerNeedleInstance,
} from './instance-guard.js';
import { NEEDLE_LOADED_FORMATS_KEY } from './loaded-formats.js';
import { ILogger, resetLogger, setLogger } from './logger.js';
import { NEEDLE_MODULE_LOCATION } from './module-location.js';
import { NEEDLE_VERSION } from './version.js';

const ESM = 'file:///app/node_modules/@morgan-stanley/needle/dist/main/core/module-location.js';
const CJS = '/app/node_modules/@morgan-stanley/needle/dist/cjs/main/core/module-location.js';
const NESTED = 'file:///app/node_modules/other/node_modules/@morgan-stanley/needle/dist/main/core/module-location.js';

describe('multiple Needle instance guard', () => {
    const host = globalThis as unknown as Record<string | symbol, unknown>;
    let saved: unknown;
    let logger: ILogger;

    beforeEach(() => {
        saved = host[NEEDLE_INSTANCES_KEY];
        delete host[NEEDLE_INSTANCES_KEY];
        delete host[NEEDLE_ALLOW_MULTIPLE_INSTANCES_KEY];
        logger = { warn: vi.fn(), log: vi.fn() };
        setLogger(logger);
    });

    afterEach(() => {
        host[NEEDLE_INSTANCES_KEY] = saved;
        delete host[NEEDLE_ALLOW_MULTIPLE_INSTANCES_KEY];
        resetLogger();
    });

    it('NEEDLE_VERSION matches package.json', () => {
        const pkg = JSON.parse(readFileSync(`${process.cwd()}/package.json`, 'utf8'));
        expect(NEEDLE_VERSION).toBe(pkg.version);
    });

    it('knows where this copy was loaded from', () => {
        expect(NEEDLE_MODULE_LOCATION).toMatch(/main\/core\/module-location\.ts$/);
    });

    describe('getInstallId', () => {
        it('maps the ESM and CommonJS builds of one install to the same id', () => {
            expect(getInstallId(ESM)).toBe('/app/node_modules/@morgan-stanley/needle/dist');
            expect(getInstallId(CJS)).toBe(getInstallId(ESM));
        });

        it('ignores query strings and hashes used to re-evaluate a module', () => {
            expect(getInstallId(`${ESM}?v=2`)).toBe(getInstallId(ESM));
            expect(getInstallId(`${ESM}?t=1700000000#x`)).toBe(getInstallId(ESM));
        });

        it('treats file URLs and plain paths alike, including Windows paths', () => {
            expect(getInstallId('file:///C:/app/node_modules/n/dist/main/core/x.js')).toBe(
                'c:/app/node_modules/n/dist',
            );
            expect(getInstallId('C:\\app\\node_modules\\n\\dist\\cjs\\main\\core\\x.js')).toBe(
                'c:/app/node_modules/n/dist',
            );
            expect(getInstallId('file:///my%20app/n/dist/main/core/x.js')).toBe('/my app/n/dist');
        });

        it('keeps other locations (a single bundle file, a URL) as they are', () => {
            expect(getInstallId('https://example.com/assets/app.js')).toBe('https://example.com/assets/app.js');
        });

        it('returns undefined when there is no location', () => {
            expect(getInstallId(undefined)).toBeUndefined();
            expect(getInstallId('')).toBeUndefined();
        });

        it('different installs get different ids', () => {
            expect(getInstallId(NESTED)).not.toBe(getInstallId(ESM));
        });
    });

    describe('one install', () => {
        it('allows a single instance', () => {
            expect(() => registerNeedleInstance({ version: '1.0.0', format: 'esm', location: ESM })).not.toThrow();
            expect(logger.warn).not.toHaveBeenCalled();
        });

        it('allows the ESM and CJS builds of the same install (dual format, handled separately)', () => {
            registerNeedleInstance({ version: '1.0.0', format: 'esm', location: ESM });
            expect(() => registerNeedleInstance({ version: '1.0.0', format: 'cjs', location: CJS })).not.toThrow();
            expect(logger.warn).not.toHaveBeenCalled();
        });

        it('allows the same file to be evaluated again (jest.resetModules, isolateModules, HMR) without warning', () => {
            registerNeedleInstance({ version: '1.0.0', format: 'esm', location: ESM });
            for (let i = 0; i < 3; i++) {
                expect(() => registerNeedleInstance({ version: '1.0.0', format: 'esm', location: ESM })).not.toThrow();
            }
            expect(() =>
                registerNeedleInstance({ version: '1.0.0', format: 'esm', location: `${ESM}?update=2` }),
            ).not.toThrow();
            expect(logger.warn).not.toHaveBeenCalled();
        });

        it('re-evaluation does not grow the record of loaded copies', () => {
            registerNeedleInstance({ version: '1.0.0', format: 'esm', location: ESM });
            registerNeedleInstance({ version: '1.0.0', format: 'esm', location: ESM });
            registerNeedleInstance({ version: '1.0.0', format: 'cjs', location: CJS });
            registerNeedleInstance({ version: '1.0.0', format: 'cjs', location: CJS });
            expect(host[NEEDLE_INSTANCES_KEY]).toHaveLength(2);
        });

        it('allows the same version to be loaded again from the same location', () => {
            registerNeedleInstance({ version: '1.0.0', format: 'esm', location: ESM });
            expect(() => registerNeedleInstance({ version: '1.0.0', format: 'esm', location: ESM })).not.toThrow();
            expect(logger.warn).not.toHaveBeenCalled();
        });

        it('re-evaluating the real module in the same realm is not a conflict', async () => {
            vi.resetModules();
            const first = await import('./instance-check.js');
            vi.resetModules();
            const second = await import('./instance-check.js');
            expect(first).not.toBe(second);
            expect(host[NEEDLE_INSTANCES_KEY]).toHaveLength(1);
        });
    });

    describe('a second install', () => {
        it('throws when different versions share the same location (two versions bundled into one file)', () => {
            const bundle = 'file:///app/dist/bundle.js';
            registerNeedleInstance({ version: '0.3.38', format: 'esm', location: bundle });
            expect(() => registerNeedleInstance({ version: '1.0.0', format: 'esm', location: bundle })).toThrow(
                /Versions loaded: 0\.3\.38 \(esm\) and 1\.0\.0 \(esm\)/,
            );
        });

        it('throws when the same location is loaded again with a different version (in-place upgrade)', () => {
            registerNeedleInstance({ version: '1.0.0', format: 'esm', location: ESM });
            expect(() => registerNeedleInstance({ version: '1.0.1', format: 'esm', location: ESM })).toThrow(
                /1\.0\.0 \(esm\) and 1\.0\.1 \(esm\)/,
            );
        });

        it('throws when the same version is loaded from a different location', () => {
            registerNeedleInstance({ version: '1.0.0', format: 'cjs', location: CJS });
            expect(() => registerNeedleInstance({ version: '1.0.0', format: 'cjs', location: NESTED })).toThrow(
                /same version \(1\.0\.0\) has been loaded from two separate locations/,
            );
        });

        it('throws when a different install of the same version is loaded', () => {
            registerNeedleInstance({ version: '1.0.0', format: 'esm', location: ESM });
            expect(() => registerNeedleInstance({ version: '1.0.0', format: 'esm', location: NESTED })).toThrow(
                /same version \(1\.0\.0\) has been loaded from two separate locations/,
            );
        });

        it('throws for a different install even when the formats differ', () => {
            registerNeedleInstance({ version: '1.0.0', format: 'esm', location: ESM });
            expect(() =>
                registerNeedleInstance({ version: '1.0.0', format: 'cjs', location: '/other/dist/cjs/main/core/x.js' }),
            ).toThrow(/Multiple copies/);
        });

        it('throws when two different versions are loaded from different installs, naming both', () => {
            registerNeedleInstance({ version: '0.3.38', format: 'cjs', location: CJS });
            expect(() => registerNeedleInstance({ version: '1.0.0', format: 'esm', location: NESTED })).toThrow(
                /Multiple copies of @morgan-stanley\/needle .* not supported[\s\S]*0\.3\.38 \(cjs\) and 1\.0\.0 \(esm\)/,
            );
        });

        it('names both locations in the message', () => {
            registerNeedleInstance({ version: '1.0.0', format: 'esm', location: ESM });
            let message = '';
            try {
                registerNeedleInstance({ version: '1.0.0', format: 'esm', location: NESTED });
            } catch (e) {
                message = (e as Error).message;
            }
            expect(message).toContain(ESM);
            expect(message).toContain(NESTED);
        });
    });

    it('does not record a rejected copy, so the original install can still be re-evaluated', () => {
        registerNeedleInstance({ version: '1.0.0', format: 'esm', location: ESM });
        expect(() => registerNeedleInstance({ version: '1.0.0', format: 'esm', location: NESTED })).toThrow();
        expect(host[NEEDLE_INSTANCES_KEY]).toHaveLength(1);
        expect(() => registerNeedleInstance({ version: '1.0.0', format: 'esm', location: ESM })).not.toThrow();
    });

    describe('when a location is not available', () => {
        it('compares versions only: different versions throw', () => {
            registerNeedleInstance({ version: '0.3.38', format: 'cjs' });
            expect(() => registerNeedleInstance({ version: '1.0.0', format: 'esm', location: ESM })).toThrow(
                /0\.3\.38 \(cjs\) and 1\.0\.0 \(esm\)/,
            );
        });

        it('compares versions only: the same version is allowed (it cannot be told apart from a reload)', () => {
            registerNeedleInstance({ version: '1.0.0', format: 'esm' });
            expect(() => registerNeedleInstance({ version: '1.0.0', format: 'esm' })).not.toThrow();
            expect(() => registerNeedleInstance({ version: '1.0.0', format: 'esm', location: NESTED })).not.toThrow();
        });
    });

    describe('message', () => {
        it('explains the impact, the fix and the opt-out', () => {
            const msg = multipleInstancesMessage(
                { version: '0.3.38', format: 'esm' },
                { version: '1.0.0', format: 'esm' },
            );
            expect(msg).toContain('https://morganstanley.github.io/needle/#/guide/multiple-instances');
            expect(msg).toContain('dependency injection');
            expect(msg).toContain('npm dedupe');
            expect(msg).toContain('overrides');
            expect(msg).toContain('resolutions');
            expect(msg).toContain('needle.morganstanley.com.allow-multiple-instances');
            expect(msg).not.toContain('allowMultipleInstances');
        });
    });

    describe('opt-out', () => {
        it('the global flag downgrades the error to a warning', () => {
            host[NEEDLE_ALLOW_MULTIPLE_INSTANCES_KEY] = true;
            registerNeedleInstance({ version: '1.0.0', format: 'esm', location: ESM });
            expect(() => registerNeedleInstance({ version: '1.0.0', format: 'esm', location: NESTED })).not.toThrow();
            expect(logger.warn).toHaveBeenCalledTimes(1);
            expect(vi.mocked(logger.warn).mock.calls[0][0]).toContain('not supported');
        });
    });

    describe('runs before Needle touches any shared global', () => {
        let savedRoot: unknown;
        let savedFormats: unknown;

        beforeEach(() => {
            savedRoot = host[DI_ROOT_INJECTOR_KEY];
            savedFormats = host[NEEDLE_LOADED_FORMATS_KEY];
            delete host[DI_ROOT_INJECTOR_KEY];
            delete host[NEEDLE_LOADED_FORMATS_KEY];
            vi.resetModules();
        });

        afterEach(() => {
            host[DI_ROOT_INJECTOR_KEY] = savedRoot;
            host[NEEDLE_LOADED_FORMATS_KEY] = savedFormats;
            vi.resetModules();
        });

        it('loading the guard module only adds its own record to the global', async () => {
            const before = new Set([
                ...Object.getOwnPropertyNames(globalThis),
                ...Object.getOwnPropertySymbols(globalThis),
            ]);
            await import('./instance-check.js');
            const added = [
                ...Object.getOwnPropertyNames(globalThis),
                ...Object.getOwnPropertySymbols(globalThis),
            ].filter((key) => !before.has(key));
            expect(added).toEqual([NEEDLE_INSTANCES_KEY]); // the guard's own record, nothing else
            expect(host[DI_ROOT_INJECTOR_KEY]).toBeUndefined();
            expect(host[NEEDLE_LOADED_FORMATS_KEY]).toBeUndefined();
        });

        it('a second copy throws on import without creating the root injector or touching other shared state', async () => {
            host[NEEDLE_INSTANCES_KEY] = [{ version: '1.0.0', format: 'esm', location: NESTED }];
            await expect(import('../index.js')).rejects.toThrow(/Multiple copies of @morgan-stanley\/needle/);
            expect(host[DI_ROOT_INJECTOR_KEY]).toBeUndefined();
            expect(host[NEEDLE_LOADED_FORMATS_KEY]).toBeUndefined();
        });

        it('the entry point imports the guard first', () => {
            const index = readFileSync(`${process.cwd()}/main/index.ts`, 'utf8');
            const firstImport = index.split('\n').find((line) => /^\s*(import|export)\b/.test(line));
            expect(firstImport).toBe("import './core/instance-check.js';");
        });
    });
});
