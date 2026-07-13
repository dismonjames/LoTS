# LoTS

LoTS is an experimental native AOT compiler for TypeScript.

The compiler currently runs on Node.js and uses the official TypeScript compiler frontend. Supported TypeScript is lowered into LoIR, emitted as C11, and compiled into a native executable. Generated executables do not require Node.js or another JavaScript runtime.

LoTS is not a new programming language, a complete TypeScript implementation, a Node.js replacement, or production-ready software. Milestone 0 intentionally implements a small, checked subset for Linux x86-64.

## Requirements and setup

- Linux x86-64
- Node.js 24 or newer and npm
- clang or gcc (clang is preferred)

```bash
npm ci
npm run build
npm run lots -- doctor
```

The bootstrap compiler uses Node.js because it is written in TypeScript and hosts the official TypeScript compiler API. Node.js participates only at compile time: emitted programs are ordinary C11 executables linked to system libraries, with no JavaScript runtime fallback.

## CLI

```bash
npm run lots -- check examples/factorial.ts
npm run lots -- build examples/factorial.ts --release
./dist/factorial
npm run lots -- run examples/hello.ts
npm run lots -- build examples/hello.ts -o ./hello --emit-c
```

`build` defaults to debug flags and `dist/<entry-name>`. `--release` enables `-O2`; `--emit-c` retains readable C beside the executable. `run` builds in an isolated temporary directory, executes the native program with inherited standard streams, and cleans it afterward. After `npm run build`, `npm link` exposes the `lots` command locally.

Exit codes are 0 for success, 1 for source/compiler diagnostics, 2 for CLI usage, 3 for native toolchain/program failure, and 4 for internal compiler failure.

## Milestone 0 subset

Supported runtime values are `number` (IEEE-754 `double`), `boolean`, and `void` function results. LoTS supports numeric and boolean literals; direct string literals in `console.log`; `let` and `const`; functions, parameters, return values, and direct calls; arithmetic, comparison, logical, assignment, compound assignment, prefix/postfix increment and decrement; blocks, `if`/`else`, `while`, basic `for`, `return`; and number/boolean/string-literal console output. Type-only interfaces and type aliases are accepted only when they do not introduce unsupported runtime values.

Unsupported features produce LoTS diagnostics. These include arrays, objects, classes, runtime enums, non-primitive types, `any`, `unknown`, closures, arrow/function expressions, exceptions, async constructs, generators, imports/exports and multi-file linking, npm/Node APIs, dynamic imports, general strings, and non-Linux targets. See [Milestone 0 architecture](docs/architecture/milestone-0.md) for the exact semantic boundary.

Example:

```text
$ npm run lots -- run examples/factorial.ts
3628800
```

## Architecture

The npm workspace separates the CLI, official TypeScript frontend adapter, diagnostics, typed LoIR, and deterministic C backend. The CLI asks the frontend to parse/type-check/validate one file, then either reports diagnostics or sends AST-independent LoIR to the backend. clang or gcc produces the final executable. No optimizer, interpreter, bytecode, garbage collector, or LLVM layer exists in Milestone 0.

## Development

```bash
npm run check
npm test
npm run build
npm run lint
npm run format
```

Tests use `node:test` via `tsx` and create isolated native build directories. This project is experimental and its supported subset may change.

## License

LoTS is licensed under the Mozilla Public License 2.0 (MPL-2.0). See `LICENSE`.
