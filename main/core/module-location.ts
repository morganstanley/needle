/**
 * Where this copy of Needle was loaded from (the URL of this module in ESM, the file name in CommonJS), or
 * `undefined` when the runtime cannot say. The instance guard uses it to tell a re-evaluation of the *same* install
 * (`jest.resetModules()`, hot reloading) apart from a second, separately installed copy.
 *
 * The source (and the ESM build) reads `import.meta.url`; `scripts/write-cjs-package.mjs` rewrites that to
 * `__filename` in the CommonJS build output, as `import.meta` is not valid CommonJS.
 */
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore - `import.meta` is rejected when compiling to CommonJS; the CommonJS build stamps it (see above).
export const NEEDLE_MODULE_LOCATION: string | undefined = import.meta.url;
