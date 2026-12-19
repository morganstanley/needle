import { getGlobal } from './globals.js';
import { getLogger } from './logger.js';

/**
 * Key of the shared slot on the host global that records every copy of Needle loaded in this JavaScript realm.
 */
export const NEEDLE_INSTANCES_KEY = Symbol.for('needle.morganstanley.com.instances');

/**
 * Set `globalThis[NEEDLE_ALLOW_MULTIPLE_INSTANCES_KEY] = true` before any copy of Needle is imported to downgrade
 * the multiple-instance error to a warning. It has to be set before the second copy loads, so do it in a setup file
 * or at the very top of the entry point (before any static import of Needle is evaluated).
 */
export const NEEDLE_ALLOW_MULTIPLE_INSTANCES_KEY = Symbol.for('needle.morganstanley.com.allow-multiple-instances');

/**
 * Deployed docs page explaining multiple instances, deduping and the override.
 */
export const MULTIPLE_INSTANCES_DOCS_URL = 'https://morganstanley.github.io/needle/#/guide/multiple-instances';

export interface INeedleInstanceInfo {
    version: string;
    format: string;
    /**
     * Where this copy was loaded from (module URL or file name). Used to tell a re-evaluation of the same install
     * from a second install of the same version. A different version is always a duplicate, whatever the location.
     * When the location is missing for either copy, the guard can only compare versions.
     */
    location?: string;
}

/**
 * Reduces a module location to an id for the *install* it belongs to, so that:
 * - the ESM build (`dist/main/core/x.js`) and CommonJS build (`dist/cjs/main/core/x.js`) of one install match,
 * - re-evaluating the same file (query strings used for cache busting, `file://` vs plain paths) matches.
 * Returns `undefined` when there is no location.
 * @internal
 */
export function getInstallId(location: string | undefined): string | undefined {
    if (typeof location !== 'string' || location === '') {
        return undefined;
    }
    let id = location.replace(/[?#].*$/, '');
    if (/^file:/i.test(id)) {
        id = id.replace(/^file:\/\/(localhost)?/i, '');
        try {
            id = decodeURIComponent(id);
        } catch {
            // keep the raw value if it is not valid percent-encoding
        }
        id = id.replace(/^\/([A-Za-z]:)/, '$1');
    }
    id = id.replace(/\\/g, '/').replace(/^[A-Za-z]:/, (drive) => drive.toLowerCase());
    return id.replace(/(?:\/cjs)?\/main\/core\/[^/]+$/, '');
}

/**
 * Builds the error / warning text for a duplicate copy of Needle.
 * @internal
 */
export function multipleInstancesMessage(existing: INeedleInstanceInfo, incoming: INeedleInstanceInfo): string {
    let versions: string;
    if (existing.version !== incoming.version) {
        versions = `Versions loaded: ${existing.version} (${existing.format}) and ${incoming.version} (${incoming.format}).`;
    } else if (existing.location != null && incoming.location != null) {
        versions = `The same version (${incoming.version}) has been loaded from two separate locations: ${existing.location} and ${incoming.location}.`;
    } else {
        versions = `The same version (${incoming.version}) has been loaded twice (from two separate installs or bundles).`;
    }
    return [
        'Multiple copies of @morgan-stanley/needle have been loaded in the same application. This is not supported.',
        versions,
        'Each copy has its own decorators, metadata and Injector class but they share one global root injector, ' +
            'so registrations, metadata lookups and instanceof checks can silently break and dependency injection ' +
            'may resolve the wrong types or fail.',
        'To fix: make sure only one copy is installed and bundled - run `npm ls @morgan-stanley/needle`, then ' +
            '`npm dedupe`, or pin a single version with package.json "overrides" (npm), "resolutions" (yarn) or ' +
            '"pnpm.overrides" (pnpm), and avoid bundling Needle into more than one bundle (mark it as shared/external).',
        "To opt out (at your own risk): set `globalThis[Symbol.for('needle.morganstanley.com.allow-multiple-instances')] = true` " +
            'before any copy of Needle is imported. The error then becomes a warning.',
        `More details: ${MULTIPLE_INSTANCES_DOCS_URL}`,
    ].join('\n');
}

function isAllowed(): boolean {
    return getGlobal()[NEEDLE_ALLOW_MULTIPLE_INSTANCES_KEY] === true;
}

/**
 * Whether two loaded copies are separate copies of Needle. A different version is always a duplicate, even when both
 * copies report the same location (for example 0.3.38 and 1.0.0 bundled into one file, which share one `import.meta.url`).
 * With the same version, the location tells a re-evaluation of the same install (the same file re-evaluated by
 * `jest.resetModules()`, hot reloading, ...) or the same install loaded in both formats (ESM and CommonJS) apart from a
 * second install. The dual-format case is reported separately (as a warning) by `registerLoadedFormat`.
 * When either location is unknown, only the versions can be compared.
 */
function isDifferentInstall(existing: INeedleInstanceInfo, incoming: INeedleInstanceInfo): boolean {
    if (existing.version !== incoming.version) {
        return true;
    }
    // same version: only a different known location is a duplicate
    const existingId = getInstallId(existing.location);
    const incomingId = getInstallId(incoming.location);
    if (existingId != null && incomingId != null) {
        return existingId !== incomingId;
    }
    return false;
}

/**
 * Records that a copy of Needle has loaded and throws if a different install is already present.
 * @internal
 */
export function registerNeedleInstance(incoming: INeedleInstanceInfo): void {
    const host = getGlobal();
    let instances = host[NEEDLE_INSTANCES_KEY] as INeedleInstanceInfo[] | undefined;
    if (instances == null) {
        instances = [];
        host[NEEDLE_INSTANCES_KEY] = instances;
    }

    const conflict = instances.find((existing) => isDifferentInstall(existing, incoming));
    const message = conflict == null ? undefined : multipleInstancesMessage(conflict, incoming);
    if (message != null && !isAllowed()) {
        // A copy that is rejected never finishes loading, so it is not recorded (the original can still reload).
        throw new Error(message);
    }

    // A re-evaluation of a copy we already know about replaces its record instead of adding another one.
    const incomingId = getInstallId(incoming.location);
    const known = instances.findIndex(
        (existing) =>
            existing.format === incoming.format && incomingId != null && getInstallId(existing.location) === incomingId,
    );
    if (known >= 0) {
        instances[known] = { ...incoming };
    } else {
        instances.push({ ...incoming });
    }

    if (message != null) {
        getLogger().warn(message);
    }
}
