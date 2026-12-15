# Multiple instances of Needle

If Needle throws `Multiple copies of @morgan-stanley/needle have been loaded in the same application. This is not supported.`, this page explains why and how to fix it.

## What happened

Two separately installed or bundled copies of Needle are running in the same JavaScript realm (for example a nested `node_modules/@morgan-stanley/needle` with a different version, or Needle bundled into two bundles). Each copy has its own decorators, metadata and `Injector` class but they share one root injector, so DI can silently break. Needle throws when the second copy loads, before it changes any shared state.

## How Needle tells a duplicate from a reload

Each copy records where it was loaded from (the URL of its module in ESM, its file name in CommonJS) in a shared slot on `globalThis`. Copies are compared by that location, not by version:

- **The same file evaluated again is not a duplicate.** `jest.resetModules()`, `jest.isolateModules()`, `vi.resetModules()`, hot reloading and similar tools re-run Needle's modules in the same realm. This is one install, so it is allowed silently (even across an in-place upgrade of the same path).
- **The ESM and CommonJS builds of the same install are not a duplicate.** They only log the [dual-load warning](module-formats.md#dual-load-warning).
- **A different install is a duplicate**, even when it is the same version (for example `node_modules/needle` and `node_modules/some-lib/node_modules/needle`).

Limits to be aware of:

- If the runtime cannot report a location, Needle can only compare versions: different versions throw, the same version is allowed.
- Needle bundled twice into bundles that report the same location (some bundlers report the original file path, or a fixed `__filename`) cannot be told apart, so that duplicate is not detected.

## How to fix it (dedupe)

Make sure only one copy exists:

- `npm ls @morgan-stanley/needle` to find the copies, then `npm dedupe`.
- Pin a single version with `overrides` (npm), `resolutions` (yarn) or `pnpm.overrides` (pnpm).
- In micro-frontends / module federation, share Needle as a singleton or mark it external so it is bundled once.

## Overriding the error

To opt out (unsupported, at your own risk) and get a warning instead, set this flag **before any copy of Needle is imported**, for example in a test setup file, a script tag before your bundle, or the very first line of a separately loaded entry file:

```ts
(globalThis as any)[Symbol.for('needle.morganstanley.com.allow-multiple-instances')] = true;
```

The flag has to exist before the second copy loads. With static `import`s, which are all evaluated before your own code runs, that means setting it in a file that runs earlier than the imports (or using dynamic `import()` after setting it); setting it from code that is itself imported alongside Needle is too late. There is deliberately no configuration option for this, because the root injector's configuration can't be reached before the second copy has already loaded.
