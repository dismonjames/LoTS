# Milestone 1: Managed Runtime Core

## Pipeline

The bootstrap compiler remains TypeScript hosted by Node.js. `@lots/frontend` is the only compiler package that consumes official TypeScript compiler objects. It validates one user source file, resolves types and symbols with the `TypeChecker`, computes closure ownership/captures, and emits AST-independent LoIR. `@lots/backend-c` collects runtime features, emits deterministic C11, and supplies selected runtime sources to clang or gcc through argument arrays. There is no interpreter, JIT, bytecode, LLVM, or JavaScript fallback.

The managed runtime ABI is described in TypeScript under `runtime/core/src` and implemented through narrow `lots_*` C APIs in `runtime/platform`. Compiler decisions remain in TypeScript; C owns heap memory, UTF conversion, raw slots, C function pointers, root registration, collection, and `setjmp`/`longjmp` frames.

## Managed LoIR

LoIR now represents number, boolean, string, array, fixed object shape, function, void, null, undefined, never, and heterogeneous exception values. Expressions cover strings, arrays, objects, resolved property slots, checked indexes, lengths, push, closure creation, indirect calls, and minimal errors. Statements cover property/index writes, throw, try/catch, and constrained finally. No TypeScript node, type, symbol, source file, or compiler object is retained.

Functions, parameters, locals, shapes, closure helpers, captures, and temporaries receive deterministic IDs. Each reference contains a local or environment access path. Captured bindings are marked before lowering; transitive captures are propagated through intermediate environments. Mutable and immutable captured locals currently both use cells, keeping one correct shared-reference representation.

## Runtime-aware C lowering

Numbers and booleans remain native `double`/`bool` where their lifetime does not cross a managed boundary. Managed values and generic closure/exception arguments use `LotsValue`. Generated root-depth boundaries protect managed expression temporaries without retaining loop-iteration stack addresses. Direct top-level functions keep typed C signatures; closure helpers use a boxed `(environment, argc, arguments)` ABI.

String literals become deterministic UTF-16 unit arrays. Object property operations use generated static `LotsShape` metadata and numeric slots, never runtime string hashing. Array accesses call checked runtime operations. Logical operators and argument evaluation retain left-to-right, exactly-once semantics.

## Exceptions and finally

Generated exception regions push runtime frames around `setjmp`. `lots_throw` stores the payload as a GC root, restores the target frame's root depth, and performs `longjmp`. Catch bindings are rooted only within their generated region. A finally-bearing try uses an outer guard frame: normal try/catch completion and pending exceptions both execute finally, after which a pending value is rethrown. Return, break, or continue crossing such a region is diagnosed because the required completion-record transformation is outside this milestone.

## Runtime feature linking

Primitive-only programs do not link the managed runtime. Any managed program links `runtime.c`, `gc.c`, `string.c`, and `object.c`, which form the core allocation/logging/error bundle. Array use adds `array.c`; closure use adds `closure.c`; exception, array-bounds, or closure-arity support adds `exception.c`. Header and source ordering is deterministic and the CLI performs the complete compile/link step automatically.

## Boundary

Milestone 1 intentionally omits dynamic property names, prototypes, classes, broad JavaScript coercion/dynamic types, general array/string methods, module linking, async/generators, weak references/finalizers, concurrent/moving/generational GC, optimizers, non-Linux targets, and full JavaScript or TypeScript compatibility. A later milestone can widen these semantics only through explicit typed LoIR/runtime contracts.

Milestone 2 widens that boundary through explicit boxed LoIR nodes and native runtime helpers; this document remains the historical description of the fixed-shape Managed Runtime Core.
