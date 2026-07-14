# LoTS

LoTS is an experimental native AOT compiler and runtime for TypeScript.

The compiler runs on Node.js during bootstrap and uses the official TypeScript parser, binder, and `TypeChecker`. Supported TypeScript is lowered into typed LoIR and emitted as deterministic C11. Generated executables contain the native LoTS runtime components they require and do not depend on Node.js or another JavaScript runtime.

LoTS is not a new programming language, a complete TypeScript implementation, a Node.js replacement, or production-ready software. Dynamic Native Core (Milestone 2) remains a deliberately constrained single-file compiler for Linux x86-64.

## Requirements and setup

- Linux x86-64
- Node.js 24 or newer and npm
- clang or gcc (clang is preferred and is required for sanitizer verification)

```bash
npm ci
npm run build
npm run lots -- doctor
```

Node.js hosts only the bootstrap compiler. The output is C11 compiled with the system C compiler and links only the needed LoTS runtime families plus normal system libraries.

## CLI

```bash
npm run lots -- check examples/closures.ts
npm run lots -- build examples/strings.ts --release --emit-c
npm run lots -- run examples/exceptions.ts
npm run lots -- doctor
```

`build` defaults to debug flags and `dist/<entry-name>`. `--emit-c` retains readable generated C beside the executable. `run` uses an isolated temporary directory and removes it in `finally`. Exit codes remain 0 for success, 1 for source diagnostics, 2 for CLI usage, 3 for native toolchain/program failure, and 4 for internal compiler failures.

## Dynamic Native Core subset

Milestone 1 preserves every Milestone 0 primitive and control-flow feature and adds:

- general immutable strings, concatenation, content equality, `.length`, parameters, returns, and storage;
- dynamically growing typed arrays with literals, indexed reads/writes, `.length`, and `.push`;
- fixed-shape object literals with named property reads and writes;
- nested declarations, function expressions, arrow functions, indirect calls, and lexical closures;
- shared cells for captured mutable bindings;
- thrown strings, numbers, booleans, null, objects, and minimal `Error` values;
- `try`, `catch`, rethrow, nested handlers, and constrained `finally`;
- a precise, non-moving, stop-the-world mark-and-sweep collector.

Milestone 2 adds fully AOT-compiled boxed native operations for `any`, narrowed `unknown`, unions, null, undefined, `typeof`, JavaScript truthiness, dynamic arithmetic and strict equality, value-returning short-circuit operators, heterogeneous arrays, dynamic closure calls, computed string properties, property addition/deletion, `in`, and JSON parse/stringify. Dynamic code becomes native C calls over `LotsValue`; there is no interpreter or source evaluation fallback.

Strings store UTF-16 code units, so `"😀".length` is `2`; output converts deterministically to UTF-8. Array indexes must be finite non-negative integers in bounds. Unlike JavaScript, out-of-bounds access currently throws a catchable LoTS runtime range error instead of producing or extending through `undefined`.

```text
$ npm run lots -- run examples/closures.ts
11
12
13
```

## Unsupported features

Diagnostics still reject loose equality, bitwise operators, computed object-literal names, object spread/method/accessor syntax, classes, prototypes and descriptors, proxies, symbols, bigint, array-index deletion, object coercion, sparse arrays, destructuring, lexical `this`, `arguments`, rest/default/optional parameters, generators, async/await, promises, imports and multi-file linking, npm/Node APIs, regular expressions, maps/sets, workers, `eval`, `new Function`, dynamic import, and complex control flow crossing `finally`.

There is no JIT, bytecode interpreter, LLVM layer, moving/generational/concurrent GC, weak reference, finalizer, source map, debugger integration, Windows/macOS backend, static-linking claim, or self-hosting claim.

## Runtime and garbage collection

Managed values use a tagged `LotsValue` at heap/runtime boundaries while ordinary number and boolean arithmetic remains unboxed. Strings, arrays, objects, closures, environments, capture cells, and errors share a non-moving heap header. Generated code registers exact managed locals and expression temporaries on an explicit root stack. Exception frames remember root depth so `longjmp` discards roots belonging to unwound C frames.

Set `LOTS_GC_STRESS=1` to collect at managed allocations and `LOTS_GC_STATS=1` to print collection/allocation/live/freed statistics to stderr. These are debugging environment controls, not TypeScript syntax.

Runtime source linking is deterministic. Primitive-only programs retain the small Milestone 0 path. Managed and dynamic features add explicit value, operator, object, call, TypeError, array, closure, exception, or JSON source dependencies in a stable order.

## Development

```bash
npm run check
npm test
npm run build
npm run lint
npm run format
npm run test:native-sanitize
```

Tests use `node:test` through `tsx`. Native tests build in isolated temporary directories. The sanitizer command uses clang AddressSanitizer and UndefinedBehaviorSanitizer on arrays, nested objects, closures, exceptions, cycles, and GC stress.

Architecture details are in [Milestone 0](docs/architecture/milestone-0.md), [Milestone 1](docs/architecture/milestone-1.md), [Milestone 2](docs/architecture/milestone-2.md), and the [runtime documentation](docs/runtime/value-model.md).

## License

LoTS is licensed under the Mozilla Public License 2.0 (MPL-2.0).
