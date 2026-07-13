# Milestone 0 architecture

> Historical baseline: Milestone 0 is preserved by the current compiler, while managed values now follow the Milestone 1 runtime architecture. This document describes the primitive-only foundation rather than the complete current feature set.

## Pipeline and package boundaries

Milestone 0 is a bootstrap compiler hosted by Node.js 24+. `@lots/cli` owns argument handling, artifact lifetimes, process exit behavior, and orchestration. `@lots/frontend` is the only package that imports the official pinned `typescript` package. It creates a `Program`, reads syntactic and semantic diagnostics, uses the `TypeChecker`, validates the supported subset, resolves primitive types and symbols, and lowers the single entry source. `@lots/diagnostics` provides stable codes and source-oriented rendering. `@lots/loir` defines an AST-independent typed tree. `@lots/backend-c` emits deterministic C11 and invokes clang (preferred) or gcc with argument arrays.

TypeScript compiler nodes, types, and symbols never enter LoIR. Each function, parameter, and local has a deterministic internal ID and a prefixed C name, so shadowing and C keywords cannot collide. Function prototypes precede bodies, while supported top-level statements become the native `main(void)` body.

## Source and semantic validation

One user entry file is compiled. TypeScript library declarations may serve type checking, but imports, exports, module linking, and npm packages are rejected. Primitive annotations and inference resolve to LoIR `number`, `boolean`, or function-result `void`. General strings are deliberately absent from LoIR; the only string-shaped node is a direct `console.log` literal. Unsupported AST forms fail with `LOTS1xxx`; semantic/LoIR failures use `LOTS2xxx`. Backend and environment failures use `LOTS3xxx` and `LOTS4xxx`, and unexpected failures use `LOTS9xxx`.

## C model and evaluation

Numbers map to C `double`, booleans to `bool`, and void to `void`. C includes appear only for used features. Console output uses `%.15g`, `true`/`false`, or an escaped UTF-8 C string. String bytes that are unsafe in a C literal are escaped, including quotes, backslashes, controls, nulls, and non-printable bytes.

The emitter introduces deterministic temporaries to evaluate binary operands and call arguments from left to right exactly once. Logical `&&` and `||` become conditional blocks, preserving short-circuiting. Prefix update mutates before producing its value; postfix update saves the old value first. Basic `for` becomes a scoped initializer plus a `while` form so condition and increment side effects remain ordered.

IEEE-754 division by zero therefore produces infinities or NaN on the supported Linux x86-64 toolchain, and negative zero remains a `double`. Numeric console output detects NaN and signed infinities to use JavaScript spellings, then uses `%.15g` for ordinary values. Numeric strict equality uses `==`/`!=`, matching JavaScript for finite values, infinities, NaN (unequal to itself), and signed zero (equal). Remainder uses C `fmod`, including the dividend-sign rule and floating-point operands, and links libm. Fast-math flags are never used. Direct console string literals normally use `printf`; a literal containing null bytes uses a byte-counted write so its suffix is not truncated.

## Native toolchain and artifacts

Debug builds use `-O0 -g -Wall -Wextra -Wpedantic`; release builds use `-O2 -DNDEBUG -Wall -Wextra -Wpedantic`. Both use `-std=c11`. Compiler stdout/stderr becomes a LoTS diagnostic rather than a shell error. Builds create parent directories but reject directory output targets. Non-emitted C lives under a directory from `mkdtemp(join(tmpdir(), "lots-"))`; successful builds remove it. Debug failures may retain their compiler input and report the location. `run` always uses and removes its own isolated directory in `finally`.

The result is a normal dynamically linked Linux executable (static linking is not claimed). It may use libc and libm, but does not invoke or embed Node.js, npm, Bun, Deno, V8, JavaScriptCore, or another JavaScript runtime.

## Current limitations and next boundary

There is no general string value, aggregate value, heap, garbage collection, closure, exception, async model, module linker, JavaScript standard library, Node.js API compatibility, source map, debugger integration, optimizer, Windows/macOS backend, or self-hosting. C and JavaScript both follow IEEE-754 here, but Milestone 0 targets only the tested Linux x86-64 floating-point environment. TypeScript syntax outside the documented subset is rejected even if the official frontend accepts it.

The next milestone may widen runtime values or source boundaries, but it must do so through explicit LoIR/runtime designs rather than silently treating arbitrary TypeScript as C or falling back to JavaScript execution.
