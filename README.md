# LoTS

LoTS is an experimental native AOT compiler and runtime for TypeScript.

The compiler runs on Node.js during bootstrap and uses the official TypeScript parser, binder, `TypeChecker`, and module resolver. Supported TypeScript and JavaScript modules are linked into a whole-program LoIR graph, emitted as deterministic C11, and compiled with clang or gcc. Generated executables do not require Node.js or another JavaScript runtime.

LoTS is not a new language, a complete TypeScript/ECMAScript implementation, a Node.js replacement, or production-ready software. The current target is Linux x86-64.

## Setup and CLI

Requirements are Node.js 24 or newer, npm, and clang or gcc.

```bash
npm ci
npm run build
npm run lots -- doctor

npm run lots -- check examples/modules/main.ts
npm run lots -- build examples/modules/main.ts --release --emit-c
npm run lots -- run examples/module-cycle/main.ts
npm run lots -- inspect graph examples/modules/main.ts --json
npm run lots -- inspect resolution @typen/nullish --from examples/package-resolution/main.ts
```

`build` defaults to `dist/<entry-name>` and debug C flags. `--emit-c` retains readable generated C. `run` uses and cleans an isolated temporary directory. Exit codes are 0 success, 1 source diagnostic, 2 usage, 3 toolchain/native failure, and 4 internal failure.

## Supported native subset

Milestones 0–2 provide typed number/boolean execution, managed UTF-16 strings, arrays, fixed and dynamic objects, closures, exceptions, a precise non-moving mark-and-sweep collector, boxed `any`, narrowed `unknown`, null/undefined, dynamic operators/calls/properties, shape transitions, dictionary objects, `delete`, `in`, and JSON parse/stringify. Dynamic operations are native `LotsValue` runtime calls; there is no interpreter, VM, JIT, or source-evaluation fallback.

Milestone 3 adds a static whole-program ESM graph:

- `.ts`, `.mts`, `.js`, and `.mjs` runtime sources;
- named, renamed, default, side-effect, and static namespace imports;
- named/default exports, named re-exports, and unambiguous `export *`;
- live mutable bindings, function cycles, explicit initialization flags, and catchable TDZ errors;
- type-only edges excluded from runtime reachability;
- upward `node_modules` lookup, scoped packages, subpaths, package `exports`/`imports`, and `lots`/`import`/`node`/`default` conditions;
- separate declaration and runtime entries, pure ESM JavaScript packages, deterministic graph inspection, and conservative tree shaking.

The pinned validation package is `@typen/nullish@0.2.0`. Its complete reachable runtime is one dependency-free ESM file containing two predicates and syntax supported by LoTS. `arrify@3.0.0` remains rejected because it depends on iterator/Symbol and spread semantics; `just-is-empty@3.4.1` remains rejected because it depends on prototype-based built-ins and broader object/collection semantics.

Strings count UTF-16 code units, so `"😀".length` is 2. Array out-of-bounds reads/writes throw a catchable range error rather than implementing JavaScript's sparse/`undefined` behavior. Namespace imports allow only statically named read-only access and are not general dynamic objects.

## Resolution and output model

The compiler core is the public `@lots/compiler` workspace; the CLI only parses arguments and formats results. `@lots/module-resolver` owns TypeScript resolution and validated package metadata. `@lots/module-graph` owns canonical graph construction, export linking, SCC ordering, live-binding identities, TDZ readers, and shaking reports. Cross-package deep source imports are prohibited by the architecture audit.

Build output is centralized under ignored `.build/`; package source trees contain no generated JavaScript, `dist`, or build-info files. Publish artifacts can later be assembled from `.build/packages/<name>` without changing source layout.

Runtime linking is deterministic and feature-driven. Primitive programs keep the small path; managed and dynamic programs link only the required runtime source families. Normal libc/libm dynamic linking is allowed; static linking is not claimed.

## Unsupported features

CommonJS (`require`, `.cjs`, `.cts`), Node built-ins/APIs, native addons, dynamic import, top-level await, async modules, import attributes/assertions, JSON modules, JSX, npm lifecycle execution, automatic install, classes, prototypes/descriptors, Proxy, symbols, bigint, regex, Map/Set, Promise/async, workers, `eval`, and `new Function` remain unsupported. Package exports that select CommonJS or inaccessible/blocked paths receive diagnostics.

Namespace dynamic indexing/mutation is unsupported. Package resolution intentionally implements a documented ESM subset rather than complete Node.js compatibility. Tree shaking removes only unreachable graph nodes and provably unused exported literal declarations; uncertain initializers and top-level effects are retained.

## Development

```bash
npm run check
npm test
npm run build
npm run lint
npm run format
npm run audit:architecture
npm run audit:source-size
npm run test:native-sanitize
```

Tests use `node:test` through `tsx`. Sanitizer builds use clang AddressSanitizer and UndefinedBehaviorSanitizer and run runtime-heavy single-file and module fixtures under GC stress.

Architecture details are in [Milestone 3](docs/architecture/milestone-3.md), [source layout](docs/architecture/source-layout.md), and the [module documentation](docs/modules/module-graph.md).

## License

LoTS is licensed under MPL-2.0.
