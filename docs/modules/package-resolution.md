# Package resolution

LoTS parses relevant tsconfig options with TypeScript and wraps `ts.resolveModuleName` behind `@lots/module-resolver`. Canonicalization follows real paths on Linux, so a physical source is compiled once. Relative `.js`/`.mjs` specifiers may resolve to `.ts`/`.mts` only when the official resolver confirms the normal ESM-authoring mapping.

Package lookup walks parent `node_modules` directories without invoking npm. A validated, cached package JSON model reads `name`, `version`, `type`, `exports`, `imports`, `main`, `module`, `types`/`typings`, and `sideEffects`. It supports unscoped/scoped roots, exact subpaths, simple star targets, null blocking, and package-local `#` aliases. Targets must remain beneath the package and outside nested `node_modules`.

Runtime condition order is `lots`, `import`, `node`, `default`; `types` is used only to locate declarations. A separate declaration and ESM runtime target are paired. Fallback is ESM `module`, then compatible `main`/index behavior delegated to TypeScript. CommonJS targets are rejected rather than treated as ESM. `node` selection does not grant Node built-in APIs.

The validation package is `@typen/nullish@0.2.0`, pinned in the lockfile. Its one reachable `dist/index.js` is ESM, dependency-free, and uses closures, strict equality, logical operators, null, and undefined without Node APIs, prototypes, regex, classes, async, iterators, or source evaluation.
